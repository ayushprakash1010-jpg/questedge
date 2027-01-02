import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ReferralStatus, ConsentStatus } from '@prisma/client';
import { ReferralsService } from './referrals.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { FileUploadService } from '../file-upload/file-upload.service';

describe('ReferralsService', () => {
  let service: ReferralsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      recruiterProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      mandate: { findUnique: jest.fn() },
      candidateProfile: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
      claimScope: { findUnique: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
      referral: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      candidateConsent: { create: jest.fn(), update: jest.fn() },
      mandateParticipation: { findUnique: jest.fn(), upsert: jest.fn() },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReferralsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: EmailService,
          useValue: {
            sendConsentRequest: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            create: jest.fn(),
          },
        },
        {
          provide: FileUploadService,
          useValue: {
            uploadResume: jest.fn().mockResolvedValue('resumes/referral-rec1/123-cv.pdf'),
          },
        },
      ],
    }).compile();

    service = module.get<ReferralsService>(ReferralsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('blocks referring after mandate applicationDeadline has passed', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'recruiter@example.com',
      name: 'Recruiter One',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      acceptsReferrals: true,
      status: 'ACTIVE',
      applicationDeadline: new Date(Date.now() - 24 * 60 * 60_000),
      organization: { name: 'Acme' },
    });

    await expect(
      service.createReferral('rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'candidate@example.com',
        candidateName: 'Jane Candidate',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks recruiter self-referral when email matches recruiter email', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'ayush@example.com',
      name: 'Ayush',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      acceptsReferrals: true,
      status: 'ACTIVE',
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });

    await expect(
      service.createReferral('rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'AYUSH@example.com',
        candidateName: 'Ayush',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks recruiter self-referral when candidate profile shares auth0Sub', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|same-user',
      email: 'recruiter@example.com',
      name: 'Ayush',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      acceptsReferrals: true,
      status: 'ACTIVE',
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });
    prisma.candidateProfile.findFirst.mockResolvedValue({
      id: 'cand-1',
      auth0Sub: 'auth0|same-user',
      email: 'alias@example.com',
      name: 'Ayush',
    });

    await expect(
      service.createReferral('rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'alias@example.com',
        candidateName: 'Ayush',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('uploads referral resume PDF under recruiter-scoped S3 prefix', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'recruiter@example.com',
    });

    const result = await service.uploadReferralResume('auth0|rec-1', {
      originalname: 'cv.pdf',
      mimetype: 'application/pdf',
    } as any);

    expect(result.resumeUrl).toBe('resumes/referral-rec1/123-cv.pdf');
  });

  it('attaches valid recruiter-uploaded resumeUrl to newly created candidate profile', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'recruiter@example.com',
      name: 'Recruiter One',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      orgId: 'org-1',
      title: 'Backend Engineer',
      acceptsReferrals: true,
      status: 'ACTIVE',
      ownershipPeriodDays: 90,
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });
    prisma.candidateProfile.findFirst.mockResolvedValue(null);
    prisma.candidateProfile.create.mockResolvedValue({
      id: 'cand-new',
      email: 'jane@example.com',
      name: 'Jane Doe',
      resumeUrl: 'resumes/referral-rec-1/123-cv.pdf',
    });
    prisma.claimScope.findUnique.mockResolvedValue(null);
    prisma.referral.create.mockResolvedValue({ id: 'ref-1' });

    const res = await service.createReferral('auth0|rec-1', {
      mandateId: 'mandate-1',
      candidateEmail: 'jane@example.com',
      candidateName: 'Jane Doe',
      resumeUrl: 'resumes/referral-rec-1/123-cv.pdf',
    });

    expect(res.success).toBe(true);
    expect(prisma.candidateProfile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resumeUrl: 'resumes/referral-rec-1/123-cv.pdf',
      }),
    });
  });

  it('rejects resumeUrl belonging to another recruiter or arbitrary bucket path', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'recruiter@example.com',
      name: 'Recruiter One',
    });

    await expect(
      service.createReferral('auth0|rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'jane@example.com',
        candidateName: 'Jane Doe',
        resumeUrl: 'resumes/referral-other-recruiter/secret.pdf',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks referral submission by uninvited recruiter on INVITE_ONLY mandate', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'recruiter@example.com',
      name: 'Recruiter One',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-invite',
      orgId: 'org-1',
      title: 'Private Role',
      acceptsReferrals: true,
      status: 'ACTIVE',
      participationType: 'INVITE_ONLY',
      organization: { name: 'Acme' },
    });
    prisma.mandateParticipation.findUnique.mockResolvedValue(null);

    await expect(
      service.createReferral('auth0|rec-1', {
        mandateId: 'mandate-invite',
        candidateEmail: 'jane@example.com',
        candidateName: 'Jane Doe',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.mandateParticipation.upsert).not.toHaveBeenCalled();
  });

  it('enforces resendConsent cooldown and resends consent after cooldown', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      name: 'Recruiter One',
    });
    prisma.referral.findFirst.mockResolvedValueOnce({
      id: 'ref-1',
      status: ReferralStatus.PENDING_CONSENT,
      consentRequestedAt: new Date(Date.now() - 60_000),
      consentToken: 'tok-1',
      mandate: { title: 'Role', organization: { name: 'Acme' } },
      candidateProfile: { name: 'Jane', email: 'jane@example.com' },
      consent: { id: 'con-1', consentToken: 'tok-1' },
    });

    await expect(service.resendConsent('rec-1', 'ref-1')).rejects.toThrow(
      BadRequestException,
    );

    prisma.referral.findFirst.mockResolvedValueOnce({
      id: 'ref-1',
      status: ReferralStatus.PENDING_CONSENT,
      consentRequestedAt: new Date(Date.now() - 10 * 60_000),
      consentToken: 'tok-1',
      mandate: { title: 'Role', organization: { name: 'Acme' } },
      candidateProfile: { name: 'Jane', email: 'jane@example.com' },
      consent: { id: 'con-1', consentToken: 'tok-1' },
    });

    const res = await service.resendConsent('rec-1', 'ref-1');
    expect(res.success).toBe(true);
    expect(prisma.candidateConsent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'con-1' },
        data: expect.objectContaining({ status: ConsentStatus.PENDING }),
      }),
    );
  });

  it('withdraws pending referral and releases unclaimed ClaimScope atomically', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({ id: 'rec-1' });
    prisma.referral.findFirst.mockResolvedValueOnce({
      id: 'ref-1',
      mandateId: 'mandate-1',
      candidateProfileId: 'cand-1',
      status: ReferralStatus.PENDING_CONSENT,
      consent: { id: 'con-1' },
    });

    const res = await service.withdrawReferral('rec-1', 'ref-1');
    expect(res.success).toBe(true);
    expect(prisma.referral.update).toHaveBeenCalledWith({
      where: { id: 'ref-1' },
      data: { status: ReferralStatus.WITHDRAWN },
    });
    expect(prisma.candidateConsent.update).toHaveBeenCalledWith({
      where: { id: 'con-1' },
      data: { status: ConsentStatus.EXPIRED },
    });
    expect(prisma.claimScope.deleteMany).toHaveBeenCalledWith({
      where: {
        referralId: 'ref-1',
        candidateProfileId: 'cand-1',
        mandateId: 'mandate-1',
      },
    });
  });

  it('allows re-referring after candidate previously declined instead of permanent ClaimScope lockout', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-2',
      auth0Sub: 'auth0|rec-2',
      email: 'rec2@example.com',
      name: 'Recruiter Two',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      orgId: 'org-1',
      title: 'Backend Engineer',
      acceptsReferrals: true,
      status: 'ACTIVE',
      ownershipPeriodDays: 90,
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });
    prisma.candidateProfile.findFirst.mockResolvedValue({
      id: 'cand-1',
      email: 'jane@example.com',
      name: 'Jane Doe',
    });
    prisma.claimScope.update = jest.fn().mockResolvedValue({ id: 'claim-1' });
    prisma.claimScope.findUnique.mockResolvedValue({
      id: 'claim-1',
      status: 'EXPIRED',
      sourceType: 'RECRUITER_REFERRAL',
      ownershipExpiresAt: new Date(Date.now() - 1000),
    });
    prisma.referral.findFirst.mockResolvedValue({
      id: 'ref-old',
      status: ReferralStatus.CANDIDATE_DECLINED,
    });
    prisma.referral.update.mockResolvedValue({ id: 'ref-old', recruiterId: 'rec-2' });

    const res = await service.createReferral('auth0|rec-2', {
      mandateId: 'mandate-1',
      candidateEmail: 'jane@example.com',
      candidateName: 'Jane Doe',
    });

    expect(res.success).toBe(true);
    expect(prisma.referral.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ref-old' },
        data: expect.objectContaining({
          recruiterId: 'rec-2',
          status: ReferralStatus.PENDING_CONSENT,
        }),
      }),
    );
    expect(prisma.claimScope.update).toHaveBeenCalled();
  });

  it('releases unanswered expired 7-day PENDING_CONSENT referral and prevents overwriting active DIRECT_APPLICATION ClaimScope', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-3',
      auth0Sub: 'auth0|rec-3',
      email: 'rec3@example.com',
      name: 'Recruiter Three',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      orgId: 'org-1',
      title: 'Backend Engineer',
      acceptsReferrals: true,
      status: 'ACTIVE',
      ownershipPeriodDays: 90,
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });
    prisma.candidateProfile.findFirst.mockResolvedValue({
      id: 'cand-1',
      email: 'jane@example.com',
      name: 'Jane Doe',
    });

    // Case A: Expired 7-day consent auto-releases PENDING_CONSENT referral & ClaimScope
    prisma.claimScope.findUnique.mockResolvedValueOnce({
      id: 'claim-ref-1',
      referralId: 'ref-expired',
      status: 'ACTIVE',
      sourceType: 'RECRUITER_REFERRAL',
      ownershipExpiresAt: new Date(Date.now() + 86_400_000),
    });
    prisma.referral.findFirst.mockResolvedValueOnce({
      id: 'ref-expired',
      status: ReferralStatus.PENDING_CONSENT,
      consent: {
        id: 'consent-exp',
        status: ConsentStatus.PENDING,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    prisma.claimScope.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    prisma.claimScope.update = jest.fn().mockResolvedValue({ id: 'claim-ref-1' });
    prisma.referral.update.mockResolvedValue({ id: 'ref-expired', recruiterId: 'rec-3' });

    const res = await service.createReferral('auth0|rec-3', {
      mandateId: 'mandate-1',
      candidateEmail: 'jane@example.com',
      candidateName: 'Jane Doe',
    });
    expect(res.success).toBe(true);
    expect(prisma.candidateConsent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'consent-exp' },
        data: { status: ConsentStatus.EXPIRED },
      }),
    );

    // Case B: Prior declined referral must NOT overwrite active DIRECT_APPLICATION ClaimScope
    prisma.claimScope.findUnique.mockResolvedValueOnce({
      id: 'claim-direct',
      referralId: null,
      status: 'ACTIVE',
      sourceType: 'DIRECT_APPLICATION',
      ownershipExpiresAt: new Date(Date.now() + 86_400_000),
    });
    prisma.referral.findFirst.mockResolvedValueOnce({
      id: 'ref-old-declined',
      status: ReferralStatus.CANDIDATE_DECLINED,
      consent: null,
    });

    await expect(
      service.createReferral('auth0|rec-3', {
        mandateId: 'mandate-1',
        candidateEmail: 'jane@example.com',
        candidateName: 'Jane Doe',
      }),
    ).rejects.toThrow(/already locked/i);
  });

  describe('the bounty on the role', () => {
    const terms = { agreedRewardAmount: 50000, agreedRewardType: 'FIXED', agreedCurrency: 'INR' };
    const refer = async (previous: object | null) => {
      prisma.recruiterProfile.findFirst.mockResolvedValue({
        id: 'rec-1',
        auth0Sub: 'auth0|rec-1',
        email: 'scout@example.com',
        name: 'Scout One',
      });
      prisma.mandate.findUnique.mockResolvedValue({
        id: 'mandate-1',
        orgId: 'org-1',
        title: 'Backend Engineer',
        acceptsReferrals: true,
        status: 'ACTIVE',
        ownershipPeriodDays: 90,
        applicationDeadline: null,
        referralRewardAmount: 50000,
        referralRewardType: 'FIXED',
        currency: 'INR',
        organization: { name: 'Acme' },
      });
      prisma.candidateProfile.findFirst.mockResolvedValue({
        id: 'cand-1',
        email: 'jane@example.com',
        name: 'Jane Doe',
      });
      prisma.claimScope.findUnique.mockResolvedValue(null);
      prisma.referral.findFirst.mockResolvedValue(previous);
      prisma.referral.create.mockResolvedValue({ id: 'ref-1' });
      prisma.referral.update.mockResolvedValue({ id: 'ref-old' });
      prisma.user.findMany.mockResolvedValue([{ id: 'user-1' }]);
      await service.createReferral('auth0|rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'jane@example.com',
        candidateName: 'Jane Doe',
      });
    };

    it('is saved on a new referral', async () => {
      await refer(null);
      expect(prisma.referral.create.mock.calls[0][0].data).toMatchObject(terms);
    });

    it('is saved again when a declined candidate is referred again', async () => {
      await refer({ id: 'ref-old', status: ReferralStatus.CANDIDATE_DECLINED });
      expect(prisma.referral.update.mock.calls[0][0].data).toMatchObject(terms);
    });

    it('comes with a company alert that does not name the candidate', async () => {
      await refer(null);
      const alerts = (service as any).notificationsService ?? (service as any).notifications;
      const sent = alerts.create.mock.calls.map(([alert]: any) => alert);
      const toCompany = sent.filter(({ type }: any) => type === 'REFERRAL_SUBMITTED');
      expect(toCompany).toHaveLength(1);
      expect(JSON.stringify(toCompany)).not.toMatch(/jane/i);
    });
  });
});
