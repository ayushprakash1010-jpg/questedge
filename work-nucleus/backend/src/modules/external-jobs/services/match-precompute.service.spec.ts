import { MATCH_ALGORITHM_VERSION_AT, MatchPrecomputeService } from './match-precompute.service';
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

    it('Phase 2: drops 0-skill cross-domain mismatches to <= 3% and never invents SWE skills for non-tech profiles', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 1 });

      const frontendCand = makeCandidate({
        headline: 'Senior Frontend Engineer',
        skills: ['React', 'TypeScript'],
        preferredRoles: ['Frontend Engineer'],
        workModel: 'Remote',
      });
      const marketingIntern = makeJob({
        id: 'dm-intern',
        title: 'Digital Marketing - Intern',
        department: 'Marketing',
        experienceLevel: 'Intern',
        requiredExperience: '0-1 yrs',
        workplaceType: 'Remote',
        extractedSkills: ['Performance Marketing', 'SEO'],
      });

      await service.computeMatchesForCandidate(frontendCand, [marketingIntern]);
      let rows = mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data;
      expect(rows[0].skillsScore).toBe(0);
      expect(rows[0].roleFitScore).toBe(0);
      expect(rows[0].preferencesScore).toBe(0);
      expect(rows[0].experienceScore).toBeLessThanOrEqual(3);
      expect(rows[0].totalScore).toBeLessThanOrEqual(3);

      // Symmetric non-tech candidate with empty skills array must NOT receive seeded JS/React skills
      const nonTechCand = makeCandidate({
        id: 'cand-nontech',
        headline: 'Digital Marketing Manager',
        currentDesignation: 'Growth Marketing Lead',
        preferredRoles: ['Digital Marketing'],
        skills: [],
        experienceYears: 4,
        workModel: 'Remote',
      });
      const backendJob = makeJob({
        id: 'be-1',
        title: 'Senior Backend Engineer',
        department: 'Engineering',
        experienceLevel: 'Senior',
        workplaceType: 'Remote',
        extractedSkills: ['React', 'Node.js', 'Python'],
      });

      await service.computeMatchesForCandidate(nonTechCand, [backendJob]);
      rows = mockPrisma.externalJobMatch.createMany.mock.calls[1][0].data;
      expect(rows[0].skillsScore).toBe(0);
      expect(rows[0].roleFitScore).toBe(0);
      expect(rows[0].preferencesScore).toBe(0);
      expect(rows[0].totalScore).toBeLessThanOrEqual(3);
    });

    it('Phase 2: supports certification tech skills, compound skills, city aliases, ON_SITE/LPA/currency parity, and career switchers', async () => {
      mockPrisma.externalJobMatch.deleteMany.mockResolvedValue({ count: 0 });
      mockPrisma.externalJobMatch.createMany.mockResolvedValue({ count: 2 });

      const cand = makeCandidate({
        headline: 'Senior Frontend Engineer',
        experienceYears: 5,
        skills: ['React/Redux', 'Golang'],
        certifications: ['AWS Certified Developer'],
        currentLocation: 'Bengaluru, India',
        preferredLocations: ['Gurugram'],
        preferredRoles: ['Digital Marketing'],
        workModel: 'ON_SITE',
        expectedCtc: 34, // Entered in INR LPA
        noticePeriodDays: 30,
      });

      const engJob = makeJob({
        id: 'eng-compound',
        title: 'Backend Developer Intern',
        department: 'Engineering',
        employmentType: 'Internship',
        experienceLevel: null,
        requiredExperience: '0.5-1 years',
        location: 'Bangalore',
        city: 'Bangalore',
        workplaceType: 'OnSite',
        salaryMax: 300000, // 3 LPA INR
        salaryCurrency: 'INR',
        extractedSkills: ['Redux', 'Go', 'AWS'],
      });

      const usRemoteMarketingJob = makeJob({
        id: 'dm-us',
        title: 'Digital Marketing - Intern',
        department: 'Marketing',
        experienceLevel: 'Intern',
        requiredExperience: '0-1 yrs',
        workplaceType: 'Remote',
        salaryMax: 80000,
        salaryCurrency: 'USD',
        extractedSkills: ['SEO'],
      });

      await service.computeMatchesForCandidate(cand, [
        engJob,
        usRemoteMarketingJob,
      ]);
      const rows = mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data;
      const engRow = rows.find((r: any) => r.externalJobId === 'eng-compound');
      const dmRow = rows.find((r: any) => r.externalJobId === 'dm-us');

      expect(engRow.skillsScore).toBe(40);
      expect(engRow.matchedSkills).toEqual(
        expect.arrayContaining(['Redux', 'Go', 'AWS']),
      );
      expect(engRow.experienceScore).toBe(10); // 5 yrs > 0.5-1 yrs intern overqualified
      expect(engRow.roleFitScore).toBeLessThanOrEqual(12); // Senior -> Intern cap
      expect(engRow.preferencesScore).toBe(12); // OnSite(5) + Bangalore/Bengaluru(5) + 34LPA>3LPA(0) + 30d(2)

      // Career switcher via preferredRoles is NOT zeroed as UNRELATED
      expect(dmRow.roleFitScore).toBeGreaterThan(0);
      expect(dmRow.preferencesScore).toBeGreaterThan(0);
    });
  });

  // ── Jobs within reach ─────────────────────────────────────────────

  describe('jobs the candidate can take', () => {
    const inIndia = makeJob({ id: 'india', country: 'IN' });
    const openRemote = makeJob({
      id: 'open-remote', country: 'WW', city: null, location: 'Remote', workplaceType: 'Remote',
    });
    // Elastic's Mexico City role from the live site.
    const mexico = makeJob({
      id: 'mexico', country: 'MX', city: null, location: 'Mexico City, Mexico', workplaceType: 'Hybrid',
    });
    const usOnlyRemote = makeJob({
      id: 'us-remote', country: 'US', city: null, location: 'Remote - US', workplaceType: 'Remote',
    });
    const dubai = makeJob({ id: 'dubai', country: 'AE', city: null, location: 'Dubai' });

    async function matchedIds(candidate: any, jobs: any[]) {
      await service.computeMatchesForCandidate(candidate, jobs);
      const [call] = mockPrisma.externalJobMatch.createMany.mock.calls;
      return call ? call[0].data.map((row: any) => row.externalJobId).sort() : [];
    }

    it('skips on-site jobs abroad and remote jobs limited to another country', async () => {
      const jobs = [mexico, usOnlyRemote, dubai, openRemote, inIndia];
      expect(await matchedIds(makeCandidate(), jobs)).toEqual(['india', 'open-remote']);
    });

    it('keeps jobs abroad in a place the candidate asked for', async () => {
      const candidate = makeCandidate({ preferredLocations: ['Bengaluru', 'Dubai, UAE'] });
      expect(await matchedIds(candidate, [mexico, dubai, inIndia])).toEqual(['dubai', 'india']);
    });

    it('stores nothing when no job is within reach', async () => {
      expect(await matchedIds(makeCandidate(), [mexico, usOnlyRemote])).toEqual([]);
      expect(mockPrisma.externalJobMatch.deleteMany).toHaveBeenCalled();
    });

    it('asks the database for the country of each job', async () => {
      mockPrisma.externalJob.findMany.mockResolvedValue([inIndia]);
      await service.computeMatchesForCandidate(makeCandidate());
      mockPrisma.candidateProfile.findMany.mockResolvedValue([makeCandidate()]);
      await service.computeAllMatches();
      for (const [args] of mockPrisma.externalJob.findMany.mock.calls) {
        expect(args.select.country).toBe(true);
      }
      expect(mockPrisma.externalJob.findMany).toHaveBeenCalledTimes(2);
    });

    it('counts every city a job lists, not only the first', async () => {
      const candidate = makeCandidate({ currentLocation: 'Pune', preferredLocations: [] });
      const scoreFor = async (location: string) => {
        mockPrisma.externalJobMatch.createMany.mockClear();
        const job = makeJob({ country: 'IN', city: 'Bengaluru', location });
        await service.computeMatchesForCandidate(candidate, [job]);
        return mockPrisma.externalJobMatch.createMany.mock.calls[0][0].data[0].preferencesScore;
      };
      const onlyElsewhere = await scoreFor('Bengaluru, Karnataka');
      expect(await scoreFor('Bengaluru / Pune')).toBe(onlyElsewhere + 4);
    });
  });

  it('never puts the algorithm date in the future, which would recompute on every request', () => {
    expect(MATCH_ALGORITHM_VERSION_AT.getTime()).toBeLessThanOrEqual(Date.now());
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

  // ── Profiles with little in them ──────────────────────────────────

  describe('computeMatchesForCandidate() without skills', () => {
    const blank = {
      skills: [],
      headline: null,
      currentDesignation: null,
      preferredRoles: [],
      resumeSummary: null,
    };
    const matchesFor = async (overrides: object, jobs = [makeJob()]) => {
      mockPrisma.externalJobMatch.createMany.mockClear();
      const count = await service.computeMatchesForCandidate(makeCandidate({ ...blank, ...overrides }), jobs);
      return { count, rows: mockPrisma.externalJobMatch.createMany.mock.calls[0]?.[0].data ?? [] };
    };

    it('stores nothing for an empty profile, and removes matches from before', async () => {
      expect(await matchesFor({})).toEqual({ count: 0, rows: [] });
      expect(mockPrisma.externalJobMatch.deleteMany).toHaveBeenCalledWith({
        where: { candidateProfileId: 'cand-1' },
      });
    });

    it('does not even load the jobs for an empty profile', async () => {
      expect(await service.computeMatchesForCandidate(makeCandidate(blank))).toBe(0);
      expect(mockPrisma.externalJob.findMany).not.toHaveBeenCalled();
    });

    it('does not take skills from the name of the person or of the employer', async () => {
      const rubyJob = makeJob({ extractedSkills: ['Ruby', 'React'] });
      expect(await matchesFor({ name: 'Ruby Kumar', currentCompany: 'React Labs' }, [rubyJob])).toEqual({
        count: 0,
        rows: [],
      });
    });

    it('scores a profile with only a role by that role, without made-up skills', async () => {
      const { rows } = await matchesFor({ headline: 'Full Stack Developer' });
      expect(rows[0]).toMatchObject({ skillsScore: 0, matchedSkills: [] });
      expect(rows[0].roleFitScore).toBeGreaterThan(0);
    });

    it('reads the skills that the resume summary really names', async () => {
      const { rows } = await matchesFor({
        resumeSummary: 'I react quickly under pressure. Built services with Node.js and PostgreSQL.',
      });
      expect(rows[0].matchedSkills).toEqual(['Node.js', 'PostgreSQL']);
    });
  });

  it('MATCH_ALGORITHM_VERSION_AT is never in the future', () => {
    expect(MATCH_ALGORITHM_VERSION_AT.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
