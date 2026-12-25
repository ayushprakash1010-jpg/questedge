import { Test, TestingModule } from '@nestjs/testing';
import { MandatesService, PUBLIC_MANDATE_SELECT } from './mandates.service';
import {
  classifyPipelineOutcome,
  filterAndSortPipelineApps,
  renderMandatePipelinePdfBuffer,
} from './pipeline-report.util';
import { PUBLIC_ORG_SELECT } from '../../common/organization-profile';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsappService } from '../notifications/whatsapp.service';
import { HireDetectionService } from '../hire-detection/hire-detection.service';

describe('MandatesService', () => {
  let service: MandatesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MandatesService,
        {
          provide: PrismaService,
          useValue: {
            mandate: {
              findUnique: jest.fn(),
              findMany: jest.fn(),
              create: jest.fn(),
              update: jest.fn(),
            },
          },
        },
        {
          provide: EmailService,
          useValue: {
            sendConsentRequest: jest.fn(),
            sendReferralStatusUpdate: jest.fn(),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            create: jest.fn(),
          },
        },
        {
          provide: WhatsappService,
          useValue: {
            sendNotification: jest.fn(),
          },
        },
        {
          provide: HireDetectionService,
          useValue: {
            onMandateStatusChange: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    service = module.get<MandatesService>(MandatesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should parse date-only application deadline to IST end of day', () => {
    const parsed = (service as any).parseApplicationDeadline('2026-10-30');
    expect(parsed).toBeDefined();
    expect(parsed.toISOString()).toBe('2026-10-30T18:29:59.999Z');
  });

  it('should parse UTC midnight date string to IST end of day', () => {
    const parsed = (service as any).parseApplicationDeadline('2026-10-30T00:00:00.000Z');
    expect(parsed).toBeDefined();
    expect(parsed.toISOString()).toBe('2026-10-30T18:29:59.999Z');
  });

  it('should reconcile participations count in findByOrg using distinct referral recruiters', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.count = jest.fn().mockResolvedValue(1);
    prisma.mandate.findMany = jest.fn().mockResolvedValue([
      {
        id: 'mandate-1',
        title: 'Senior Full Stack Developer',
        organization: { id: 'org-1', name: 'roboto' },
        _count: { referrals: 1, applications: 1, participations: 0 },
      },
    ]);
    prisma.mandateParticipation = {
      groupBy: jest.fn().mockResolvedValue([]),
    };
    prisma.referral = {
      findMany: jest.fn().mockResolvedValue([
        { mandateId: 'mandate-1', recruiterId: 'rec-1' },
      ]),
    };

    const result = await service.findByOrg('org-1', {} as any);
    expect(result.data).toHaveLength(1);
    expect((result.data[0] as any)._count.participations).toBe(1);
  });

  it('should provision 5 default PipelineStages for a mandate when none exist yet', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'mandate-1',
      orgId: 'org-1',
      title: 'Senior Full Stack Developer',
      department: 'Engineering',
      numberOfOpenings: 1,
      currency: 'INR',
      organization: { id: 'org-1', name: 'roboto' },
    });
    const createdStages = [
      { id: 's1', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, hiringPlanId: 'hp-1' },
      { id: 's2', name: 'Screening', stageType: 'SCREENING', stageOrder: 2, hiringPlanId: 'hp-1' },
      { id: 's3', name: 'Shortlisted', stageType: 'TECHNICAL', stageOrder: 3, hiringPlanId: 'hp-1' },
      { id: 's4', name: 'Interview', stageType: 'HR', stageOrder: 4, hiringPlanId: 'hp-1' },
      { id: 's5', name: 'Offer / Hired', stageType: 'OFFER', stageOrder: 5, hiringPlanId: 'hp-1' },
    ];
    prisma.pipelineStage = {
      findMany: jest.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(createdStages),
      createMany: jest.fn().mockResolvedValue({ count: 5 }),
    };
    prisma.hiringPlan = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'hp-1' }),
    };
    prisma.user = {
      findFirst: jest.fn().mockResolvedValue({ id: 'user-1' }),
    };

    const { backingPlanId, stages } = await service.ensureMandatePipelineSetup(
      'org-1',
      'mandate-1',
    );

    expect(backingPlanId).toBe('hp-1');
    expect(prisma.pipelineStage.createMany).toHaveBeenCalledTimes(1);
    expect(stages).toHaveLength(5);
    expect(stages.map((s: any) => s.name)).toEqual([
      'Sourced',
      'Screening',
      'Shortlisted',
      'Interview',
      'Offer / Hired',
    ]);
  });

  it('should deduplicate concurrent pipeline stages and reassign applications/history to canonical stage', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'mandate-dup',
      orgId: 'org-1',
      title: 'Senior Full Stack Developer',
      organization: { id: 'org-1', name: 'roboto' },
    });

    const dupStages = [
      { id: 's1-keep', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, hiringPlanId: 'hp-1' },
      { id: 's1-dup', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, hiringPlanId: 'hp-1' },
      { id: 's2-keep', name: 'Screening', stageType: 'SCREENING', stageOrder: 2, hiringPlanId: 'hp-1' },
    ];
    const cleanedStages = [
      { id: 's1-keep', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, hiringPlanId: 'hp-1' },
      { id: 's2-keep', name: 'Screening', stageType: 'SCREENING', stageOrder: 2, hiringPlanId: 'hp-1' },
    ];

    prisma.pipelineStage = {
      findMany: jest.fn()
        .mockResolvedValueOnce(dupStages)
        .mockResolvedValueOnce(cleanedStages),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    prisma.candidateApplication = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    prisma.candidateStageHistory = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    prisma.interviewFeedback = { updateMany: jest.fn().mockResolvedValue({ count: 0 }) };
    prisma.hiringAssessment = { updateMany: jest.fn().mockResolvedValue({ count: 0 }) };
    prisma.videoInterview = { updateMany: jest.fn().mockResolvedValue({ count: 0 }) };

    const { stages } = await service.ensureMandatePipelineSetup('org-1', 'mandate-dup');

    expect(prisma.candidateApplication.updateMany).toHaveBeenCalledWith({
      where: { currentStageId: { in: ['s1-dup'] } },
      data: { currentStageId: 's1-keep' },
    });
    expect(prisma.pipelineStage.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1-dup'] } },
    });
    expect(stages).toHaveLength(2);
  });

  it('should coalesce concurrent ensureMandatePipelineSetup calls for the same mandate', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return {
        id: 'mandate-race',
        orgId: 'org-1',
        title: 'Race Test',
        organization: { id: 'org-1', name: 'roboto' },
      };
    });
    const stagesOut = [
      { id: 'r1', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, hiringPlanId: 'hp-r' },
    ];
    prisma.pipelineStage = {
      findMany: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(stagesOut),
      createMany: jest.fn().mockResolvedValue({ count: 5 }),
    };
    prisma.hiringPlan = {
      findFirst: jest.fn().mockResolvedValue({ id: 'hp-r' }),
    };

    const [a, b] = await Promise.all([
      service.ensureMandatePipelineSetup('org-1', 'mandate-race'),
      service.ensureMandatePipelineSetup('org-1', 'mandate-race'),
    ]);

    expect(prisma.pipelineStage.createMany).toHaveBeenCalledTimes(1);
    expect(a.stages).toEqual(b.stages);
  });

  it('blocks joinMandate when acceptsReferrals is false or deadline passed or INVITE_ONLY', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findUnique.mockResolvedValueOnce({
      id: 'm-no-ref',
      status: 'ACTIVE',
      acceptsReferrals: false,
      participationType: 'OPEN',
    });
    await expect(service.joinMandate('rec-1', 'm-no-ref')).rejects.toThrow(
      /not currently accepting recruiter referrals/i,
    );

    prisma.mandate.findUnique.mockResolvedValueOnce({
      id: 'm-expired',
      status: 'ACTIVE',
      acceptsReferrals: true,
      applicationDeadline: new Date(Date.now() - 60_000),
      participationType: 'OPEN',
    });
    await expect(service.joinMandate('rec-1', 'm-expired')).rejects.toThrow(
      /deadline for this mandate has passed/i,
    );

    prisma.mandate.findUnique.mockResolvedValueOnce({
      id: 'm-invite',
      status: 'ACTIVE',
      acceptsReferrals: true,
      applicationDeadline: null,
      participationType: 'INVITE_ONLY',
    });
    await expect(service.joinMandate('rec-1', 'm-invite')).rejects.toThrow(
      /invite-only/i,
    );
  });

  it('preserves recruiterNote, creates RewardTracking if missing, and marks mandate FILLED on HIRED', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'm-1',
      orgId: 'org-1',
    });
    prisma.referral = {
      findFirst: jest.fn().mockResolvedValue({
        id: 'ref-1',
        mandateId: 'm-1',
        recruiterId: 'rec-1',
        status: 'SELECTED',
        recruiterNote: 'Original recruiter pitch note',
        mandate: {
          id: 'm-1',
          orgId: 'org-1',
          title: 'Senior Engineer',
          rewardType: 'FIXED',
          rewardAmount: 50000,
          currency: 'INR',
          numberOfOpenings: 1,
          status: 'ACTIVE',
        },
        candidateProfile: { applications: [] },
      }),
      update: jest.fn().mockResolvedValue({
        id: 'ref-1',
        status: 'HIRED',
        recruiter: { email: 'rec@example.com', name: 'Rec', auth0Sub: null },
        candidateProfile: { name: 'Alice' },
        mandate: { title: 'Senior Engineer' },
      }),
      count: jest.fn().mockResolvedValue(1),
    };
    prisma.rewardTracking = {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'rew-1' }),
    };
    prisma.candidateApplication = {
      findFirst: jest.fn().mockResolvedValue(null),
    };
    jest
      .spyOn(service, 'ensureMandatePipelineSetup')
      .mockResolvedValue({ stages: [] } as any);
    (service as any).emailService.sendReferralStatusUpdate = jest
      .fn()
      .mockResolvedValue(undefined);

    await service.updateReferralStatus(
      'org-1',
      'm-1',
      'ref-1',
      'HIRED',
      'Company internal approval note',
    );

    const updateArgs = prisma.referral.update.mock.calls[0][0];
    expect(updateArgs.data.recruiterNote).toBeUndefined();
    expect(prisma.rewardTracking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          referralId: 'ref-1',
          mandateId: 'm-1',
          recruiterId: 'rec-1',
          status: 'PENDING_APPROVAL',
          notes: 'Company internal approval note',
        }),
      }),
    );
    expect(prisma.mandate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm-1' },
        data: expect.objectContaining({ status: 'FILLED' }),
      }),
    );
  });

  describe('reward amount when a referral is hired', () => {
    const offer = (currency: string) => ({
      offer: {
        compensation: { fixedAnnual: 2000000, variableAnnual: 0, currency },
      },
    });

    async function hire(opts: { applications?: any[]; existingReward?: any }) {
      const prisma = (service as any).prisma;
      jest.spyOn(service as any, 'findOwnMandate').mockResolvedValue({});
      jest
        .spyOn(service as any, 'syncReferralApplication')
        .mockResolvedValue(undefined);
      jest
        .spyOn(service as any, 'notifyCandidateReferralStatus')
        .mockResolvedValue(undefined);
      (service as any).emailService.sendReferralStatusUpdate = jest
        .fn()
        .mockResolvedValue(undefined);
      prisma.referral = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ref-1',
          recruiterId: 'rec-1',
          status: 'SELECTED',
          // 10% of the salary, or of the 1,500,000 midpoint when there is none
          mandate: {
            referralRewardAmount: 10,
            referralRewardType: 'PERCENTAGE',
            compensationMin: 1000000,
            compensationMax: 2000000,
            currency: 'INR',
            status: 'FILLED',
          },
          candidateProfile: { applications: opts.applications ?? [] },
        }),
        update: jest.fn().mockResolvedValue({
          recruiter: {},
          candidateProfile: {},
          mandate: {},
        }),
      };
      prisma.rewardTracking = {
        findUnique: jest.fn().mockResolvedValue(opts.existingReward ?? null),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      };
      await service.updateReferralStatus('org-1', 'm-1', 'ref-1', 'HIRED');
      return prisma;
    }

    it("only reads the salary from this referral's own offer", async () => {
      const prisma = await hire({ applications: [offer('INR')] });

      const { include } = prisma.referral.findFirst.mock.calls[0][0];
      expect(include.candidateProfile.include.applications.where).toEqual({
        status: 'SELECTED',
        referralId: 'ref-1',
      });
      expect(prisma.rewardTracking.create.mock.calls[0][0].data).toMatchObject({
        rewardAmount: 200000,
        currency: 'INR',
      });
    });

    it('ignores an offer in a different currency from the mandate', async () => {
      const prisma = await hire({ applications: [offer('USD')] });

      expect(prisma.rewardTracking.create.mock.calls[0][0].data).toMatchObject({
        rewardAmount: 150000,
        currency: 'INR',
      });
    });

    it('never reopens a reward that was approved after it was read', async () => {
      const prisma = await hire({
        existingReward: { id: 'rew-1', status: 'PENDING_APPROVAL' },
      });

      // The write itself is limited to open rewards, so it matches nothing here
      expect(prisma.rewardTracking.updateMany.mock.calls[0][0].where).toEqual({
        id: 'rew-1',
        status: { in: ['POTENTIAL', 'PENDING_APPROVAL'] },
      });
      expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
      expect(prisma.rewardTracking.create).not.toHaveBeenCalled();
    });
  });

  it('calls ensureMandatePipelineSetup before looking up linked application in syncReferralApplication', async () => {
    const prisma = (service as any).prisma;
    const ensureSpy = jest
      .spyOn(service, 'ensureMandatePipelineSetup')
      .mockResolvedValue({
        stages: [{ id: 'stage-sel', stageType: 'OFFER', name: 'Selected' }],
      } as any);
    prisma.candidateApplication = {
      findFirst: jest.fn().mockResolvedValue({
        id: 'app-1',
        currentStageId: null,
        status: 'ACTIVE',
      }),
    };
    prisma.candidateStageHistory = {
      updateMany: jest.fn(),
      create: jest.fn(),
    };
    prisma.$transaction = jest.fn(async (fn: any) =>
      fn({
        candidateStageHistory: prisma.candidateStageHistory,
        candidateApplication: { update: jest.fn().mockResolvedValue({}) },
      }),
    );

    await (service as any).syncReferralApplication('org-1', 'm-1', 'ref-1', 'SELECTED');

    expect(ensureSpy).toHaveBeenCalledWith('org-1', 'm-1');
    expect(prisma.candidateApplication.findFirst).toHaveBeenCalledTimes(1);
    expect(ensureSpy.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.candidateApplication.findFirst.mock.invocationCallOrder[0],
    );
  });

  it('auto-closes expired mandates and excludes expired deadlines in publicDiscover', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    prisma.mandate.findMany = jest.fn().mockResolvedValue([]);
    prisma.mandate.count = jest.fn().mockResolvedValue(0);

    await service.publicDiscover({ page: 1, limit: 20 } as any);

    expect(prisma.mandate.updateMany).toHaveBeenCalled();
    const findArg = prisma.mandate.findMany.mock.calls[0][0];
    expect(findArg.where.status).toBe('ACTIVE');
    expect(findArg.where.AND).toEqual(
      expect.arrayContaining([
        {
          OR: [
            { applicationDeadline: null },
            { applicationDeadline: { gte: expect.any(Date) } },
          ],
        },
      ]),
    );
  });

  it('projects only public-safe fields in publicDiscover', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.findMany = jest.fn().mockResolvedValue([]);
    prisma.mandate.count = jest.fn().mockResolvedValue(0);

    await service.publicDiscover({ page: 1, limit: 3 } as any);

    const findArg = prisma.mandate.findMany.mock.calls[0][0];
    expect(findArg.include).toBeUndefined();
    expect(findArg.select).toBe(PUBLIC_MANDATE_SELECT);

    const exposed = Object.keys(findArg.select);
    for (const forbidden of [
      'hiringManagerName',
      'hiringManagerTitle',
      'hiringManagerPhone',
      'teamDescription',
      'interviewProcess',
      'ownershipPeriodDays',
      'participationType',
      '_count',
      'referrals',
      'participations',
    ]) {
      expect(exposed).not.toContain(forbidden);
    }
    expect(findArg.select.organization).toEqual({ select: PUBLIC_ORG_SELECT });
    expect(findArg.select).toEqual(
      expect.objectContaining({
        id: true,
        title: true,
        acceptsDirectApply: true,
        acceptsReferrals: true,
        referralRewardAmount: true,
        referralRewardType: true,
        currency: true,
      }),
    );
  });

  it('sanitizes invalid sortBy fields and throttles repeated global autoCloseExpiredMandates calls', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.findMany = jest.fn().mockResolvedValue([]);
    prisma.mandate.count = jest.fn().mockResolvedValue(0);

    await service.publicDiscover({
      page: 1,
      limit: 20,
      sortBy: 'internalSecretField',
      sortOrder: 'asc',
    } as any);
    await service.publicDiscover({
      page: 1,
      limit: 20,
      sortBy: 'rewardAmount',
      sortOrder: 'desc',
    } as any);

    expect(prisma.mandate.findMany.mock.calls[0][0].orderBy).toEqual({
      publishedAt: 'asc',
    });
    expect(prisma.mandate.findMany.mock.calls[1][0].orderBy).toEqual({
      referralRewardAmount: 'desc',
    });
    // Second global autoClose call within 60s window is throttled
    expect(prisma.mandate.updateMany).toHaveBeenCalledTimes(1);
  });

  it('applies partial insensitive department matching and custom sort in findByOrg', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.findMany = jest.fn().mockResolvedValue([]);
    prisma.mandate.count = jest.fn().mockResolvedValue(0);

    await service.findByOrg('org-1', {
      department: 'Eng',
      workModel: 'Hybrid',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    } as any);

    expect(prisma.mandate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orgId: 'org-1',
          department: { contains: 'Eng', mode: 'insensitive' },
          workModel: { equals: 'Hybrid', mode: 'insensitive' },
        }),
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  it('excludes INVITE_ONLY mandates from publicDiscover', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.findMany = jest.fn().mockResolvedValue([]);
    prisma.mandate.count = jest.fn().mockResolvedValue(0);

    await service.publicDiscover({ page: 1, limit: 10 } as any);

    const findArg = prisma.mandate.findMany.mock.calls[0][0];
    expect(findArg.where.participationType).toEqual({ not: 'INVITE_ONLY' });
  });

  it('resolves public mandate by slug or UUID and rejects missing/restricted roles', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.findFirst = jest.fn().mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      publicSlug: 'senior-frontend-engineer-11111111',
      title: 'Senior Frontend Engineer',
      status: 'ACTIVE',
    });

    const foundBySlug = await service.findPublicMandate(
      'senior-frontend-engineer-11111111',
    );
    expect(foundBySlug.publicSlug).toBe('senior-frontend-engineer-11111111');
    expect(prisma.mandate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          publicSlug: 'senior-frontend-engineer-11111111',
          status: { not: 'DRAFT' },
          participationType: { not: 'INVITE_ONLY' },
        }),
        select: PUBLIC_MANDATE_SELECT,
      }),
    );

    prisma.mandate.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.findPublicMandate('22222222-2222-4222-8222-222222222222'),
    ).rejects.toThrow('Job posting not found');
  });

  it('supports guest apply on active public mandates and blocks duplicates', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const mockFileUpload = {
      uploadResume: jest.fn().mockResolvedValue('resumes/cand-1/cv.pdf'),
    };
    const mockQueue = {
      enqueue: jest.fn().mockResolvedValue('job-1'),
    };
    const svc = new MandatesService(
      prisma,
      (service as any).emailService,
      (service as any).notifications,
      (service as any).whatsappService,
      (service as any).hireDetection,
      mockFileUpload as any,
      mockQueue as any,
    );

    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'm-pub-1',
      orgId: 'org-1',
      publicSlug: 'backend-eng-m1',
      title: 'Backend Engineer',
      status: 'ACTIVE',
      acceptsDirectApply: true,
      applicationDeadline: null,
      ownershipPeriodDays: 180,
      organization: { id: 'org-1', name: 'Acme' },
    });

    jest.spyOn(svc, 'ensureMandatePipelineSetup').mockResolvedValue({
      mandate: {} as any,
      backingPlanId: 'hp-1',
      stages: [{ id: 'stage-1', name: 'Sourced' }],
    });

    prisma.candidateProfile = {
      findFirst: jest.fn().mockResolvedValue(null),
    };
    prisma.candidate = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'cand-1', phone: null }),
      update: jest.fn().mockResolvedValue({ id: 'cand-1' }),
    };
    prisma.candidateApplication = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'app-guest-1' }),
    };
    prisma.candidateStageHistory = {
      create: jest.fn().mockResolvedValue({ id: 'hist-1' }),
    };

    const res = await svc.applyToPublicMandate(
      'backend-eng-m1',
      {
        name: 'Riya Sharma',
        email: 'Riya@Example.com',
        currentRole: 'Backend Engineer',
        currentCompany: 'Acme Tech',
        experienceYears: 4,
        education: 'B.Tech CSE',
        noticePeriodDays: 30,
        expectedCtc: 1800000,
      },
      {
        originalname: 'riya-cv.pdf',
        mimetype: 'application/pdf',
        size: 1024,
        buffer: Buffer.from('pdf'),
      } as any,
    );

    expect(res).toEqual({
      message: 'Application submitted successfully',
      applicationId: 'app-guest-1',
    });
    expect(prisma.candidate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentRole: 'Backend Engineer',
          currentCompany: 'Acme Tech',
          experienceYears: 4,
          education: 'B.Tech CSE',
          noticePeriodDays: 30,
          expectedCtc: 1800000,
        }),
      }),
    );
    expect(mockFileUpload.uploadResume).toHaveBeenCalledTimes(1);
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'resume-score-one',
      expect.objectContaining({
        applicationId: 'app-guest-1',
        candidateId: 'cand-1',
        hiringPlanId: 'hp-1',
      }),
    );

    prisma.candidate.findFirst.mockResolvedValueOnce({ id: 'cand-1', phone: null });
    prisma.candidateApplication.findFirst.mockResolvedValueOnce({ id: 'app-guest-1' });
    await expect(
      svc.applyToPublicMandate(
        'backend-eng-m1',
        { name: 'Riya Sharma', email: 'riya@example.com' },
        {
          originalname: 'riya-cv.pdf',
          mimetype: 'application/pdf',
          size: 1024,
          buffer: Buffer.from('pdf'),
        } as any,
      ),
    ).rejects.toThrow('You have already applied to this position.');
  });

  it('classifies pipeline outcomes, filters correctly, and renders a valid PDF report', async () => {
    const apps: any[] = [
      {
        id: 'app-hired',
        status: 'SELECTED',
        offer: { id: 'o-1', status: 'ACCEPTED' },
        aiMatchScore: 95,
        currentStage: { id: 'st-5', name: 'Offer / Hired', stageOrder: 5 },
        candidateProfile: {
          name: 'Kavita Patel',
          email: 'kavita@example.com',
          headline: 'Frontend Engineer | React',
          experienceYears: 5,
        },
        referral: { recruiter: { name: 'Chandra Pradhan' }, status: 'SELECTED' },
        selectionNotes: 'Strong architecture round and ₹28L offer accepted',
        isReferral: true,
      },
      {
        id: 'app-declined-offer',
        status: 'SELECTED',
        offer: { id: 'o-2', status: 'DECLINED' },
        aiMatchScore: 84,
        currentStage: { id: 'st-5', name: 'Offer / Hired', stageOrder: 5 },
        candidateProfile: {
          name: 'Arjun Mehta',
          email: 'arjun@example.com',
          headline: 'Full Stack Developer',
          experienceYears: 6,
        },
      },
      {
        id: 'app-rejected',
        status: 'REJECTED',
        aiMatchScore: 62,
        currentStage: { id: 'st-3', name: 'Shortlisted', stageOrder: 3 },
        candidateProfile: {
          name: 'Chandra Pradhan',
          email: 'chandra@example.com',
          headline: 'Principal Frontend Developer',
          experienceYears: 20,
        },
        rejectionReason: 'Compensation expectations mismatch',
      },
      {
        id: 'app-active',
        status: 'ACTIVE',
        aiMatchScore: 78,
        currentStage: { id: 'st-2', name: 'Screening', stageOrder: 2 },
        candidateProfile: {
          name: 'Sneha Reddy',
          email: 'sneha@example.com',
          headline: 'MERN Developer',
          experienceYears: 2,
        },
      },
    ];

    expect(classifyPipelineOutcome(apps[0])).toEqual({
      bucket: 'MADE_IT',
      label: 'Hired / Offer Accepted',
    });
    expect(classifyPipelineOutcome(apps[1])).toEqual({
      bucket: 'REJECTED',
      label: 'Offer Declined',
    });
    expect(classifyPipelineOutcome(apps[2])).toEqual({
      bucket: 'REJECTED',
      label: 'Rejected',
    });
    expect(classifyPipelineOutcome(apps[3])).toEqual({
      bucket: 'IN_PROGRESS',
      label: 'In Progress',
    });

    const madeItOnly = filterAndSortPipelineApps(apps, { outcome: 'MADE_IT' });
    expect(madeItOnly.map((a) => a.id)).toEqual(['app-hired']);

    const rejectedSortedByExp = filterAndSortPipelineApps(apps, {
      outcome: 'REJECTED',
      sortBy: 'experience',
    });
    expect(rejectedSortedByExp.map((a) => a.id)).toEqual([
      'app-rejected',
      'app-declined-offer',
    ]);

    const pdf = await renderMandatePipelinePdfBuffer({
      orgName: 'Neon Tech',
      mandate: {
        title: 'Senior Frontend Engineer',
        department: 'Engineering',
        location: 'Bengaluru',
        workModel: 'On-site',
        status: 'ACTIVE',
        numberOfOpenings: 2,
      },
      applications: apps,
      totalPipelineCount: apps.length,
    });

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('%%EOF');
    const pageMatches = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches).toHaveLength(1);
  });

  it('exportPipelinePdf enforces org access and applies requested filters', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'm-1',
      orgId: 'org-1',
      title: 'Senior Frontend Engineer',
      department: 'Engineering',
      location: 'Bengaluru',
      workModel: 'On-site',
      status: 'ACTIVE',
      numberOfOpenings: 2,
      organization: { id: 'org-1', name: 'Neon Tech' },
    });
    jest.spyOn(service, 'getStages').mockResolvedValue([
      { id: 'st-1', name: 'Sourced', stageOrder: 1 } as any,
    ]);
    jest.spyOn(service, 'getPipeline').mockResolvedValue([
      {
        id: 'app-1',
        status: 'SELECTED',
        currentStage: { id: 'st-1', name: 'Sourced', stageOrder: 1 },
        candidateProfile: {
          name: 'Kavita Patel',
          email: 'kavita@example.com',
          headline: 'Frontend Engineer',
          experienceYears: 5,
        },
      },
      {
        id: 'app-2',
        status: 'REJECTED',
        currentStage: { id: 'st-1', name: 'Sourced', stageOrder: 1 },
        candidateProfile: {
          name: 'Chandra Pradhan',
          email: 'chandra@example.com',
          headline: 'Developer',
          experienceYears: 10,
        },
      },
    ]);

    const res = await service.exportPipelinePdf('org-1', 'm-1', {
      outcome: 'MADE_IT',
    });

    expect(res.count).toBe(1);
    expect(res.filename).toMatch(/^senior-frontend-engineer-made-it-pipeline-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(res.buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('persists UTM attribution and sends non-blocking confirmation email on applyToPublicMandate', async () => {
    const prisma = (service as any).prisma;
    const emailService = (service as any).emailService;
    emailService.sendApplicationConfirmation = jest
      .fn()
      .mockRejectedValue(new Error('sendgrid down'));
    (service as any).fileUpload = {
      uploadResume: jest.fn().mockResolvedValue('resumes/cand-1/cv.pdf'),
    };
    (service as any).queue = {
      enqueue: jest.fn().mockResolvedValue(undefined),
    };

    prisma.mandate.updateMany = jest.fn().mockResolvedValue({ count: 0 });
    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'm-pub-1',
      orgId: 'org-1',
      publicSlug: 'ai-engineer-abc',
      title: 'AI Engineer',
      status: 'ACTIVE',
      acceptsDirectApply: true,
      applicationDeadline: null,
      ownershipPeriodDays: 90,
      organization: { id: 'org-1', name: 'Ignova' },
    });
    jest.spyOn(service, 'ensureMandatePipelineSetup').mockResolvedValue({
      mandate: { orgId: 'org-1' } as any,
      backingPlanId: 'hp-1',
      stages: [{ id: 'stage-1', name: 'Sourced', stageOrder: 1 } as any],
    });
    prisma.candidateProfile = { findFirst: jest.fn().mockResolvedValue(null) };
    prisma.candidate = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(async ({ data }: any) => ({
        id: 'cand-1',
        ...data,
      })),
      update: jest.fn().mockResolvedValue({ id: 'cand-1' }),
    };
    prisma.candidateApplication = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'app-1' }),
    };
    prisma.candidateStageHistory = { create: jest.fn().mockResolvedValue({}) };

    const file: any = {
      originalname: 'resume.pdf',
      mimetype: 'application/pdf',
      size: 1024,
      buffer: Buffer.from('%PDF-1.4'),
    };

    const res = await service.applyToPublicMandate(
      'ai-engineer-abc',
      {
        name: 'Arjun Dev',
        email: 'Arjun@Example.com',
        utmSource: 'linkedin',
        utmMedium: 'social',
        utmCampaign: 'job_share',
        linkedinUrl: 'https://www.linkedin.com/in/arjun-dev',
      },
      file,
    );

    expect(res.applicationId).toBe('app-1');
    expect(prisma.candidate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'arjun@example.com',
          notes:
            '[Attribution:m-pub-1] Source: linkedin | Medium: social | Campaign: job_share | LinkedIn: https://www.linkedin.com/in/arjun-dev',
        }),
      }),
    );
    expect(emailService.sendApplicationConfirmation).toHaveBeenCalledWith({
      toEmail: 'arjun@example.com',
      candidateName: 'Arjun Dev',
      companyName: 'Ignova',
      mandateTitle: 'AI Engineer',
    });
    expect((service as any).queue.enqueue).toHaveBeenCalledWith(
      'resume-score-one',
      expect.objectContaining({
        applicationId: 'app-1',
        candidateId: 'cand-1',
      }),
    );
  });

  it('addCandidateToMandate enforces H1/H2/L6 safety checks and supports resume-less intake', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest.fn().mockResolvedValueOnce({
      id: 'm-closed',
      orgId: 'org-1',
      title: 'Closed Role',
      status: 'CLOSED',
    });
    await expect(
      service.addCandidateToMandate('org-1', 'm-closed', {
        name: 'Riya',
        email: 'riya@example.com',
      }),
    ).rejects.toThrow(/closed or filled/i);

    prisma.mandate.findFirst = jest.fn().mockResolvedValue({
      id: 'm-1',
      orgId: 'org-1',
      title: 'AI Engineer',
      status: 'ACTIVE',
      organization: { id: 'org-1', name: 'Ignova' },
    });

    await expect(
      service.addCandidateToMandate('org-1', 'm-1', {
        name: 'Riya',
        email: 'riya@example.com',
        linkedinUrl: 'javascript:alert(1)',
      }),
    ).rejects.toThrow(/valid LinkedIn profile URL/i);

    jest.spyOn(service, 'ensureMandatePipelineSetup').mockResolvedValue({
      mandate: { orgId: 'org-1' } as any,
      backingPlanId: 'hp-1',
      stages: [{ id: 'stage-1', name: 'Sourced', stageOrder: 1 } as any],
    });

    // H2: must block when candidate has an active Talent Scout claim on this mandate
    prisma.candidateProfile = {
      findFirst: jest.fn().mockResolvedValue({ id: 'global-profile-1' }),
    };
    prisma.claimScope = {
      findFirst: jest.fn().mockResolvedValueOnce({
        sourceType: 'RECRUITER_REFERRAL',
        status: 'ACTIVE',
        ownershipExpiresAt: new Date(Date.now() + 86_400_000),
        referral: { status: 'PENDING_CONSENT', consent: { status: 'PENDING', expiresAt: new Date(Date.now() + 86_400_000) } },
      }),
    };
    await expect(
      service.addCandidateToMandate('org-1', 'm-1', {
        name: 'Scouted Candidate',
        email: 'scouted@example.com',
      }),
    ).rejects.toThrow(/active Talent Scout referral claim/i);

    // H1: even when a global CandidateProfile exists without an active claim, manual intake must NOT link candidateProfileId
    prisma.claimScope.findFirst.mockResolvedValue(null);
    prisma.candidate = {
      findFirst: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'cand-dm-1', email: 'riya@example.com' }),
      create: jest.fn().mockImplementation(async ({ data }: any) => ({
        id: 'cand-dm-1',
        ...data,
      })),
      update: jest.fn().mockResolvedValue({}),
    };
    prisma.candidateApplication = {
      findFirst: jest.fn().mockResolvedValue({ id: 'app-existing' }),
      create: jest.fn().mockResolvedValue({ id: 'app-dm-1' }),
    };
    prisma.candidateStageHistory = { create: jest.fn().mockResolvedValue({}) };

    const created = await service.addCandidateToMandate('org-1', 'm-1', {
      name: 'Riya Verma',
      email: 'riya@example.com',
      sourceChannel: 'linkedin_dm',
      linkedinUrl: 'www.linkedin.com/in/riya-verma',
      notes: 'Messaged founder directly',
    });

    expect(created).toEqual({
      message: 'Candidate added to pipeline',
      applicationId: 'app-dm-1',
      candidateId: 'cand-dm-1',
      aiScoringQueued: false,
    });
    expect(prisma.candidateApplication.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          candidateProfileId: null,
        }),
      }),
    );
    expect(prisma.candidate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          notes: expect.stringContaining('[Attribution:m-1] Source: linkedin_dm'),
        }),
      }),
    );

    // Second insert for same email/mandate must conflict cleanly
    await expect(
      service.addCandidateToMandate('org-1', 'm-1', {
        name: 'Riya Verma',
        email: 'riya@example.com',
      }),
    ).rejects.toThrow(/already in the pipeline/i);
  });

  it('filterAndSortPipelineApps allows searching by channel attribution label', () => {
    const apps: any[] = [
      {
        id: 'a-li',
        channelSource: 'linkedin_easy_apply',
        channelLabel: 'LinkedIn Easy Apply',
        candidateProfile: { name: 'Asha', email: 'asha@example.com' },
      },
      {
        id: 'a-wa',
        channelSource: 'whatsapp',
        channelLabel: 'WhatsApp',
        candidateProfile: { name: 'Dev', email: 'dev@example.com' },
      },
    ];
    expect(filterAndSortPipelineApps(apps, { q: 'linkedin' }).map((a) => a.id)).toEqual([
      'a-li',
    ]);
  });

  it('refreshes publicSlug when renaming a DRAFT mandate but leaves ACTIVE slugs frozen', async () => {
    const prisma = (service as any).prisma;
    prisma.mandate.findFirst = jest
      .fn()
      .mockResolvedValueOnce({
        id: '12345678-0000-4000-8000-000000000001',
        orgId: 'org-1',
        status: 'DRAFT',
        title: 'Extract the mandate details',
        publicSlug: 'extract-the-mandate-details-12345678',
        compensationMin: null,
        compensationMax: null,
        referralRewardType: 'FIXED',
        referralRewardAmount: null,
      })
      .mockResolvedValueOnce({
        id: '87654321-0000-4000-8000-000000000002',
        orgId: 'org-1',
        status: 'ACTIVE',
        title: 'AI Engineer',
        publicSlug: 'ai-engineer-87654321',
        compensationMin: null,
        compensationMax: null,
        referralRewardType: 'FIXED',
        referralRewardAmount: null,
      });
    prisma.mandate.update = jest.fn().mockImplementation(async ({ data }: any) => data);

    await service.update('org-1', '12345678-0000-4000-8000-000000000001', {
      title: 'Senior Full Stack Engineer',
    });
    expect(prisma.mandate.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          publicSlug: 'senior-full-stack-engineer-12345678',
        }),
      }),
    );

    await service.update('org-1', '87654321-0000-4000-8000-000000000002', {
      title: 'Senior AI Engineer',
    });
    expect(prisma.mandate.update.mock.calls[1][0].data.publicSlug).toBeUndefined();
  });
});
