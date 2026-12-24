import { AggregationService, HIDDEN_BY_ADMIN } from './aggregation.service';
import { NormalizerService } from './normalizer.service';
import { MOVED_BOARDS, SEED_COMPANIES } from '../config/seed-companies';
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
  const mockCareerjet = { sourceName: 'careerjet', fetchJobs: jest.fn() };
  const mockJsearch = { sourceName: 'jsearch', fetchJobs: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AggregationService(
      mockPrisma as any,
      new NormalizerService(),
      mockGreenhouse as any,
      mockLever as any,
      mockAshby as any,
      mockJobicy as any,
      mockRemotive as any,
      mockRemoteok as any,
      mockCareerjet as any,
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
});

