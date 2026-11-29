import { MatchPrecomputeService } from './match-precompute.service';
import { NormalizerService } from './normalizer.service';

describe('MatchPrecomputeService', () => {
  let service: MatchPrecomputeService;

  const mockPrisma = {
    candidateProfile: { findMany: jest.fn() },
    externalJob: { findMany: jest.fn() },
    externalJobMatch: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new MatchPrecomputeService(
      mockPrisma as any,
      new NormalizerService(),
    );
  });

  // ── Helper factories ──────────────────────────────────────────────

  function makeCandidate(overrides: any = {}) {
    return {
      id: 'cand-1',
      skills: ['React', 'Node.js', 'TypeScript', 'Python'],
      experienceYears: 5,
      currentLocation: 'Bengaluru',
      preferredLocations: ['Bengaluru', 'Mumbai'],
      workModel: 'hybrid',
      currentCtc: 1500000,
      expectedCtc: 2000000,
      noticePeriodDays: 30,
      preferredRoles: ['Full Stack Developer', 'Backend Engineer'],
      preferredIndustries: [],
      currentDesignation: 'Software Engineer',
      headline: 'Full Stack Developer',
      ...overrides,
    };
  }

  function makeJob(overrides: any = {}) {
    return {
      id: 'job-1',
      title: 'Senior Full Stack Developer',
      extractedSkills: ['React', 'Node.js', 'TypeScript', 'PostgreSQL'],
      experienceLevel: 'Senior',
      location: 'Bengaluru, Karnataka',
      city: 'Bengaluru',
      workplaceType: 'Hybrid',
      salaryMin: 1800000,
      salaryMax: 3000000,
      salaryCurrency: 'INR',
      employmentType: 'Full-time',
      department: 'Engineering',
      companyName: 'TestCorp',
      ...overrides,
    };
  }

  // ── computeMatchesForCandidate() ──────────────────────────────────

  describe('computeMatchesForCandidate()', () => {
    it('should write matches to the database', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate();
      const jobs = [makeJob()];

      const count = await service.computeMatchesForCandidate(candidate, jobs);
      expect(count).toBe(1);
      expect(mockPrisma.externalJobMatch.deleteMany).toHaveBeenCalledWith({
        where: { candidateProfileId: 'cand-1' },
      });
      expect(mockPrisma.externalJobMatch.createMany).toHaveBeenCalledTimes(1);
    });

    it('should keep at most 100 matches', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 100 });

      const candidate = makeCandidate();
      const jobs = Array.from({ length: 120 }, (_, i) =>
        makeJob({ id: `job-${i}`, title: `Role ${i}` }),
      );

      const count = await service.computeMatchesForCandidate(candidate, jobs);
      expect(count).toBe(100);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      expect(createCall.data.length).toBe(100);
    });

    it('should fetch jobs from DB when not provided', async () => {
      mockPrisma.externalJob.findMany.mockResolvedValue([makeJob()]);
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate();
      await service.computeMatchesForCandidate(candidate);

      expect(mockPrisma.externalJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isActive: true },
        }),
      );
    });
  });

  // ── Scoring dimension tests ───────────────────────────────────────

  describe('scoring dimensions', () => {
    it('should give high skills score for matching skills', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate({
        skills: ['React', 'Node.js', 'TypeScript', 'PostgreSQL'],
      });
      const jobs = [
        makeJob({
          extractedSkills: ['React', 'Node.js', 'TypeScript', 'PostgreSQL'],
        }),
      ];

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.skillsScore).toBe(40); // 4/4 skills = 100% of 40
    });

    it('should give zero skills score for no matching skills', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate({
        skills: ['Ruby', 'Rails', 'PHP'],
      });
      const jobs = [
        makeJob({
          extractedSkills: ['Java', 'Spring', 'Kafka', 'AWS'],
        }),
      ];

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.skillsScore).toBe(0);
    });

    it('should give zero skills score when no job skills listed', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate();
      const jobs = [makeJob({ title: 'Operations Coordinator', department: 'Operations', extractedSkills: [] })];

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.skillsScore).toBe(0);
    });

    it('should give high experience score for matching level', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate({ experienceYears: 7 });
      const jobs = [makeJob({ experienceLevel: 'Senior' })]; // 5-15 range

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.experienceScore).toBe(25); // Exact fit
    });

    it('should give partial experience score for slight mismatch', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate({ experienceYears: 2 });
      const jobs = [makeJob({ experienceLevel: 'Mid' })]; // 3-7 range

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.experienceScore).toBe(18); // Within min-1 to max+2
    });

    it('should give neutral experience score when level not specified', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate();
      const jobs = [makeJob({ title: 'Full Stack Developer', experienceLevel: null })];

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.experienceScore).toBe(10); // Neutral when omitted
    });

    it('should give role fit score when preferred role matches', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate({
        preferredRoles: ['Backend Engineer'],
        headline: 'Backend Engineer',
      });
      const jobs = [
        makeJob({ title: 'Senior Backend Engineer', department: 'Engineering' }),
      ];

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.roleFitScore).toBe(20); // Full match
    });

    it('should clamp total score between 0 and 100', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const candidate = makeCandidate();
      const jobs = [makeJob()];

      await service.computeMatchesForCandidate(candidate, jobs);

      const createCall = mockPrisma.externalJobMatch.createMany.mock.calls[0][0];
      const match = createCall.data[0];
      expect(match.totalScore).toBeGreaterThanOrEqual(0);
      expect(match.totalScore).toBeLessThanOrEqual(100);
    });

    it('should not match Tailwind to AI or give high scores to unrelated non-tech roles with single generic tags', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 3 });

      const fullStackAiCandidate = makeCandidate({
        skills: ['React', 'Next.js', 'TypeScript', 'Node.js', 'Tailwind', 'AI', 'Python'],
        experienceYears: 1,
        preferredRoles: ['Full-Stack Developer', 'AI Engineer'],
        headline: 'Full-Stack & AI Developer',
      });

      const payrollJob = makeJob({
        id: 'payroll-1',
        title: 'International Payroll Analyst',
        department: 'Finance',
        workplaceType: 'Remote',
        experienceLevel: null,
        extractedSkills: ['Ai'],
      });
      const dealDeskJob = makeJob({
        id: 'deal-1',
        title: 'Deal Desk',
        department: 'Sales',
        workplaceType: 'Remote',
        experienceLevel: null,
        extractedSkills: ['Ai'],
      });
      const realDevJob = makeJob({
        id: 'dev-1',
        title: 'Full Stack Software Engineer',
        department: 'Engineering',
        workplaceType: 'Remote',
        experienceLevel: 'Fresher',
        extractedSkills: ['React', 'TypeScript', 'Node.js', 'Python', 'Docker'],
      });

      await service.computeMatchesForCandidate(fullStackAiCandidate, [
        payrollJob,
        dealDeskJob,
        realDevJob,
      ]);

      const rows = mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data;
      expect(rows[0].externalJobId).toBe('dev-1');
      expect(rows[0].totalScore).toBeGreaterThanOrEqual(75);
      const payrollMatch = rows.find((r: any) => r.externalJobId === 'payroll-1');
      const dealMatch = rows.find((r: any) => r.externalJobId === 'deal-1');
      expect(payrollMatch.totalScore).toBeLessThanOrEqual(30);
      expect(payrollMatch.skillsScore).toBe(0);
      expect(dealMatch.totalScore).toBeLessThanOrEqual(30);
    });

    it('should rank early-career full-stack jobs well above 15+ yr Director and Linux Kernel roles', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 3 });

      const undergradCand = makeCandidate({
        skills: ['React', 'Next.js', 'TypeScript', 'Node.js', 'Python'],
        experienceYears: 1,
        preferredRoles: ['Full-Stack Developer', 'AI Engineer'],
        headline: 'Full-Stack & AI Developer',
      });

      const juniorFullStack = makeJob({
        id: 'fs-entry',
        title: 'Full Stack Web Developer',
        department: 'Engineering',
        workplaceType: 'Remote',
        experienceLevel: 'Fresher',
        requiredExperience: '0-2 years',
        extractedSkills: ['React', 'TypeScript', 'Node.js', 'Python'],
      });
      const linuxKernel = makeJob({
        id: 'kernel-1',
        title: 'Junior Linux Kernel Engineer - Ubuntu',
        department: 'Engineering',
        workplaceType: 'Remote',
        experienceLevel: 'Fresher',
        extractedSkills: ['Python', 'Rust', 'Git', 'Linux', 'Bash'],
      });
      const engDirector = makeJob({
        id: 'dir-1',
        title: 'Software Engineering Director',
        department: 'Engineering',
        workplaceType: 'Remote',
        experienceLevel: 'Lead',
        requiredExperience: '15+ years',
        extractedSkills: ['Python', 'Rust', 'Git', 'Linux', 'Bash'],
      });

      await service.computeMatchesForCandidate(undergradCand, [
        engDirector,
        linuxKernel,
        juniorFullStack,
      ]);

      const rows = mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data;
      expect(rows[0].externalJobId).toBe('fs-entry');
      expect(rows[0].totalScore).toBeGreaterThanOrEqual(85);
      const kernelRow = rows.find((r: any) => r.externalJobId === 'kernel-1');
      const directorRow = rows.find((r: any) => r.externalJobId === 'dir-1');
      expect(kernelRow.totalScore).toBeLessThan(65);
      expect(directorRow.totalScore).toBeLessThan(50);
    });

    it('should rank core software engineering roles above support engineer and solution architect roles for SWE profiles', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 3 });

      const sweCandidate = makeCandidate({
        skills: ['React', 'Next.js', 'TypeScript', 'Node.js', 'Figma'],
        experienceYears: 5,
        preferredRoles: ['Full-Stack Developer', 'Software Engineer'],
        headline: 'Senior Full Stack Engineer',
        workModel: 'remote',
      });

      const sweRole = makeJob({
        id: 'swe-1',
        title: 'Senior Software Engineer, Agent Experience',
        department: 'Engineering',
        workplaceType: 'Remote',
        experienceLevel: 'Senior',
        extractedSkills: ['React', 'TypeScript', 'Node.js', 'Figma'],
      });
      const supportRole = makeJob({
        id: 'support-1',
        title: 'Senior Support Engineer',
        department: 'Support',
        workplaceType: 'Remote',
        experienceLevel: 'Senior',
        extractedSkills: ['JavaScript', 'TypeScript', 'Next.js', 'Figma'],
      });
      const architectRole = makeJob({
        id: 'arch-1',
        title: 'Customer Solution Architect, Team Lead',
        department: 'Customer Engineering',
        workplaceType: 'Remote',
        experienceLevel: 'Senior',
        extractedSkills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL'],
      });

      await service.computeMatchesForCandidate(sweCandidate, [
        supportRole,
        architectRole,
        sweRole,
      ]);

      const rows = mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data;
      expect(rows[0].externalJobId).toBe('swe-1');
      expect(rows[0].totalScore).toBeGreaterThanOrEqual(80);
      const supportMatch = rows.find((r: any) => r.externalJobId === 'support-1');
      const archMatch = rows.find((r: any) => r.externalJobId === 'arch-1');
      expect(supportMatch.totalScore).toBeLessThanOrEqual(64);
      expect(archMatch.totalScore).toBeLessThanOrEqual(64);
    });

    it('should cap Lead Product Designer roles at <= 28 for SWE profiles even if department matches Engineering', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const sweCandidate = makeCandidate({
        skills: ['React', 'TypeScript', 'Figma', 'AI'],
        experienceYears: 5,
        preferredRoles: ['Full-Stack Developer'],
        headline: 'SDE',
        workModel: 'remote',
      });

      const designerRole = makeJob({
        id: 'design-1',
        title: 'Lead Product Designer, Enterprise',
        department: 'Engineering & Product',
        workplaceType: 'Remote',
        experienceLevel: 'Senior',
        extractedSkills: ['React', 'Figma', 'AI'],
      });

      await service.computeMatchesForCandidate(sweCandidate, [designerRole]);

      const rows = mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data;
      expect(rows[0].totalScore).toBeLessThanOrEqual(28);
      expect(rows[0].roleFitScore).toBe(0);
    });
  });

  // ── computeAllMatches() ───────────────────────────────────────────

  describe('computeAllMatches()', () => {
    it('should process all active candidates', async () => {
      mockPrisma.candidateProfile.findMany.mockResolvedValue([
        makeCandidate({ id: 'cand-1' }),
        makeCandidate({ id: 'cand-2' }),
      ]);
      mockPrisma.externalJob.findMany.mockResolvedValue([makeJob()]);
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const result = await service.computeAllMatches();
      expect(result.candidatesProcessed).toBe(2);
      expect(result.matchesWritten).toBe(2);
    });

    it('should continue processing after individual candidate failure', async () => {
      const good = makeCandidate({ id: 'cand-1' });
      const bad = makeCandidate({ id: 'cand-2' });

      mockPrisma.candidateProfile.findMany.mockResolvedValue([bad, good]);
      mockPrisma.externalJob.findMany.mockResolvedValue([makeJob()]);

      // First deleteMany call throws, second succeeds
      mockPrisma.externalJobMatch.deleteMany
        .mockRejectedValueOnce(new Error('DB error'))
        .mockResolvedValueOnce({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const result = await service.computeAllMatches();
      expect(result.candidatesProcessed).toBe(2);
      // First candidate failed, second succeeded
      expect(result.matchesWritten).toBe(1);
    });

    it('should handle empty candidates list', async () => {
      mockPrisma.candidateProfile.findMany.mockResolvedValue([]);
      mockPrisma.externalJob.findMany.mockResolvedValue([makeJob()]);

      const result = await service.computeAllMatches();
      expect(result.candidatesProcessed).toBe(0);
      expect(result.matchesWritten).toBe(0);
    });
  });
});
