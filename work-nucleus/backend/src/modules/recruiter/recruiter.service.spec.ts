import { Test, TestingModule } from '@nestjs/testing';
import { RecruiterService } from './recruiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ConflictException, NotFoundException } from '@nestjs/common';


describe('RecruiterService', () => {
  let service: RecruiterService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      recruiterProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn((args) => prisma.recruiterProfile.findUnique(args)),
        create: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      referral: {
        count: jest.fn(),
        findMany: jest.fn(),
      },
      mandateParticipation: {
        findMany: jest.fn(),
      },
      rewardTracking: {
        findMany: jest.fn(),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecruiterService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<RecruiterService>(RecruiterService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('P4-01: computeTrustScore & Trust Profile', () => {
    const mockProfile = {
      id: 'rec-1',
      name: 'Priya Sharma',
      email: 'priya@example.com',
      phone: '+919876543210',
      headline: 'Executive Tech Recruiter',
      bio: 'Over 8 years placing top engineering talent',
      portfolioUrl: 'https://priya.recruits',
      avatarUrl: 'https://priya.recruits/pic.jpg',
      specializations: ['Fullstack', 'DevOps'],
      experienceYears: 8,
      linkedinUrl: 'https://linkedin.com/in/priya',
      isVerified: true,
      verifiedAt: new Date(),
      createdAt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000), // 1 year ago (~12 months)
      isActive: true,
    };

    it('should compute weighted trust score and tier for a verified recruiter', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(mockProfile);
      // Hired count = 25 (placement score: (25/50)*100 = 50)
      // Total refs = 30, consented = 27 (consent rate: 90%)
      prisma.referral.count
        .mockResolvedValueOnce(25) // hiredCount
        .mockResolvedValueOnce(30) // totalRefs
        .mockResolvedValueOnce(27); // consentedRefs

      const result = await service.computeTrustScore('rec-1');

      expect(result).toBeDefined();
      expect(result.tier).toBe('GOLD'); // weighted score should be >= 60
      expect(result.score).toBeGreaterThanOrEqual(60);
      expect(result.breakdown.placements.hiredCount).toBe(25);
      expect(result.breakdown.verified.isVerified).toBe(true);
      expect(result.breakdown.verified.score).toBe(100);
      expect(result.breakdown.consentRate.rate).toBe(90);
    });

    it('should return UNVERIFIED tier if recruiter is not verified', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue({
        ...mockProfile,
        isVerified: false,
      });
      prisma.referral.count
        .mockResolvedValueOnce(40)
        .mockResolvedValueOnce(50)
        .mockResolvedValueOnce(45);

      const result = await service.computeTrustScore('rec-1');
      expect(result.tier).toBe('UNVERIFIED');
      expect(result.breakdown.verified.isVerified).toBe(false);
      expect(result.breakdown.verified.score).toBe(0);
    });

    it('should throw NotFoundException if profile does not exist', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(null);
      await expect(service.computeTrustScore('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should reject verification request if recruiter is already verified', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(mockProfile);
      await expect(
        service.submitVerificationRequest('rec-1', {
          statement: 'I have 10 years of experience with senior leadership placements',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should accept verification request, resolve auth0Sub, persist metadata, and return submittedVerification', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue({
        ...mockProfile,
        bio: null,
        headline: null,
        isVerified: false,
      });
      prisma.recruiterProfile.update.mockResolvedValue({
        ...mockProfile,
        bio: '10 years of experience with senior leadership placements',
        headline: 'Talent Scout at Acme Talent',
        isVerified: false,
      });

      const res = await service.submitVerificationRequest('auth0|rec-1', {
        statement: '10 years of experience with senior leadership placements',
        linkedinUrl: 'https://linkedin.com/in/priya',
        companyName: 'Acme Talent',
        certifications: ['AIRS Certified'],
      });

      expect(res.submittedVerification).toEqual(
        expect.objectContaining({
          statement: '10 years of experience with senior leadership placements',
          companyName: 'Acme Talent',
          certifications: ['AIRS Certified'],
        }),
      );
      expect(prisma.recruiterProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rec-1' },
          data: expect.objectContaining({
            bio: '10 years of experience with senior leadership placements',
            headline: 'Talent Scout at Acme Talent',
          }),
        }),
      );
    });

    it('should approve verification and set isVerified true on admin review', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue({
        ...mockProfile,
        isVerified: false,
      });
      prisma.recruiterProfile.update.mockResolvedValue({
        ...mockProfile,
        isVerified: true,
      });

      const res = await service.reviewVerification('rec-1', 'APPROVED', 'Verified credentials');
      expect(prisma.recruiterProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rec-1' },
          data: expect.objectContaining({ isVerified: true }),
        }),
      );
    });

    it('should reject verification request without mutating isVerified', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue({
        ...mockProfile,
        isVerified: false,
      });

      const res = await service.reviewVerification('rec-1', 'REJECTED', 'Insufficient placement proofs');
      expect((res as any).reviewDecision).toBe('REJECTED');
      expect(prisma.recruiterProfile.update).not.toHaveBeenCalled();
    });
  });

  describe('getLeaderboard', () => {
    it('excludes demo and inactive recruiter accounts and sorts by earnings then hires', async () => {
      prisma.recruiterProfile.findMany.mockResolvedValue([
        {
          id: 'rec-b',
          name: 'Beta Recruiter',
          avatarUrl: null,
          isVerified: false,
          _count: { referrals: 2 },
          rewards: [{ rewardAmount: 10000 }],
        },
        {
          id: 'rec-a',
          name: 'Alpha Recruiter',
          avatarUrl: null,
          isVerified: true,
          _count: { referrals: 3 },
          rewards: [{ rewardAmount: 25000 }],
        },
      ]);

      const leaderboard = await service.getLeaderboard(10);

      expect(prisma.recruiterProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isDemoAccount: false, isActive: true },
        }),
      );
      expect(leaderboard.map((r: any) => r.id)).toEqual(['rec-a', 'rec-b']);
    });

    it('ranks by rupees and shows other currencies next to them, never added up', async () => {
      const scout = (id: string, hires: number, ...rewards: [number, string][]) => ({
        id,
        name: id,
        _count: { referrals: hires },
        rewards: rewards.map(([rewardAmount, currency]) => ({ rewardAmount, currency })),
      });
      prisma.recruiterProfile.findMany.mockResolvedValue([
        scout('dollars', 5, [9000, 'USD']),
        scout('both', 1, [8000, 'INR'], [100, 'USD']),
        scout('none', 0),
      ]);
      const leaderboard = await service.getLeaderboard(10);

      expect(leaderboard.map(({ id, totalEarnings }: any) => [id, totalEarnings])).toEqual([
        ['both', 8000],
        ['dollars', 0],
        ['none', 0],
      ]);
      expect(leaderboard.map(({ earnings }: any) => earnings)).toEqual([
        [
          { currency: 'INR', amount: 8000 },
          { currency: 'USD', amount: 100 },
        ],
        [{ currency: 'USD', amount: 9000 }],
        [],
      ]);
    });
  });

  describe('createProfile', () => {
    it('creates a new recruiter profile when no existing profile conflicts', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(null);
      prisma.recruiterProfile.findFirst.mockResolvedValue(null);
      prisma.recruiterProfile.create.mockResolvedValue({
        id: 'rec-new',
        auth0Sub: 'auth0|rec-new',
        email: 'dhruvin@example.com',
        name: 'Dhruvin Mehta',
      });

      const created = await service.createProfile(
        'auth0|rec-new',
        'Dhruvin@example.com ',
        {
          name: 'Dhruvin Mehta',
          headline: 'Software engineer',
          phone: '7739989169',
          experienceYears: 2,
          specializations: ['Software Engineering'],
        },
        true,
      );

      expect(created.id).toBe('rec-new');
      expect(prisma.recruiterProfile.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          auth0Sub: 'auth0|rec-new',
          email: 'dhruvin@example.com',
          name: 'Dhruvin Mehta',
          experienceYears: 2,
        }),
      });
    });

    it('relinks existing recruiter profile by email only when email is verified', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(null);
      prisma.recruiterProfile.findFirst.mockResolvedValue({
        id: 'rec-seeded',
        auth0Sub: 'seeded|123',
        email: 'dhruvin@example.com',
        name: 'Dhruvin',
        specializations: [],
      });
      prisma.recruiterProfile.update.mockResolvedValue({
        id: 'rec-seeded',
        auth0Sub: 'auth0|verified',
        email: 'dhruvin@example.com',
      });

      await service.createProfile(
        'auth0|verified',
        'dhruvin@example.com',
        { name: 'Dhruvin Mehta' },
        true,
      );

      expect(prisma.recruiterProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rec-seeded' },
          data: expect.objectContaining({ auth0Sub: 'auth0|verified' }),
        }),
      );
    });

    it('rejects relinking existing email with ConflictException when email is unverified', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(null);
      prisma.recruiterProfile.findFirst.mockResolvedValue({
        id: 'rec-victim',
        auth0Sub: 'auth0|victim',
        email: 'victim@example.com',
      });

      await expect(
        service.createProfile(
          'auth0|attacker',
          'victim@example.com',
          { name: 'Attacker' },
          false,
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.recruiterProfile.update).not.toHaveBeenCalled();
      expect(prisma.recruiterProfile.create).not.toHaveBeenCalled();
    });

    it('sanitizes and persists aiResumeEval when creating a recruiter profile', async () => {
      prisma.recruiterProfile.findUnique.mockResolvedValue(null);
      prisma.recruiterProfile.findFirst.mockResolvedValue(null);
      prisma.recruiterProfile.create.mockResolvedValue({
        id: 'rec-eval',
        auth0Sub: 'auth0|rec-eval',
        email: 'scout@example.com',
        name: 'Meera Iyer',
      });

      await service.createProfile(
        'auth0|rec-eval',
        'scout@example.com',
        {
          name: 'Meera Iyer',
          aiResumeEval: {
            readinessScore: 140,
            domainFocus: 'Technical Recruiting',
            suggestedNiches: ['Software Engineering', 'Cloud & DevOps'],
            strengths: ['6 years sourcing backend engineers'],
            summary: 'Strong technical hiring track record.',
            isAiGenerated: true,
          },
        },
        true,
      );

      expect(prisma.recruiterProfile.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: 'Meera Iyer',
          aiResumeEval: expect.objectContaining({
            readinessScore: 100,
            domainFocus: 'Technical Recruiting',
            suggestedNiches: ['Software Engineering', 'Cloud & DevOps'],
          }),
        }),
      });
    });
  });

  describe('uploadMyResume', () => {
    it('uploads recruiter resume to S3 and saves resumeUrl on RecruiterProfile', async () => {
      const mockFileUpload = {
        uploadResume: jest.fn().mockResolvedValue('resumes/recruiter-rec-1/cv.pdf'),
      };
      const serviceWithUpload = new RecruiterService(
        prisma,
        undefined,
        mockFileUpload as any,
      );
      prisma.recruiterProfile.findFirst.mockResolvedValue({
        id: 'rec-1',
        auth0Sub: 'auth0|rec-1',
        name: 'Meera Iyer',
      });
      prisma.recruiterProfile.update.mockResolvedValue({
        id: 'rec-1',
        resumeUrl: 'resumes/recruiter-rec-1/cv.pdf',
      });
      prisma.candidateProfile.updateMany = jest.fn().mockResolvedValue({ count: 0 });

      const result = await serviceWithUpload.uploadMyResume('auth0|rec-1', {
        originalname: 'meera.pdf',
        mimetype: 'application/pdf',
        size: 1200,
        buffer: Buffer.from('%PDF-1.4'),
      } as any);

      expect(result.resumeUrl).toBe('resumes/recruiter-rec-1/cv.pdf');
      expect(mockFileUpload.uploadResume).toHaveBeenCalledWith(
        expect.anything(),
        'recruiter-rec-1',
      );
      expect(prisma.recruiterProfile.update).toHaveBeenCalledWith({
        where: { id: 'rec-1' },
        data: { resumeUrl: 'resumes/recruiter-rec-1/cv.pdf' },
      });
    });

    it('preserves original document extension on getMyResumeUrl download filename', async () => {
      const mockFileUpload = {
        getPresignedUrl: jest.fn().mockResolvedValue('https://s3.signed/cv.docx'),
      };
      const serviceWithUpload = new RecruiterService(
        prisma,
        undefined,
        mockFileUpload as any,
      );
      prisma.recruiterProfile.findFirst.mockResolvedValue({
        id: 'rec-2',
        auth0Sub: 'auth0|rec-2',
        name: 'Kiran Verma',
        resumeUrl: 'resumes/recruiter-rec-2/kiran-cv.docx',
      });

      const res = await serviceWithUpload.getMyResumeUrl('auth0|rec-2');
      expect(res.url).toBe('https://s3.signed/cv.docx');
      expect(mockFileUpload.getPresignedUrl).toHaveBeenCalledWith(
        'resumes/recruiter-rec-2/kiran-cv.docx',
        'Kiran_Verma_Resume.docx',
      );
    });
  });

  describe('trust profile & server-bound aiResumeEval privacy', () => {
    it('strips raw resumeUrl and restricts aiResumeEval to owner trust-profile calls', async () => {
      prisma.recruiterProfile.findFirst.mockResolvedValue({
        id: 'rec-pub-1',
        auth0Sub: 'auth0|rec-pub-1',
        name: 'Asha Menon',
        isVerified: true,
        createdAt: new Date(),
      });
      prisma.recruiterProfile.findUnique.mockResolvedValue({
        id: 'rec-pub-1',
        name: 'Asha Menon',
        headline: 'Tech Scout',
        avatarUrl: null,
        specializations: ['Software Engineering'],
        experienceYears: 5,
        linkedinUrl: null,
        resumeUrl: 'resumes/recruiter-rec-pub-1/secret-filename.pdf',
        aiResumeEval: { readinessScore: 88, domainFocus: 'Engineering' },
        isVerified: true,
        verifiedAt: new Date(),
        createdAt: new Date(),
        _count: { referrals: 0, participations: 0, rewards: 0 },
      });
      prisma.referral.count.mockResolvedValue(0);

      const publicView = await service.getTrustProfile('rec-pub-1');
      expect((publicView as any).resumeUrl).toBeUndefined();
      expect(publicView.hasResume).toBe(true);
      expect((publicView as any).aiResumeEval).toBeUndefined();

      const ownerView = await service.getTrustProfile('rec-pub-1', {
        includeResumeEval: true,
      });
      expect((ownerView as any).resumeUrl).toBeUndefined();
      expect(ownerView.hasResume).toBe(true);
      expect(ownerView.aiResumeEval).toEqual({
        readinessScore: 88,
        domainFocus: 'Engineering',
      });
    });

    it('binds analyzed scoutEvaluation server-side by auth0Sub and consumes once', async () => {
      const mockScreening = {
        analyzeRecruiterResume: jest.fn().mockResolvedValue({
          parsedProfile: { name: 'Riya Patel' },
          scoutEvaluation: {
            readinessScore: 84,
            domainFocus: 'Backend Engineering',
            suggestedNiches: ['Software Engineering'],
            strengths: ['Led platform hiring'],
            summary: 'Strong hiring track record.',
            evaluatedAt: '2026-12-11T00:00:00.000Z',
            isAiGenerated: true,
          },
        }),
      };
      const svc = new RecruiterService(prisma, mockScreening as any);
      await svc.analyzeResume('Riya Patel Senior Technical Recruiter', 'auth0|riya');

      const consumed = svc.consumePendingResumeEval('auth0|riya') as any;
      expect(consumed.readinessScore).toBe(84);
      expect(svc.consumePendingResumeEval('auth0|riya')).toBeUndefined();
    });
  });

  describe('getDashboard', () => {
    const noon = (date: string) => new Date(`${date}T12:00:00Z`);

    /** The dashboard of a scout with this history. */
    const dashboard = ({
      participations = [],
      hires = [],
      applications = [],
      referredOn = [],
      rewards = [],
    }: Record<string, any[]>) => {
      const joined = ({ where }: any) =>
        participations.filter(
          ({ status, mandate }) =>
            status === where.status &&
            (!where.mandate || mandate.status === where.mandate.status),
        );
      prisma.recruiterProfile.findUnique.mockResolvedValue({ id: 'scout-1' });
      prisma.mandateParticipation = {
        count: jest.fn(async (query) => joined(query).length),
        findMany: jest.fn(async (query) => joined(query)),
      };
      prisma.referral = {
        groupBy: jest
          .fn()
          .mockResolvedValue([
            { status: 'HIRED', _count: { status: hires.length } },
          ]),
        findMany: jest.fn(async ({ where }) => {
          if (where.status) return hires;
          return referredOn
            .filter((date) => date >= (where.createdAt?.gte ?? 0))
            .map((createdAt) => ({ createdAt }));
        }),
      };
      prisma.rewardTracking = { groupBy: jest.fn().mockResolvedValue(rewards) };
      prisma.candidateApplication = {
        findMany: jest.fn(async ({ where }) =>
          applications.filter(({ referralId }) =>
            where.referralId.in.includes(referralId),
          ),
        ),
      };
      return service.getDashboard('auth0|scout-1');
    };

    afterEach(() => {
      jest.useRealTimers();
    });

    it('counts and lists only joined mandates that are still active', async () => {
      const participation = (status: string, mandateStatus: string) => ({
        status,
        mandate: { id: `${status}-${mandateStatus}`, status: mandateStatus },
      });
      const { stats, topMandates } = await dashboard({
        participations: [
          participation('ACTIVE', 'ACTIVE'),
          participation('ACTIVE', 'PAUSED'),
          participation('ACTIVE', 'FILLED'),
          participation('ACTIVE', 'CLOSED'),
          participation('LEFT', 'ACTIVE'),
        ],
      });

      expect(stats.activeMandates).toBe(1);
      expect(topMandates.map(({ id }) => id)).toEqual(['ACTIVE-ACTIVE']);
    });

    it('dates hires like the Company dashboard does, ignoring later edits', async () => {
      const { timeToHire } = await dashboard({
        hires: [
          // 20 days, the same hire as in the Company dashboard's tests
          {
            id: 'ref-1',
            createdAt: noon('2026-09-01'),
            reward: {
              eligibleAt: noon('2026-09-21'),
              hiredAt: noon('2026-11-10'),
            },
            updatedAt: noon('2026-12-20'),
          },
          // 10 days, dated by the application
          {
            id: 'ref-2',
            createdAt: noon('2026-12-01'),
            reward: null,
            updatedAt: noon('2026-12-23'),
          },
          // No recorded date, so it isn't in the average
          {
            id: 'ref-3',
            createdAt: noon('2026-06-01'),
            reward: null,
            updatedAt: noon('2026-12-23'),
          },
        ],
        applications: [
          { referralId: 'ref-1', completedAt: noon('2026-11-10') },
          { referralId: 'ref-2', completedAt: noon('2026-12-11') },
        ],
      });

      expect(timeToHire).toEqual({ avgDays: 15, hiredCount: 3 });
    });

    it('keeps currencies apart in what a scout earned', async () => {
      const reward = (status: string, currency: string, amount: number, count: number) => ({
        status,
        currency,
        _sum: { rewardAmount: amount },
        _count: { id: count },
      });
      const { stats, rewardBreakdown, rewardsByCurrency } = await dashboard({
        rewards: [
          reward('PAID', 'INR', 60000, 2),
          reward('ELIGIBLE', 'INR', 10000, 1),
          reward('PAID', 'USD', 900, 1),
        ],
      });

      expect(prisma.rewardTracking.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ by: ['status', 'currency'], where: { recruiterId: 'scout-1' } }),
      );
      expect(stats).toMatchObject({ totalEarnings: 60000, pendingEarnings: 10000 });
      expect(rewardBreakdown).toMatchObject({ totalEarned: 60000, avgPerHire: 30000 });
      expect(rewardsByCurrency).toEqual([
        expect.objectContaining({ currency: 'INR', earned: 60000, eligible: 10000 }),
        expect.objectContaining({ currency: 'USD', earned: 900, avgPerHire: 900 }),
      ]);
    });

    it('shows no average before the first hire', async () => {
      const { timeToHire } = await dashboard({});

      expect(timeToHire).toEqual({ avgDays: 0, hiredCount: 0 });
    });

    it.each(['2026-12-29', '2026-12-30', '2026-12-31'])(
      'charts each of the last six months on %s',
      async (today) => {
        jest.useFakeTimers({ now: noon(today) });
        const { monthlyReferrals } = await dashboard({
          referredOn: [noon('2026-06-30'), noon('2026-11-15')],
        });

        expect(monthlyReferrals).toEqual([
          { name: 'Jul 2026', count: 0 },
          { name: 'Aug 2026', count: 0 },
          { name: 'Sep 2026', count: 0 },
          { name: 'Oct 2026', count: 0 },
          { name: 'Nov 2026', count: 1 },
          { name: 'Dec 2026', count: 0 },
        ]);
      },
    );

    it('charts the whole first month, even when it is a short one', async () => {
      jest.useFakeTimers({ now: noon('2026-07-31') });
      const { monthlyReferrals } = await dashboard({
        referredOn: [new Date(2026, 1, 1)], // the first minute of February
      });

      expect(monthlyReferrals[0]).toEqual({ name: 'Feb 2026', count: 1 });
    });
  });
});

