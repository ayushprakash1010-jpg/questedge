import { Test, TestingModule } from '@nestjs/testing';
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

    it('should apply search keyword to title, company, department, skills, and description', async () => {
      await service.searchJobs({ search: 'engineer' });
      expect(prisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              { title: { contains: 'engineer', mode: 'insensitive' } },
              { companyName: { contains: 'engineer', mode: 'insensitive' } },
              { descriptionSnippet: { contains: 'engineer', mode: 'insensitive' } },
              { department: { contains: 'engineer', mode: 'insensitive' } },
              { descriptionPlain: { contains: 'engineer', mode: 'insensitive' } },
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
