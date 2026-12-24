import { Test, TestingModule } from '@nestjs/testing';
import * as urlSafety from './services/url-safety.util';
import axios from 'axios';
import { ExternalJobsService } from './external-jobs.service';
import { PrismaService } from '../../prisma/prisma.service';
import { HotCacheService } from '../cache/cache.service';
import { AggregationService } from './services/aggregation.service';
import { MatchPrecomputeService } from './services/match-precompute.service';
import { NotFoundException, BadRequestException } from '@nestjs/common';

describe('ExternalJobsService', () => {
  let service: ExternalJobsService;
  let prisma: any;
  let aggregation: any;
  let matchPrecompute: any;

  const mockJob = {
    id: 'job-1',
    sourceName: 'greenhouse',
    sourceId: 'gh-123',
    title: 'Senior Full Stack Engineer',
    companyName: 'Stripe',
    companyLogoUrl: 'https://logo.com/stripe.png',
    location: 'Bengaluru, India',
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    isRemote: false,
    workplaceType: 'OnSite',
    salaryMin: 3500000,
    salaryMax: 5000000,
    salaryCurrency: 'INR',
    salaryPeriod: 'Annual',
    salaryRaw: '₹35L - ₹50L',
    descriptionSnippet: 'We are looking for a Senior Full Stack Engineer...',
    descriptionHtml: '<p>Full JD</p>',
    descriptionPlain: 'Full JD plain',
    employmentType: 'FullTime',
    department: 'Engineering',
    extractedSkills: ['react', 'node.js', 'typescript', 'postgres'],
    tags: ['engineering', 'backend'],
    experienceLevel: 'Senior',
    applyUrl: 'https://boards.greenhouse.io/stripe/jobs/123',
    isActive: true,
    postedAt: new Date('2026-11-01T00:00:00Z'),
    createdAt: new Date('2026-11-01T00:00:00Z'),
  };

  beforeEach(async () => {
    prisma = {
      externalJob: {
        findMany: jest.fn().mockResolvedValue([mockJob]),
        findUnique: jest.fn().mockResolvedValue(mockJob),
        update: jest.fn().mockResolvedValue(mockJob),
        count: jest.fn().mockResolvedValue(1),
        groupBy: jest.fn().mockResolvedValue([
          { sourceName: 'greenhouse', _count: { id: 1 } },
        ]),
      },
      externalJobMatch: {
        findMany: jest.fn().mockResolvedValue([
          {
            externalJobId: 'job-1',
            totalScore: 92,
            skillsScore: 38,
            experienceScore: 25,
            roleFitScore: 18,
            preferencesScore: 11,
            matchedSkills: ['react', 'typescript'],
            missingSkills: ['postgres'],
            externalJob: mockJob,
          },
        ]),
        findUnique: jest.fn().mockResolvedValue({
          totalScore: 92,
          skillsScore: 38,
          matchedSkills: ['react', 'typescript'],
        }),
      },
      externalSavedJob: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'save-1', savedAt: new Date(), externalJob: mockJob },
        ]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'save-1' }),
        delete: jest.fn().mockResolvedValue({ id: 'save-1' }),
        count: jest.fn().mockResolvedValue(1),
      },
      externalJobClick: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'click-1', clickedAt: new Date(), externalJob: mockJob },
        ]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'click-1' }),
        update: jest.fn().mockResolvedValue({ id: 'click-1' }),
        count: jest.fn().mockResolvedValue(1),
      },
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'cand-1' }),
        findFirst: jest.fn().mockResolvedValue({ id: 'cand-1' }),
      },
    };

    const cache = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    };

    aggregation = {
      seedDefaultSources: jest.fn().mockResolvedValue(190),
      syncAtsSources: jest.fn().mockResolvedValue([]),
      syncRemoteSources: jest.fn().mockResolvedValue([]),
      syncAggregatorSources: jest.fn().mockResolvedValue([]),
    };

    matchPrecompute = {
      computeAllMatches: jest.fn().mockResolvedValue({
        candidatesProcessed: 5,
        matchesWritten: 50,
      }),
      computeMatchesForCandidate: jest.fn().mockResolvedValue(1),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExternalJobsService,
        { provide: PrismaService, useValue: prisma },
        { provide: HotCacheService, useValue: cache },
        { provide: AggregationService, useValue: aggregation },
        { provide: MatchPrecomputeService, useValue: matchPrecompute },
      ],
    }).compile();

    service = module.get<ExternalJobsService>(ExternalJobsService);
  });

  describe('searchJobs()', () => {
    it('should return paginated jobs with defaults', async () => {
      const result = await service.searchJobs({});
      expect(result.jobs).toHaveLength(1);
      expect(result.pagination.page).toBe(1);
      expect(result.pagination.total).toBe(1);
      expect(result.pagination.totalPages).toBe(1);
      expect(prisma.externalJob.findMany).toHaveBeenCalled();
    });

    it('should apply search keyword to title, company, department, location, and skills', async () => {
      await service.searchJobs({ search: 'engineer' });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              { title: { contains: 'engineer', mode: 'insensitive' } },
              { companyName: { contains: 'engineer', mode: 'insensitive' } },
              { department: { contains: 'engineer', mode: 'insensitive' } },
              { location: { contains: 'engineer', mode: 'insensitive' } },
              { extractedSkills: { array_contains: ['Engineer'] } },
            ]),
          }),
        }),
      );
    });

    it('should rank jobs by Best Match / relevance when sortBy=match', async () => {
      prisma.externalJob.findMany.mockResolvedValueOnce([
        { ...mockJob, id: 'low', title: 'QA Tester', extractedSkills: ['jira'] },
        { ...mockJob, id: 'high', title: 'React TypeScript Engineer', extractedSkills: ['react', 'typescript'] },
      ]);
      prisma.externalJobMatch.findMany
        .mockResolvedValueOnce([{ computedAt: new Date('2026-11-29T06:00:00Z') }])
        .mockResolvedValueOnce([
          { externalJobId: 'low', totalScore: 30, matchedSkills: [] },
          { externalJobId: 'high', totalScore: 90, matchedSkills: ['react', 'typescript'] },
        ]);

      const result = await service.searchJobs(
        { search: 'React', sortBy: 'match' },
        'cand-1',
      );
      expect(result.jobs[0].id).toBe('high');
      expect(result.jobs[1].id).toBe('low');
    });

    it('should apply location filter', async () => {
      await service.searchJobs({ location: 'Bengaluru' });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [
              { city: { contains: 'Bengaluru', mode: 'insensitive' } },
              { state: { contains: 'Bengaluru', mode: 'insensitive' } },
              { location: { contains: 'Bengaluru', mode: 'insensitive' } },
            ],
          }),
        }),
      );
    });

    it('should apply combined search and location filters via AND clause', async () => {
      await service.searchJobs({ search: 'React', location: 'Bengaluru' });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.any(Array),
          }),
        }),
      );
    });

    it('should filter by workplaceType and experienceLevel', async () => {
      await service.searchJobs({
        workplaceType: 'Remote' as any,
        experienceLevel: 'Senior',
        sourceName: 'greenhouse',
      });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            workplaceType: 'Remote',
            experienceLevel: 'Senior',
            sourceName: 'greenhouse',
          }),
        }),
      );
    });

    it('should filter by salary bounds', async () => {
      await service.searchJobs({ salaryMin: 3000000, salaryMax: 6000000 });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            salaryMax: { gte: 3000000 },
            salaryMin: { lte: 6000000 },
          }),
        }),
      );
    });

    it('should filter by postedWithin cutoff', async () => {
      await service.searchJobs({ postedWithin: '24h' });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            postedAt: expect.objectContaining({
              gte: expect.any(Date),
            }),
          }),
        }),
      );
    });

    it('should deduplicate identical or regional-suffix duplicates in searchJobs()', async () => {
      prisma.externalJob.findMany.mockResolvedValueOnce([
        {
          ...mockJob,
          id: 'elastic-1',
          companyName: 'Elastic',
          title: 'Senior Software Engineer - Serverless',
        },
        {
          ...mockJob,
          id: 'elastic-2',
          companyName: 'Elastic',
          title: 'Senior Software Engineer - Serverless',
        },
        {
          ...mockJob,
          id: 'sanity-noram',
          companyName: 'Sanity',
          title: 'Senior Support Engineer, NORAM',
        },
        {
          ...mockJob,
          id: 'sanity-base',
          companyName: 'Sanity',
          title: 'Senior Support Engineer',
        },
      ]);
      prisma.externalJob.count.mockResolvedValueOnce(4);

      const result = await service.searchJobs({ limit: 15, page: 1 });
      expect(result.jobs.map((j: any) => j.id)).toEqual(['elastic-1', 'sanity-noram']);
      expect(result.pagination.total).toBe(2);
    });

    it('should attach matchScore and matchedSkills when candidateProfileId is provided', async () => {
      const result = await service.searchJobs({}, 'candidate-123');
      expect(result.jobs[0].matchScore).toBe(92);
      expect(result.jobs[0].matchedSkills).toEqual(['react', 'typescript']);
    });
  });

  describe('searchJobs() default list', () => {
    const whereOf = () => prisma.externalJob.findMany.mock.calls[0][0].where;

    it('shows jobs in India and open remote jobs unless asked for the whole world', async () => {
      await service.searchJobs({});
      expect(whereOf().country).toEqual({ in: ['IN', 'WW'] });
      // Rows the old code labelled "IN" without knowing the place stay out until the next sync.
      expect(whereOf().NOT).toEqual({
        country: 'IN',
        city: null,
        location: { in: ['IN', 'Remote'] },
      });

      prisma.externalJob.findMany.mockClear();
      await service.searchJobs({ scope: 'worldwide' });
      expect(whereOf()).toEqual({ isActive: true });
    });

    it.each([
      [{ workplaceType: 'Onsite' }, { workplaceType: 'OnSite' }],
      [{ workplaceType: 'OnSite' }, { workplaceType: 'OnSite' }],
      [{ experienceLevel: 'intern' }, { experienceLevel: 'Intern' }],
      [{ experienceLevel: 'entry' }, { experienceLevel: 'Fresher' }],
      [{ experienceLevel: 'junior' }, { experienceLevel: 'Fresher' }],
      [{ experienceLevel: 'Fresher' }, { experienceLevel: 'Fresher' }],
      [{ experienceLevel: 'mid' }, { experienceLevel: 'Mid' }],
      [{ experienceLevel: 'lead' }, { experienceLevel: 'Lead' }],
    ])('turns the filter %j into the stored value %j', async (sent, stored) => {
      await service.searchJobs(sent);
      expect(whereOf()).toMatchObject(stored);
    });

    it.each([
      ['Bangalore', 'Bengaluru'],
      ['Gurgaon', 'Gurugram'],
      ['Delhi', 'Delhi'], // "New Delhi" contains it
    ])('finds %s jobs under the stored city name', async (sent, stored) => {
      await service.searchJobs({ location: sent });
      expect(whereOf().OR[0]).toEqual({ city: { contains: stored, mode: 'insensitive' } });
    });
  });

  describe('searchJobs() paging', () => {
    // 40 postings, newest first, of which every fourth repeats the one before it: 30 different jobs.
    const postings = Array.from({ length: 40 }, (_, i) => ({
      id: `job-${i}`,
      title: `Engineer ${i % 4 === 3 ? i - 1 : i}`,
      companyName: 'Acme',
    }));
    const kept = postings.filter((_, i) => i % 4 !== 3).map((j) => j.id);

    beforeEach(() => {
      prisma.externalJob.findMany.mockImplementation(async ({ where }: any) =>
        where.id
          ? // The database returns the page in any order it likes.
            [...where.id.in].reverse().map((id: string) => ({ ...mockJob, id }))
          : postings,
      );
    });

    it('fills every page and never repeats or skips a job', async () => {
      const seen: string[] = [];
      for (const page of [1, 2, 3]) {
        const { jobs, pagination } = await service.searchJobs({ page, limit: 12 });
        expect(pagination).toEqual({
          page,
          limit: 12,
          total: 30,
          totalPages: 3,
          hasNext: page < 3,
        });
        seen.push(...jobs.map((j) => j.id));
      }
      expect(seen).toEqual(kept);
    });

    it('returns an empty page, not an error, after the last one', async () => {
      const { jobs, pagination } = await service.searchJobs({ page: 9, limit: 12 });
      expect(jobs).toEqual([]);
      expect(pagination.hasNext).toBe(false);
    });

    it('loads full details only for the jobs on the page', async () => {
      const { jobs } = await service.searchJobs({ page: 2, limit: 12 });

      const [list, details] = prisma.externalJob.findMany.mock.calls.map(([args]: any) => args);
      expect(Object.keys(list.select)).toEqual(['id', 'title', 'companyName']);
      expect(details.where).toEqual({ id: { in: kept.slice(12, 24) } });
      expect(jobs[0].descriptionSnippet).toBe(mockJob.descriptionSnippet);
      expect(prisma.externalJob.findMany).toHaveBeenCalledTimes(2);
    });

    it('ranks a strong match first even when it is the oldest posting', async () => {
      prisma.externalJobMatch.findMany.mockResolvedValue([
        { externalJobId: 'job-38', totalScore: 91, matchedSkills: ['React'] },
      ]);
      const { jobs } = await service.searchJobs({ sortBy: 'match', limit: 12 }, 'cand-1');
      expect(jobs[0]).toMatchObject({ id: 'job-38', matchScore: 91 });
      // Everything without a stored match keeps the newest-first order.
      expect(jobs[1]).toMatchObject({ id: 'job-0', matchScore: null });
    });
  });

  describe('searchJobs() words inside longer words', () => {
    const listOf = (...postings: object[]) =>
      prisma.externalJob.findMany.mockImplementation(async ({ where }: any) =>
        where.id ? where.id.in.map((id: string) => ({ ...mockJob, id })) : postings,
      );

    it('counts and lists only real hits for a short word', async () => {
      listOf(
        { id: 'retail', title: 'Retail Lead', companyName: 'A', location: 'Mumbai', extractedSkills: [] },
        { id: 'title', title: 'AI Engineer', companyName: 'B', location: 'Pune', extractedSkills: [] },
        { id: 'skill', title: 'Data Scientist', companyName: 'C', location: 'Pune', extractedSkills: ['Ai'] },
      );
      const { jobs, pagination } = await service.searchJobs({ search: 'ai' });
      expect(jobs.map((j) => j.id)).toEqual(['title', 'skill']);
      expect(pagination.total).toBe(2);
    });

    it('ranks a Java job above a JavaScript job for "java"', async () => {
      listOf(
        { id: 'js', title: 'JavaScript Developer', companyName: 'A', extractedSkills: ['Java', 'Javascript'] },
        { id: 'java', title: 'Java Developer', companyName: 'B', extractedSkills: ['Java'] },
      );
      const { jobs } = await service.searchJobs({ search: 'java', sortBy: 'relevance' });
      expect(jobs.map((j) => j.id)).toEqual(['java', 'js']);
    });
  });

  describe('searchJobs() one job posted for several places', () => {
    const posting = (id: string, location: string, country: string, extra: object = {}) => ({
      id,
      title: 'Backend Engineer',
      companyName: 'Acme',
      location,
      city: null,
      country,
      ...extra,
    });
    const idsFor = async (postings: object[], dto: object) => {
      prisma.externalJob.findMany.mockImplementation(async ({ where }: any) =>
        where.id ? where.id.in.map((id: string) => ({ ...mockJob, id })) : postings,
      );
      const { jobs, pagination } = await service.searchJobs(dto);
      expect(pagination.total).toBe(jobs.length);
      return jobs.map((j) => j.id);
    };
    const inIndia = posting('india', 'Pune, Maharashtra', 'IN', { city: 'Pune' });

    it('worldwide: shows the posting in India, even when one abroad is newer', async () => {
      const berlin = posting('berlin', 'Berlin', 'DE');
      const other = posting('other', 'Oslo', 'NO', { title: 'Designer' });
      expect(await idsFor([berlin, other, inIndia], { scope: 'worldwide' })).toEqual(['other', 'india']);
    });

    it('worldwide: an open remote posting wins as well', async () => {
      const postings = [posting('us', 'Austin', 'US'), posting('open', 'Remote (Anywhere)', 'WW')];
      expect(await idsFor(postings, { scope: 'worldwide' })).toEqual(['open']);
    });

    it('worldwide: a row that was saved as "IN" without a known place does not win', async () => {
      const postings = [posting('us', 'Austin', 'US'), posting('unknown', 'Remote', 'IN')];
      expect(await idsFor(postings, { scope: 'worldwide' })).toEqual(['us']);
    });

    it('worldwide: without a posting for India, the first one stays', async () => {
      const postings = [posting('us', 'Austin', 'US'), posting('de', 'Berlin', 'DE')];
      expect(await idsFor(postings, { scope: 'worldwide' })).toEqual(['us']);
    });
  });

  describe('searchJobs() highest salary', () => {
    it('puts jobs without a salary last and compares currencies and pay periods', async () => {
      const pay = (id: string, salaryMax: any, salaryCurrency: any, salaryPeriod: any) => ({
        id,
        title: id,
        companyName: 'Acme',
        salaryMin: null,
        salaryMax,
        salaryCurrency,
        salaryPeriod,
      });
      prisma.externalJob.findMany.mockResolvedValueOnce([
        pay('korea', '315000000', 'KRW', 'YEAR'),
        pay('india', '8300000', 'INR', 'YEAR'),
        pay('us', '380000', 'USD', 'YEAR'),
        pay('intern', '5000', 'INR', 'MONTH'),
        pay('hourly', '100', 'USD', 'HOUR'),
        pay('unknown', null, null, null),
      ]);

      const { jobs } = await service.searchJobs({ sortBy: 'salary' });
      expect(jobs.map((j) => j.id)).toEqual([
        'us', // $380,000
        'korea', // about $220,000
        'hourly', // about $208,000
        'india', // about $95,000
        'intern',
        'unknown',
      ]);
    });

    it('asks the database for empty values last, for salary and for dates', async () => {
      const newestFirst = { postedAt: { sort: 'desc', nulls: 'last' } };
      await service.searchJobs({ sortBy: 'salary' });
      expect(prisma.externalJob.findMany.mock.calls[0][0].orderBy).toEqual([
        { salaryMax: { sort: 'desc', nulls: 'last' } },
        newestFirst,
      ]);

      prisma.externalJob.findMany.mockClear();
      await service.searchJobs({});
      expect(prisma.externalJob.findMany.mock.calls[0][0].orderBy).toEqual(newestFirst);
    });
  });

  describe('saved state in lists', () => {
    beforeEach(() => {
      prisma.externalSavedJob.findMany.mockResolvedValue([{ externalJobId: 'job-1' }]);
    });

    it('marks saved jobs in search results', async () => {
      const { jobs } = await service.searchJobs({}, 'cand-1');
      expect(jobs[0].isSaved).toBe(true);
      expect(prisma.externalSavedJob.findMany).toHaveBeenCalledWith({
        where: { candidateProfileId: 'cand-1', externalJobId: { in: ['job-1'] } },
        select: { externalJobId: true },
      });
    });

    it('does not look up saves for someone without a candidate profile', async () => {
      const { jobs } = await service.searchJobs({});
      expect(jobs[0]).not.toHaveProperty('isSaved');
      expect(prisma.externalSavedJob.findMany).not.toHaveBeenCalled();
    });

    it('marks saved jobs in recommendations, but keeps the mark out of the cache', async () => {
      const cache = (service as any).cache;
      const [fresh] = await service.getRecommendedJobs('cand-1', 10);
      expect(fresh.isSaved).toBe(true);
      const stored = cache.set.mock.calls[0][1];
      expect(stored.items[0]).not.toHaveProperty('isSaved');

      // The bookmark is removed while the list is still cached.
      cache.get.mockResolvedValueOnce(stored);
      prisma.externalSavedJob.findMany.mockResolvedValueOnce([]);
      const [cached] = await service.getRecommendedJobs('cand-1', 10);
      expect(cached.id).toBe('job-1');
      expect(cached).not.toHaveProperty('isSaved');
    });
  });

  describe('getJobById()', () => {
    it('should return job with matchData and isSaved', async () => {
      const result = await service.getJobById('job-1', 'candidate-123');
      expect(result.id).toBe('job-1');
      expect(result.matchData).toBeDefined();
      expect(result.isSaved).toBe(false);
    });

    it('should throw NotFoundException if job does not exist', async () => {
      prisma.externalJob.findUnique.mockResolvedValueOnce(null);
      await expect(service.getJobById('unknown-id')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw NotFoundException if job is inactive', async () => {
      prisma.externalJob.findUnique.mockResolvedValueOnce({
        ...mockJob,
        isActive: false,
      });
      await expect(service.getJobById('job-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('toggleSave()', () => {
    it('should create save record if not saved yet', async () => {
      prisma.externalSavedJob.findUnique.mockResolvedValueOnce(null);
      const result = await service.toggleSave('cand-1', 'job-1');
      expect(result.saved).toBe(true);
      expect(prisma.externalSavedJob.create).toHaveBeenCalledWith({
        data: { candidateProfileId: 'cand-1', externalJobId: 'job-1' },
      });
    });

    it('should delete save record if already saved (toggle off)', async () => {
      prisma.externalSavedJob.findUnique.mockResolvedValueOnce({
        id: 'save-123',
      });
      const result = await service.toggleSave('cand-1', 'job-1');
      expect(result.saved).toBe(false);
      expect(prisma.externalSavedJob.delete).toHaveBeenCalledWith({
        where: { id: 'save-123' },
      });
    });
  });

  describe('recordClick()', () => {
    it('should record click event and return external applyUrl', async () => {
      const result = await service.recordClick('cand-1', 'job-1');
      expect(result.applyUrl).toBe(mockJob.applyUrl);
      expect(prisma.externalJobClick.create).toHaveBeenCalledWith({
        data: { candidateProfileId: 'cand-1', externalJobId: 'job-1' },
      });
    });

    it('should throw NotFoundException if job is not found', async () => {
      prisma.externalJob.findUnique.mockResolvedValueOnce(null);
      await expect(service.recordClick('cand-1', 'unknown')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('reportApplied()', () => {
    it('should update existing click record with appliedAt', async () => {
      prisma.externalJobClick.findFirst.mockResolvedValueOnce({
        id: 'click-123',
      });
      const result = await service.reportApplied('cand-1', 'job-1');
      expect(result.reported).toBe(true);
      expect(prisma.externalJobClick.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'click-123' },
          data: expect.objectContaining({ selfReportedApplied: true }),
        }),
      );
    });

    it('should create new click record if none existed', async () => {
      prisma.externalJobClick.findFirst.mockResolvedValueOnce(null);
      const result = await service.reportApplied('cand-1', 'job-1');
      expect(result.reported).toBe(true);
      expect(prisma.externalJobClick.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            candidateProfileId: 'cand-1',
            externalJobId: 'job-1',
            selfReportedApplied: true,
          }),
        }),
      );
    });
  });

  describe('reportInactive()', () => {
    it('should report job and update verified timestamp', async () => {
      prisma.externalJob.findUnique.mockResolvedValueOnce({
        id: 'job-1',
        applyUrl: 'https://careers.example.com/job-1',
        isActive: true,
        companyName: 'Acme',
      });

      const result = await service.reportInactive('job-1', 'cand-1');
      expect(result.reported).toBe(true);
      expect(prisma.externalJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'job-1' },
          data: expect.objectContaining({
            lastVerifiedAt: expect.any(Date),
          }),
        }),
      );
    });

    it('should throw NotFoundException if job does not exist', async () => {
      prisma.externalJob.findUnique.mockResolvedValueOnce(null);
      await expect(service.reportInactive('invalid-job')).rejects.toThrow();
    });

    describe('opening the page of the employer', () => {
      const get = jest.spyOn(axios, 'get');
      const report = (isActive: boolean, applyUrl = 'https://93.184.216.34/job') => {
        prisma.externalJob.findUnique.mockResolvedValueOnce({ id: 'job-1', applyUrl, isActive, companyName: 'Acme' });
        return service.reportInactive('job-1', 'cand-1');
      };
      afterEach(() => get.mockReset());
      afterAll(() => get.mockRestore());

      it('reads the status and drops the page without downloading it', async () => {
        const destroy = jest.fn();
        get.mockResolvedValue({ status: 410, data: { destroy } });
        expect(await report(true)).toMatchObject({ deactivated: true });
        expect(get.mock.calls[0][1]).toMatchObject({ responseType: 'stream', timeout: 5000 });
        // The protection against internal addresses is still in place.
        expect(get.mock.calls[0][1]).toMatchObject({
          httpAgent: expect.anything(),
          httpsAgent: expect.anything(),
          beforeRedirect: expect.any(Function),
        });
        expect(destroy).toHaveBeenCalledTimes(1);
      });

      it('asks Himalayas at its own status address, behind the same protection', async () => {
        const protect = jest.spyOn(urlSafety, 'buildSsrfSafeAxiosConfig').mockResolvedValue({ maxRedirects: 5 } as any);
        const statusLink = 'https://himalayas.app/jobs/api/companies/acme/jobs/dev';
        get.mockResolvedValue({ status: 410 });
        const result = await report(true, 'https://himalayas.app/companies/acme/jobs/dev?utm_source=api');
        expect(result).toMatchObject({ deactivated: true });
        expect(protect).toHaveBeenCalledWith(statusLink, 5);
        expect(get).toHaveBeenCalledWith(statusLink, expect.objectContaining({ maxRedirects: 5 }));
        protect.mockRestore();
      });

      it('never opens an internal address', async () => {
        expect(await report(true, 'http://169.254.169.254/latest')).toMatchObject({ deactivated: false });
        expect(get).not.toHaveBeenCalled();
      });

      it('opens nothing when the job is closed already', async () => {
        expect(await report(false)).toMatchObject({ reported: true, deactivated: true });
        expect(get).not.toHaveBeenCalled();
      });
    });
  });

  describe('getSavedJobs()', () => {
    it('should return saved jobs with pagination', async () => {
      const result = await service.getSavedJobs('cand-1', 1, 10);
      expect(result.savedJobs).toHaveLength(1);
      expect(result.savedJobs[0].id).toBe('job-1');
      expect(result.pagination.total).toBe(1);
    });
  });

  describe('getClickHistory()', () => {
    it('should return click history with pagination', async () => {
      const result = await service.getClickHistory('cand-1', 1, 10);
      expect(result.history).toHaveLength(1);
      expect(result.pagination.total).toBe(1);
    });
  });

  describe('getRecommendedJobs()', () => {
    it('should return recommended jobs sorted by match score with scoring breakdown', async () => {
      const result = await service.getRecommendedJobs('cand-1', 10);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('job-1');
      expect(result[0].matchScore).toBe(92);
      expect(result[0].skillsScore).toBe(38);
      expect(result[0].matchedSkills).toEqual(['react', 'typescript']);
    });

    it('should recompute stale matches when candidate profile updated or algorithm bumped and deduplicate identical listings', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValueOnce({
        id: 'cand-1',
        updatedAt: new Date('2026-11-29T06:00:00Z'),
      });
      prisma.externalJobMatch.findMany
        .mockResolvedValueOnce([
          {
            externalJobId: 'old-1',
            totalScore: 87,
            computedAt: new Date('2026-11-28T00:00:00Z'),
            externalJob: { id: 'old-1', title: 'Payroll Analyst', companyName: 'OldCo' },
          },
        ])
        .mockResolvedValueOnce([
          {
            externalJobId: 'dev-1',
            totalScore: 88,
            skillsScore: 34,
            experienceScore: 25,
            roleFitScore: 20,
            preferencesScore: 9,
            matchedSkills: ['react', 'typescript'],
            missingSkills: [],
            computedAt: new Date('2026-11-29T06:05:00Z'),
            externalJob: { ...mockJob, id: 'dev-1', title: 'Full Stack Engineer', companyName: 'Elastic' },
          },
          {
            externalJobId: 'dev-1-dup',
            totalScore: 86,
            skillsScore: 34,
            experienceScore: 25,
            roleFitScore: 20,
            preferencesScore: 7,
            matchedSkills: ['react', 'typescript'],
            missingSkills: [],
            computedAt: new Date('2026-11-29T06:05:00Z'),
            externalJob: { ...mockJob, id: 'dev-1-dup', title: 'Full Stack Engineer', companyName: 'Elastic' },
          },
          {
            externalJobId: 'low-1',
            totalScore: 25,
            skillsScore: 0,
            experienceScore: 10,
            roleFitScore: 0,
            preferencesScore: 15,
            matchedSkills: [],
            missingSkills: [],
            computedAt: new Date('2026-11-29T06:05:00Z'),
            externalJob: { ...mockJob, id: 'low-1', title: 'Payroll Analyst', companyName: 'OtherCo' },
          },
        ]);

      const result = await service.getRecommendedJobs('cand-1', 10);
      expect(matchPrecompute.computeMatchesForCandidate).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('dev-1');
    });

    it('should serve cached recommendations when cache is valid and profile has not changed', async () => {
      const moduleRef = service as any;
      const cachedItems = [{ ...mockJob, id: 'cached-1', matchScore: 95 }];
      moduleRef.cache.get.mockResolvedValueOnce({
        items: cachedItems,
        algoAt: Date.now(),
        candidateUpdatedAtMs: new Date('2026-11-29T05:00:00Z').getTime(),
        cachedAtMs: Date.now(),
      });
      prisma.candidateProfile.findUnique.mockResolvedValueOnce({
        updatedAt: new Date('2026-11-29T04:00:00Z'),
      });

      const result = await service.getRecommendedJobs('cand-1', 20);
      expect(result).toEqual(cachedItems);
      expect(prisma.externalJobMatch.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getStats()', () => {
    it('should return aggregation statistics', async () => {
      const stats = await service.getStats();
      expect(stats.totalJobs).toBe(1);
      expect(stats.activeJobs).toBe(1);
      expect(stats.sourceBreakdown).toEqual([{ source: 'greenhouse', count: 1 }]);
      expect(stats.totalClicks).toBe(1);
      expect(stats.totalSaves).toBe(1);
    });
  });

  describe('triggerManualSync()', () => {
    it('should initiate background sync and return status message', async () => {
      const res = await service.triggerManualSync();
      expect(res.status).toBe('Sync initiated in background');
      expect(res.message).toBeDefined();
    });
  });

  describe('recruiter / non-candidate isolation (no cross-user CandidateProfile leak)', () => {
    it('resolveCandidateId returns null instead of Recruiter user.id when no CandidateProfile exists', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      prisma.candidateProfile.findFirst.mockResolvedValue(null);

      const resolved = await service.resolveCandidateId({
        id: 'recruiter-uuid-999',
        auth0Sub: 'auth0|recruiter-999',
        email: 'recruiter@example.com',
        userType: 'RECRUITER',
      });

      expect(resolved).toBeNull();
    });

    it('toggleSave rejects with BadRequestException instead of FK crash when candidateProfile does not exist', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.toggleSave('non-existent-recruiter-id', 'job-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.externalSavedJob.create).not.toHaveBeenCalled();
    });

    it('recordClick and reportApplied reject instead of falling back to another user candidateProfile', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      prisma.candidateProfile.findFirst.mockResolvedValue({ id: 'victim-cand-id' });

      await expect(
        service.recordClick('non-existent-recruiter-id', 'job-1'),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.reportApplied('non-existent-recruiter-id', 'job-1'),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.externalJobClick.create).not.toHaveBeenCalled();
    });

    it('getClickHistory returns empty history instead of reading another user clicks', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValueOnce(null);
      prisma.candidateProfile.findFirst.mockResolvedValueOnce({ id: 'victim-cand-id' });

      const result = await service.getClickHistory('non-existent-recruiter-id', 1, 20);
      expect(result.history).toEqual([]);
      expect(result.pagination.total).toBe(0);
      expect(prisma.externalJobClick.findMany).not.toHaveBeenCalled();
    });
  });

  describe('Phase 2 scoring parity & single-flight recompute', () => {
    it('searchJobs preserves explicit 0 matchScore instead of coercing to null', async () => {
      prisma.externalJobMatch.findMany.mockResolvedValueOnce([
        {
          externalJobId: 'job-1',
          totalScore: 0,
          matchedSkills: [],
        },
      ]);

      const res = await service.searchJobs({}, 'cand-1');
      expect(res.jobs[0].matchScore).toBe(0);
      expect(res.jobs[0].matchedSkills).toEqual([]);
    });

    it('deduplicates concurrent stale recomputations for the same candidate', async () => {
      prisma.externalJobMatch.findMany.mockResolvedValue([
        {
          externalJobId: 'old-1',
          totalScore: 80,
          computedAt: new Date('2026-11-28T00:00:00Z'),
          externalJob: mockJob,
        },
      ]);
      prisma.candidateProfile.findUnique.mockResolvedValue({
        id: 'cand-flight',
        updatedAt: new Date('2026-12-13T00:00:00Z'),
      });

      let resolveCompute!: (v: number) => void;
      matchPrecompute.computeMatchesForCandidate.mockImplementationOnce(
        () =>
          new Promise<number>((resolve) => {
            resolveCompute = resolve;
          }),
      );

      const p1 = service.getRecommendedJobs('cand-flight', 10);
      const p2 = service.getRecommendedJobs('cand-flight', 10);
      // Let both promises await in-flight promise
      await new Promise((r) => setTimeout(r, 15));
      resolveCompute(1);
      await Promise.all([p1, p2]);

      expect(matchPrecompute.computeMatchesForCandidate).toHaveBeenCalledTimes(1);
    });
  });
});
