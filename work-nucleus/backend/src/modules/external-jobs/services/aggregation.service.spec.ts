import {
  AggregationService,
  HIDDEN_BY_ADMIN,
  RETIRED_SOURCES,
  WHOLE_FEED,
} from './aggregation.service';
import { NormalizerService } from './normalizer.service';
import { MOVED_BOARDS, SEED_COMPANIES } from '../config/seed-companies';
import * as urlSafety from './url-safety.util';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('AggregationService', () => {
  let service: AggregationService;

  const mockPrisma = {
    jobSourceConfig: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
      upsert: jest.fn(),
    },
    externalJob: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };

  const mockGreenhouse = {
    sourceName: 'greenhouse',
    fetchJobs: jest.fn(),
  };
  const mockLever = {
    sourceName: 'lever',
    fetchJobs: jest.fn(),
  };
  const mockAshby = {
    sourceName: 'ashby',
    fetchJobs: jest.fn(),
  };
  const mockJobicy = { sourceName: 'jobicy', fetchJobs: jest.fn() };
  const mockRemotive = { sourceName: 'remotive', fetchJobs: jest.fn() };
  const mockRemoteok = { sourceName: 'remoteok', fetchJobs: jest.fn() };
  const mockHimalayas = { sourceName: 'himalayas', fetchJobs: jest.fn() };
  const mockJsearch = { sourceName: 'jsearch', fetchJobs: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.externalJob.findMany.mockReset();
    service = new AggregationService(
      mockPrisma as any,
      new NormalizerService(),
      mockGreenhouse as any,
      mockLever as any,
      mockAshby as any,
      mockJobicy as any,
      mockRemotive as any,
      mockRemoteok as any,
      mockHimalayas as any,
      mockJsearch as any,
    );
  });

  describe('syncAtsSources() with Delta Deactivation', () => {
    it('should deactivate missing jobs when employer returns active jobs', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'gitlab', isActive: true },
      ]);

      mockGreenhouse.fetchJobs.mockResolvedValue({
        jobs: [
          {
            sourceId: 'job-active-1',
            title: 'Staff Engineer',
            companyName: 'GitLab',
            companySlug: 'gitlab',
            applyUrl: 'https://example.com/job1',
          },
        ],
        totalFetched: 1,
        errors: [],
      });

      mockPrisma.externalJob.findUnique.mockResolvedValue(null);
      mockPrisma.externalJob.create.mockResolvedValue({ id: 'new-job-id' });
      mockPrisma.externalJob.updateMany.mockResolvedValue({ count: 2 });

      const results = await service.syncAtsSources();

      expect(results).toHaveLength(1);
      expect(results[0].created).toBe(1);
      expect(results[0].deactivated).toBe(2);

      // Verify delta deactivation query excludes current active jobs
      expect(mockPrisma.externalJob.updateMany).toHaveBeenCalledWith({
        where: {
          sourceName: 'greenhouse',
          sourceCompanySlug: 'gitlab',
          isActive: true,
          sourceId: { notIn: ['job-active-1'] },
        },
        data: { isActive: false },
      });
    });

    it('should NOT delta-deactivate if company fetch had errors (Fail-safe 1)', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'mongodb', isActive: true },
      ]);

      mockGreenhouse.fetchJobs.mockResolvedValue({
        jobs: [],
        totalFetched: 0,
        errors: ['Greenhouse [mongodb]: 500 Internal Server Error'],
      });

      const results = await service.syncAtsSources();

      expect(results).toHaveLength(1);
      expect(results[0].deactivated).toBe(0);
      // updateMany should only be called for jobSourceConfig status, NOT for deactivating externalJob
      expect(mockPrisma.externalJob.updateMany).not.toHaveBeenCalled();
    });

    it('should NOT delta-deactivate if company returned 0 jobs without error (Fail-safe 2)', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'smallcorp', isActive: true },
      ]);

      mockGreenhouse.fetchJobs.mockResolvedValue({
        jobs: [],
        totalFetched: 0,
        errors: [],
      });

      const results = await service.syncAtsSources();

      expect(results).toHaveLength(1);
      expect(results[0].deactivated).toBe(0);
      expect(mockPrisma.externalJob.updateMany).not.toHaveBeenCalled();
    });

    it('should reactivate a previously inactive job if re-opened by employer', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'gitlab', isActive: true },
      ]);

      mockGreenhouse.fetchJobs.mockResolvedValue({
        jobs: [
          {
            sourceId: 'job-1',
            title: 'Staff Engineer',
            companyName: 'GitLab',
            companySlug: 'gitlab',
            applyUrl: 'https://example.com/job1',
          },
        ],
        totalFetched: 1,
        errors: [],
      });

      // Existing job was previously inactive
      mockPrisma.externalJob.findUnique.mockResolvedValue({
        id: 'job-1-uuid',
        contentHash: 'some-hash',
        isActive: false,
      });
      mockPrisma.externalJob.update.mockResolvedValue({ id: 'job-1-uuid' });
      mockPrisma.externalJob.updateMany.mockResolvedValue({ count: 0 });

      await service.syncAtsSources();

      expect(mockPrisma.externalJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'job-1-uuid' },
          data: expect.objectContaining({
            isActive: true,
          }),
        }),
      );
    });
  });

  describe('syncAtsSources() per board', () => {
    const job = (sourceId: string, extra: object = {}) => ({
      sourceId,
      title: 'Staff Engineer',
      companyName: 'gitlab',
      companySlug: 'gitlab',
      applyUrl: `https://example.com/${sourceId}`,
      ...extra,
    });
    const useBoards = (...boards: { sourceName: string; companySlug: string; companyName?: string }[]) =>
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue(
        boards.map((board) => ({ ...board, isActive: true })),
      );
    const feed = (...jobs: object[]) => ({ jobs, totalFetched: jobs.length, errors: [] });

    beforeEach(() => {
      mockPrisma.externalJob.findUnique.mockResolvedValue(null);
      mockPrisma.externalJob.updateMany.mockResolvedValue({ count: 0 });
      // Leave the seed list out of these tests.
      jest.spyOn(service, 'seedDefaultSources').mockResolvedValue(0);
    });

    it('keeps one failing board from hiding the result of the others', async () => {
      useBoards(
        { sourceName: 'greenhouse', companySlug: 'broken' },
        { sourceName: 'greenhouse', companySlug: 'gitlab' },
      );
      mockGreenhouse.fetchJobs.mockImplementation(async ([slug]: string[]) =>
        slug === 'broken'
          ? { jobs: [], totalFetched: 0, errors: ['Greenhouse [broken]: 404'] }
          : feed(job('1'), job('2')),
      );

      const [result] = await service.syncAtsSources();

      expect(result).toMatchObject({ fetched: 2, created: 2, errors: ['Greenhouse [broken]: 404'] });
      const statusOf = (companySlug: string) =>
        mockPrisma.jobSourceConfig.updateMany.mock.calls.find(
          ([call]) => call.where.companySlug === companySlug,
        )?.[0].data;
      expect(statusOf('broken')).toMatchObject({
        lastSyncStatus: 'partial',
        lastSyncCount: 0,
        errorMessage: 'Greenhouse [broken]: 404',
      });
      expect(statusOf('gitlab')).toMatchObject({
        lastSyncStatus: 'success',
        lastSyncCount: 2,
        errorMessage: null,
      });
    });

    it('stores the configured company name and keeps the slug', async () => {
      useBoards({ sourceName: 'greenhouse', companySlug: 'rubrik', companyName: 'Rubrik' });
      mockGreenhouse.fetchJobs.mockResolvedValue(
        feed(job('1', { companyName: 'Rubrik Job Board', companySlug: 'rubrik' })),
      );
      await service.syncAtsSources();
      expect(mockPrisma.externalJob.create.mock.calls[0][0].data).toMatchObject({
        companyName: 'Rubrik',
        sourceCompanySlug: 'rubrik',
      });
    });

    it('clears an old wrong city and salary instead of leaving them on the row', async () => {
      useBoards({ sourceName: 'greenhouse', companySlug: 'gitlab' });
      mockGreenhouse.fetchJobs.mockResolvedValue(feed(job('1', { locationRaw: 'Hyde Park' })));
      mockPrisma.externalJob.findUnique.mockResolvedValue({
        id: 'row-1',
        contentHash: 'old',
        isActive: true,
        applyType: 'redirect',
      });
      await service.syncAtsSources();
      expect(mockPrisma.externalJob.update.mock.calls[0][0].data).toMatchObject({
        location: 'Hyde Park',
        city: null,
        state: null,
        country: 'ZZ',
        salaryMax: null,
        salaryCurrency: null,
        isActive: true,
      });
    });

    it('never switches on a job whose link is not safe to open', async () => {
      useBoards({ sourceName: 'greenhouse', companySlug: 'gitlab' });
      mockGreenhouse.fetchJobs.mockResolvedValue(feed(job('1', { applyUrl: 'javascript:alert(1)' })));
      await service.syncAtsSources();
      expect(mockPrisma.externalJob.create.mock.calls[0][0].data.isActive).toBe(false);
    });

    describe('a job hidden by an admin', () => {
      const hiddenRow = (contentHash: string) => ({
        id: 'row-1',
        contentHash,
        isActive: false,
        applyType: HIDDEN_BY_ADMIN,
        requiredExperience: null,
        lastSyncedAt: new Date(),
      });

      beforeEach(() => {
        useBoards({ sourceName: 'greenhouse', companySlug: 'gitlab' });
        mockGreenhouse.fetchJobs.mockResolvedValue(feed(job('1')));
      });

      it('is left alone when nothing changed', async () => {
        const { contentHash } = new NormalizerService().normalize(job('1'), 'greenhouse');
        mockPrisma.externalJob.findUnique.mockResolvedValue(hiddenRow(contentHash));
        await service.syncAtsSources();
        expect(mockPrisma.externalJob.update).not.toHaveBeenCalled();
      });

      it('stays hidden when the employer edits it', async () => {
        mockPrisma.externalJob.findUnique.mockResolvedValue(hiddenRow('old'));
        await service.syncAtsSources();
        expect(mockPrisma.externalJob.update.mock.calls[0][0].data).toMatchObject({
          title: 'Staff Engineer',
          isActive: false,
          applyType: HIDDEN_BY_ADMIN,
        });
      });
    });

    it('stores only India and open remote jobs of a moved board, and closes the rest', async () => {
      useBoards({ sourceName: 'greenhouse', companySlug: 'stripe', companyName: 'Stripe' });
      mockGreenhouse.fetchJobs.mockResolvedValue(
        feed(
          job('blr', { locationRaw: 'Bengaluru' }),
          job('sf', { locationRaw: 'San Francisco' }),
          job('us', { locationRaw: 'US-Remote', isRemote: true, workplaceType: 'Remote' }),
          job('any', { locationRaw: 'Remote', isRemote: true, workplaceType: 'Remote' }),
        ),
      );
      const [result] = await service.syncAtsSources();

      expect(result).toMatchObject({ fetched: 4, created: 2 });
      expect(mockPrisma.externalJob.create.mock.calls.map(([call]) => call.data.sourceId)).toEqual([
        'blr',
        'any',
      ]);
      expect(mockPrisma.externalJob.updateMany.mock.calls[0][0].where.sourceId).toEqual({
        notIn: ['blr', 'any'],
      });
    });
  });

  describe('seedDefaultSources()', () => {
    const addedKeys = () =>
      mockPrisma.jobSourceConfig.upsert.mock.calls.map(
        ([call]) => `${call.create.sourceName}/${call.create.companySlug}`,
      );
    const createdRow = (key: string) =>
      mockPrisma.jobSourceConfig.upsert.mock.calls.find(
        ([call]) => `${call.create.sourceName}/${call.create.companySlug}` === key,
      )?.[0].create;

    it('fills an empty database completely', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([]);
      const total = Object.values(SEED_COMPANIES).flat().length + MOVED_BOARDS.length;
      expect(await service.seedDefaultSources()).toBe(total);
      expect(new Set(addedKeys()).size).toBe(total);
      expect(mockPrisma.externalJob.updateMany).not.toHaveBeenCalled();
    });

    it('adds a few boards per run, India first, and switches the old ones off', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'paytm', isActive: true },
      ]);
      expect(await service.seedDefaultSources()).toBe(5);
      expect(addedKeys().slice(0, 2)).toEqual(['lever/paytm', 'lever/meesho']);
      expect(createdRow('lever/paytm')).toMatchObject({ companyName: 'Paytm', isActive: true });
      expect(mockPrisma.jobSourceConfig.updateMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.jobSourceConfig.updateMany).toHaveBeenCalledWith({
        where: { sourceName: 'greenhouse', companySlug: 'paytm' },
        data: { isActive: false, errorMessage: 'Moved to lever/paytm' },
      });
      expect(mockPrisma.externalJob.updateMany).toHaveBeenCalledWith({
        where: { sourceName: 'greenhouse', sourceCompanySlug: 'paytm', isActive: true },
        data: { isActive: false },
      });
    });

    it('does not take the saved status of a whole feed for a known board', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([]);
      await service.seedDefaultSources();
      expect(mockPrisma.jobSourceConfig.findMany.mock.calls[0][0].where).toEqual({
        companySlug: { not: WHOLE_FEED },
      });
      expect(addedKeys().filter((key) => key.endsWith(`/${WHOLE_FEED}`))).toEqual([]);
    });

    it('does not bring back a source that an admin removed', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'paytm', isActive: false },
        { sourceName: 'lever', companySlug: 'meesho', isActive: false },
      ]);
      await service.seedDefaultSources();
      expect(createdRow('lever/paytm').isActive).toBe(false);
      expect(addedKeys()).not.toContain('lever/meesho');
      for (const [call] of mockPrisma.jobSourceConfig.upsert.mock.calls) {
        expect(call.update).toEqual({});
      }
    });

    it('lists every board once', () => {
      const moved = MOVED_BOARDS.map((b) => `${b.sourceName}/${b.slug}`);
      const seeds = Object.entries(SEED_COMPANIES).flatMap(([source, list]) =>
        list.map((c) => `${source}/${c.slug}`),
      );
      const all = [...moved, ...seeds];
      expect(new Set(all).size).toBe(all.length);
      expect(MOVED_BOARDS.flatMap((b) => b.replaces).filter((key) => all.includes(key))).toEqual([]);
    });
  });

  describe('verifyJobUrls()', () => {
    it('should deactivate job if HTTP 404 is returned', async () => {
      mockPrisma.externalJob.findMany.mockResolvedValue([
        {
          id: 'job-dead-uuid',
          applyUrl: 'https://careers.example.com/dead-job',
          sourceName: 'greenhouse',
          companyName: 'Acme',
        },
      ]);

      mockedAxios.get.mockResolvedValue({
        status: 404,
        statusText: 'Not Found',
      } as any);

      const result = await service.verifyJobUrls(10);

      expect(result.checked).toBe(1);
      expect(result.deactivated).toBe(1);
      expect(result.verified).toBe(0);

      expect(mockPrisma.externalJob.update).toHaveBeenCalledWith({
        where: { id: 'job-dead-uuid' },
        data: expect.objectContaining({
          isActive: false,
        }),
        select: { id: true },
      });
    });

    it('should keep job active if HTTP 200 is returned', async () => {
      mockPrisma.externalJob.findMany.mockResolvedValue([
        {
          id: 'job-live-uuid',
          applyUrl: 'https://careers.example.com/live-job',
          sourceName: 'greenhouse',
          companyName: 'Acme',
        },
      ]);

      mockedAxios.get.mockResolvedValue({
        status: 200,
        statusText: 'OK',
      } as any);

      const result = await service.verifyJobUrls(10);

      expect(result.checked).toBe(1);
      expect(result.deactivated).toBe(0);
      expect(result.verified).toBe(1);

      expect(mockPrisma.externalJob.update).toHaveBeenCalledWith({
        where: { id: 'job-live-uuid' },
        data: expect.objectContaining({
          lastVerifiedAt: expect.any(Date),
        }),
        select: { id: true },
      });
      // Should NOT set isActive: false
      expect(mockPrisma.externalJob.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isActive: false }),
        }),
      );
    });

    it('should NOT deactivate job if network timeout or 500 error occurs', async () => {
      mockPrisma.externalJob.findMany.mockResolvedValue([
        {
          id: 'job-timeout-uuid',
          applyUrl: 'https://careers.example.com/slow-job',
          sourceName: 'greenhouse',
          companyName: 'Acme',
        },
      ]);

      mockedAxios.get.mockRejectedValue(new Error('ETIMEDOUT'));

      const result = await service.verifyJobUrls(10);

      expect(result.checked).toBe(1);
      expect(result.deactivated).toBe(0);
      expect(result.verified).toBe(1);

      // Should only update lastVerifiedAt, never set isActive: false
      expect(mockPrisma.externalJob.update).toHaveBeenCalledWith({
        where: { id: 'job-timeout-uuid' },
        data: expect.objectContaining({
          lastVerifiedAt: expect.any(Date),
        }),
        select: { id: true },
      });
    });

    it('should skip redundant lastSyncedAt update for recently synced unchanged jobs', async () => {
      mockPrisma.jobSourceConfig.findMany.mockResolvedValue([
        { sourceName: 'greenhouse', companySlug: 'gitlab', isActive: true },
      ]);

      mockGreenhouse.fetchJobs.mockResolvedValue({
        jobs: [
          {
            sourceId: 'job-fresh-1',
            title: 'Staff Engineer',
            companyName: 'GitLab',
            companySlug: 'gitlab',
            applyUrl: 'https://example.com/job1',
          },
        ],
        totalFetched: 1,
        errors: [],
      });

      const normalized = new NormalizerService().normalize(
        {
          sourceId: 'job-fresh-1',
          title: 'Staff Engineer',
          companyName: 'GitLab',
          companySlug: 'gitlab',
          applyUrl: 'https://example.com/job1',
        },
        'greenhouse',
      );

      mockPrisma.externalJob.findUnique.mockResolvedValue({
        id: 'job-fresh-uuid',
        contentHash: normalized.contentHash,
        isActive: true,
        requiredExperience: null,
        lastSyncedAt: new Date(Date.now() - 60 * 60 * 1000),
      });
      mockPrisma.externalJob.updateMany.mockResolvedValue({ count: 0 });

      const results = await service.syncAtsSources();
      expect(results[0].skipped).toBe(1);
      expect(mockPrisma.externalJob.update).not.toHaveBeenCalled();
    });
  });

  describe('feeds with many companies', () => {
    const noJobs = { jobs: [], totalFetched: 0, errors: [] };
    const statusOf = (sourceName: string) =>
      mockPrisma.jobSourceConfig.upsert.mock.calls.find(
        ([call]) => call.where.sourceName_companySlug.sourceName === sourceName,
      )?.[0];

    beforeEach(() => {
      mockPrisma.jobSourceConfig.upsert.mockReset();
      for (const feed of [mockJobicy, mockRemotive, mockRemoteok, mockHimalayas, mockJsearch]) {
        feed.fetchJobs.mockReset().mockResolvedValue(noJobs);
      }
    });

    it('saves the result of each feed for the admin page, and clears an old problem', async () => {
      mockHimalayas.fetchJobs.mockResolvedValue({ ...noJobs, errors: ['Himalayas: HTTP 429'] });
      await service.syncRemoteSources();
      expect(statusOf('himalayas')).toMatchObject({
        where: { sourceName_companySlug: { sourceName: 'himalayas', companySlug: WHOLE_FEED } },
        create: { sourceName: 'himalayas', companySlug: WHOLE_FEED, errorMessage: 'Himalayas: HTTP 429' },
        update: { lastSyncStatus: 'partial', errorMessage: 'Himalayas: HTTP 429' },
      });
      expect(statusOf('jobicy')?.update).toMatchObject({ lastSyncStatus: 'success', errorMessage: null });
    });

    it('goes on with the next feed when one crashes or its result cannot be saved', async () => {
      mockJobicy.fetchJobs.mockRejectedValue(new Error('boom'));
      mockPrisma.jobSourceConfig.upsert.mockRejectedValue(new Error('no database'));
      const results = await service.syncRemoteSources();
      expect(results.map((r) => [r.source, r.errors])).toEqual([
        ['jobicy', ['Fatal: boom']],
        ['remotive', []],
        ['remoteok', []],
        ['himalayas', []],
      ]);
    });

    it('no longer syncs Careerjet', async () => {
      const results = [...(await service.syncRemoteSources()), ...(await service.syncAggregatorSources())];
      expect(results.map((r) => r.source)).toEqual(['jobicy', 'remotive', 'remoteok', 'himalayas', 'jsearch']);
      expect(statusOf('careerjet')).toBeUndefined();
    });

    it('moves the end date of a job that is listed again without other changes', async () => {
      const job = {
        sourceId: 'h1',
        title: 'Engineer',
        companyName: 'Acme',
        applyUrl: 'https://himalayas.app/companies/acme/jobs/h1?utm_source=api',
        expiresAt: '2027-03-01T00:00:00.000Z',
      };
      mockHimalayas.fetchJobs.mockResolvedValue({ jobs: [job], totalFetched: 1, errors: [] });
      mockPrisma.externalJob.findUnique.mockResolvedValue({
        id: 'row-1',
        contentHash: new NormalizerService().normalize(job, 'himalayas').contentHash,
        isActive: false,
        lastSyncedAt: new Date(),
      });
      await service.syncRemoteSources();
      expect(mockPrisma.externalJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'row-1' },
          data: expect.objectContaining({ isActive: true, expiresAt: new Date(job.expiresAt) }),
        }),
      );
    });

    it('keeps the real reason on the page while a failing feed is paused', async () => {
      mockJsearch.fetchJobs.mockResolvedValue({ ...noJobs, errors: ['JSearch: HTTP 404'] });
      for (let i = 0; i < 3; i++) await service.syncAggregatorSources();
      mockPrisma.jobSourceConfig.upsert.mockClear();
      const results = await service.syncAggregatorSources();
      expect(results[0].errors).toEqual(['Circuit breaker open — skipped']);
      expect(statusOf('jsearch')).toBeUndefined();
    });
  });

  describe('old jobs', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const daysSince = (date: Date) => Math.round((Date.now() - date.getTime()) / DAY);

    it('closes jobs of remote boards after 14 days and all others after 45', async () => {
      mockPrisma.externalJob.updateMany.mockResolvedValue({ count: 3 });
      expect(await service.markExpiredJobs()).toBe(3);

      const [{ where, data }] = mockPrisma.externalJob.updateMany.mock.calls[0];
      expect(data).toEqual({ isActive: false });
      expect(where.isActive).toBe(true);
      const [all, remote, ended, retired] = where.OR;
      expect(Object.keys(all)).toEqual(['lastSyncedAt']);
      expect(daysSince(all.lastSyncedAt.lt)).toBe(45);
      expect(remote.sourceName).toEqual({ in: ['jobicy', 'remotive', 'remoteok', 'himalayas'] });
      expect(daysSince(remote.lastSyncedAt.lt)).toBe(14);
      // Himalayas asks to remove a job once its own end date has passed.
      expect(daysSince(ended.expiresAt.lt)).toBe(0);
      expect(retired).toEqual({ sourceName: { in: ['careerjet'] } });
    });

    it('deletes only long closed jobs that nobody saved, opened or matched, and no hidden ones', async () => {
      mockPrisma.externalJob.deleteMany.mockResolvedValue({ count: 7 });
      expect(await service.purgeClosedJobs()).toBe(7);

      const [{ where, limit }] = mockPrisma.externalJob.deleteMany.mock.calls[0];
      const { updatedAt, ...rest } = where;
      expect(rest).toEqual({
        isActive: false,
        applyType: { not: HIDDEN_BY_ADMIN },
        sourceName: { notIn: RETIRED_SOURCES },
        savedBy: { none: {} },
        clicks: { none: {} },
        matches: { none: {} },
      });
      expect(daysSince(updatedAt.lt)).toBe(90);
      expect(limit).toBeGreaterThan(0);
    });

    describe('choosing links to check', () => {
      const row = (id: string) => ({ id, applyUrl: `https://93.184.216.34/${id}`, sourceName: 'remoteok', companyName: 'A' });
      const destroy = jest.fn();
      beforeEach(() => mockedAxios.get.mockResolvedValue({ status: 200, data: { destroy } } as any));

      it('starts with jobs that left their feed, then fills up with the others', async () => {
        mockPrisma.externalJob.findMany
          .mockResolvedValueOnce([row('gone-1'), row('gone-2')])
          .mockResolvedValueOnce([row('other')]);
        expect(await service.verifyJobUrls(5)).toMatchObject({ checked: 3 });

        const [[missing], [others]] = mockPrisma.externalJob.findMany.mock.calls;
        expect(missing).toMatchObject({ take: 5, where: { isActive: true } });
        expect(daysSince(missing.where.lastSyncedAt.lt)).toBe(2);
        expect(others).toMatchObject({
          take: 3,
          where: { isActive: true, id: { notIn: ['gone-1', 'gone-2'] } },
        });
      });

      it('asks for nothing else when the first list is full', async () => {
        mockPrisma.externalJob.findMany.mockResolvedValueOnce([row('a'), row('b')]);
        await service.verifyJobUrls(2);
        expect(mockPrisma.externalJob.findMany).toHaveBeenCalledTimes(1);
      });

      it('asks Himalayas at its own status address, behind the same protection', async () => {
        const isSafe = jest.spyOn(urlSafety, 'isSafePublicUrlAsync').mockResolvedValue(true);
        const statusLink = 'https://himalayas.app/jobs/api/companies/acme/jobs/dev';
        const applyUrl = 'https://himalayas.app/companies/acme/jobs/dev?utm_source=api';
        mockPrisma.externalJob.findMany.mockResolvedValue([{ ...row('h1'), sourceName: 'himalayas', applyUrl }]);
        mockedAxios.get.mockResolvedValue({ status: 410 } as any);

        expect(await service.verifyJobUrls(1)).toMatchObject({ deactivated: 1 });
        expect(isSafe).toHaveBeenCalledWith(statusLink);
        expect(mockedAxios.get).toHaveBeenLastCalledWith(
          statusLink,
          expect.objectContaining({ httpsAgent: expect.anything(), beforeRedirect: expect.any(Function) }),
        );

        mockedAxios.get.mockClear();
        isSafe.mockResolvedValue(false);
        await service.verifyJobUrls(1);
        expect(mockedAxios.get).not.toHaveBeenCalled();
        isSafe.mockRestore();
      });

      it('never downloads the page behind a link', async () => {
        mockPrisma.externalJob.findMany.mockResolvedValueOnce([row('a')]);
        await service.verifyJobUrls(1);
        expect(mockedAxios.get.mock.calls[0][1]).toMatchObject({
          responseType: 'stream',
          httpAgent: expect.anything(),
          beforeRedirect: expect.any(Function),
        });
        expect(destroy).toHaveBeenCalledTimes(1);
      });
    });
  });
});
