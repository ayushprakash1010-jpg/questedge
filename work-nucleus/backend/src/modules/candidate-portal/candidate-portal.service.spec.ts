import { Test, TestingModule } from '@nestjs/testing';
import { prismaClient, prismaTable } from '../../../test/mocks/prisma-rows';
import { CandidatePortalService } from './candidate-portal.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConsentStatus } from '@prisma/client';
import { CANDIDATE_MANDATE_SELECT } from '../../common/mandate-projection';
import { PUBLIC_ORG_SELECT, shownEmployerMatches } from '../../common/organization-profile';

describe('CandidatePortalService', () => {
  let service: CandidatePortalService;
  let prisma: any;

  const mockProfile = {
    id: 'profile-uuid-1',
    auth0Sub: 'auth0|12345',
    email: 'candidate@example.com',
    emailHash: 'hash123',
    name: 'Jane Doe',
    phone: '+919876543210',
    headline: 'Senior Fullstack Engineer',
    currentCompany: 'Tech Corp',
    currentDesignation: 'Lead Dev',
    experienceYears: 7.5,
    skills: ['Node.js', 'React', 'PostgreSQL'],
    education: [{ degree: 'B.Tech' }],
    certifications: [{ name: 'AWS Certified' }],
    currentLocation: 'Bengaluru',
    preferredLocations: ['Bengaluru', 'Remote'],
    currentCtc: 2500000,
    expectedCtc: 3200000,
    noticePeriodDays: 30,
    preferredRoles: ['Staff Engineer'],
    preferredIndustries: ['Fintech'],
    workModel: 'HYBRID',
    profileLinks: { linkedin: 'https://linkedin.com/in/janedoe' },
    resumeUrl: 'resumes/jane.pdf',
    createdAt: new Date('2025-01-01'),
    updatedAt: new Date('2025-01-15'),
    applications: [
      {
        id: 'app-1',
        status: 'ACTIVE',
        appliedAt: new Date('2025-01-05'),
        hiringPlan: {
          id: 'plan-1',
          title: 'Fullstack Mandate',
          designation: 'Senior Dev',
          department: 'Engineering',
          organization: { id: 'org-1', name: 'Acme Corp' },
        },
      },
    ],
    referrals: [
      {
        id: 'ref-1',
        status: 'ACTIVATED',
        recruiterNote: 'Top candidate',
        createdAt: new Date('2025-01-02'),
        mandate: {
          id: 'mandate-1',
          title: 'Fullstack Dev',
          organization: { id: 'org-1', name: 'Acme Corp' },
        },
        recruiter: {
          id: 'recruiter-1',
          name: 'Bob Recruiter',
        },
      },
    ],
    consents: [
      {
        id: 'consent-1',
        status: ConsentStatus.ACCEPTED,
        respondedAt: new Date('2025-01-03'),
        expiresAt: new Date('2025-01-10'),
        requestedAt: new Date('2025-01-02'),
      },
    ],
    savedJobs: [
      {
        id: 'saved-1',
        savedAt: new Date('2025-01-04'),
        mandate: {
          id: 'mandate-2',
          title: 'Backend Dev',
          organization: { id: 'org-2', name: 'Beta Ltd' },
        },
      },
    ],
  };

  beforeEach(async () => {
    prisma = prismaClient({
      mandate: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      candidateApplication: {
        ...prismaTable([]),
        findFirst: jest.fn(),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      candidateProfile: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      savedJob: {
        deleteMany: jest.fn(),
        findMany: jest.fn(),
      },
      candidateConsent: {
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      rewardTracking: {
        create: jest.fn(),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      candidate: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (work: any) =>
        typeof work === 'function' ? work(prisma) : Promise.all(work),
      ),
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CandidatePortalService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: AiScreeningService,
          useValue: {
            evaluateReferralFit: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            create: jest.fn(),
          },
        },
        {
          provide: EmailService,
          useValue: {
            sendReferralStatusUpdate: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    service = module.get<CandidatePortalService>(CandidatePortalService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('exportCandidateData (P2-12)', () => {
    it('should throw NotFoundException if profile does not exist', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      await expect(service.exportCandidateData('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return a structured GDPR/DPDP export package', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);

      const result = await service.exportCandidateData('profile-uuid-1', true);
      expect(result).toBeDefined();
      expect(result.compliance).toBe('GDPR_ARTICLE_20_AND_DPDP_SECTION_11');
      expect(result.dataSubject.email).toBe('candidate@example.com');
      expect(result.dataSubject.name).toBe('Jane Doe');
      expect(result.applications).toHaveLength(1);
      expect(result.referrals).toHaveLength(1);
      expect(result.consents).toHaveLength(1);
      expect(result.savedJobs).toHaveLength(1);
    });

    it('leaves out referrals and consents, and says why, until the email is confirmed', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);

      const result: any = await service.exportCandidateData('profile-uuid-1');

      expect(result).toMatchObject({ referrals: [], consents: [] });
      expect(result.notice).toContain('Confirm your email');
      expect(result.applications).toHaveLength(1);
    });
  });

  describe('eraseCandidateData', () => {
    it('should throw NotFoundException if profile does not exist', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      await expect(service.eraseCandidateData('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should scrub PII and anonymize the candidate profile in a transaction', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);
      prisma.savedJob.deleteMany.mockResolvedValue({ count: 1 });
      prisma.candidateConsent.updateMany.mockResolvedValue({ count: 1 });
      prisma.candidateProfile.update.mockResolvedValue({ id: 'profile-uuid-1' });

      const result = await service.eraseCandidateData('profile-uuid-1');
      expect(result.success).toBe(true);
      expect(result.message).toContain('anonymized');

      expect(prisma.savedJob.deleteMany).toHaveBeenCalledWith({
        where: { candidateProfileId: { in: ['profile-uuid-1'] } },
      });
      expect(prisma.candidateConsent.updateMany).toHaveBeenCalledWith({
        where: {
          candidateProfileId: { in: ['profile-uuid-1'] },
          status: ConsentStatus.PENDING,
        },
        data: { status: ConsentStatus.EXPIRED },
      });
      expect(prisma.candidateProfile.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'profile-uuid-1' },
          data: expect.objectContaining({
            name: 'Deleted Candidate',
            phone: null,
            auth0Sub: null,
            resumeUrl: null,
            isActive: false,
          }),
        }),
      );
    });
  });

  describe('applyDirectly', () => {
    it('blocks direct application when mandate applicationDeadline has passed', async () => {
      prisma.mandate.findUnique.mockResolvedValue({
        id: 'mandate-1',
        status: 'ACTIVE',
        acceptsDirectApply: true,
        applicationDeadline: new Date(Date.now() - 24 * 60 * 60_000),
        organization: { name: 'Acme' },
      });
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);
      prisma.candidateApplication.findFirst.mockResolvedValue(null);

      await expect(
        service.applyDirectly('profile-uuid-1', 'mandate-1', {} as any, true),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('discoverJobs', () => {
    it('filters out expired deadlines while preserving search query inside AND', async () => {
      prisma.mandate.findMany.mockResolvedValue([
        { id: 'mandate-1', title: 'Backend Engineer' },
      ]);
      prisma.mandate.count.mockResolvedValue(1);
      prisma.savedJob.findMany.mockResolvedValue([{ mandateId: 'mandate-1' }]);

      const result = await service.discoverJobs('profile-uuid-1', {
        q: 'Backend',
        page: 1,
        limit: 12,
      });

      expect(result.data).toEqual([
        { id: 'mandate-1', title: 'Backend Engineer', isSaved: true },
      ]);
      const callArg = prisma.mandate.findMany.mock.calls[0][0];
      expect(callArg.where.status).toBe('ACTIVE');
      expect(callArg.where.AND).toHaveLength(2);
      expect(callArg.where.AND[0].OR).toEqual([
        { applicationDeadline: null },
        { applicationDeadline: { gte: expect.any(Date) } },
      ]);
      expect(callArg.where.AND[1].OR).toEqual([
        { title: { contains: 'Backend', mode: 'insensitive' } },
        { description: { contains: 'Backend', mode: 'insensitive' } },
        ...shownEmployerMatches('Backend'),
      ]);
      expect(callArg.select).toBe(CANDIDATE_MANDATE_SELECT);
      expect(callArg.include).toBeUndefined();
    });

    it('projects only candidate-safe fields and ignores minReward filters in discoverJobs and getSavedJobs', async () => {
      prisma.mandate.findMany.mockResolvedValue([]);
      prisma.mandate.count.mockResolvedValue(0);
      prisma.savedJob.findMany.mockResolvedValue([]);
      prisma.candidateProfile.findUnique.mockResolvedValue({
        id: 'profile-uuid-1',
        emailHash: null,
        email: 'candidate@example.com',
      });

      await service.discoverJobs('profile-uuid-1', {
        minReward: 50000,
        page: 1,
        limit: 10,
      } as any);

      const discoverArg = prisma.mandate.findMany.mock.calls[0][0];
      expect(discoverArg.include).toBeUndefined();
      expect(discoverArg.select).toBe(CANDIDATE_MANDATE_SELECT);
      expect(discoverArg.where.referralRewardAmount).toBeUndefined();

      const exposed = Object.keys(discoverArg.select);
      for (const forbidden of [
        'referralRewardAmount',
        'referralRewardType',
        'ownershipPeriodDays',
        'participationType',
        'hiringManagerName',
        'hiringManagerTitle',
        'hiringManagerPhone',
        'teamDescription',
        'interviewProcess',
        '_count',
      ]) {
        expect(exposed).not.toContain(forbidden);
      }
      expect(discoverArg.select.organization).toEqual({ select: PUBLIC_ORG_SELECT });

      await service.getSavedJobs('profile-uuid-1');
      expect(prisma.savedJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            mandate: {
              select: CANDIDATE_MANDATE_SELECT,
            },
          },
        }),
      );
    });
  });

  describe('getMyApplications', () => {
    it('excludes pending, declined, and withdrawn referrals from active referrals', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      prisma.candidateApplication.findMany.mockResolvedValue([]);
      prisma.referral.findMany.mockResolvedValue([]);

      await service.getMyApplications('profile-uuid-1', true);

      expect(prisma.referral.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            candidateProfileId: { in: ['profile-uuid-1'] },
            status: {
              notIn: [
                'PENDING_CONSENT',
                'CONSENT_REQUESTED',
                'CANDIDATE_DECLINED',
                'WITHDRAWN',
              ],
            },
          },
        }),
      );
    });

    it('attaches released candidate offers and accepted joining links to matching applications and referrals', async () => {
      const expiry = new Date('2026-12-30T00:00:00Z');
      const joinDate = new Date('2026-12-30T00:00:00Z');
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      prisma.candidateApplication.findMany.mockResolvedValue([
        { id: 'app-direct-1', status: 'OFFER_EXTENDED' },
        { id: 'app-direct-2', status: 'SHORTLISTED' },
      ]);
      prisma.referral.findMany.mockResolvedValue([
        { id: 'ref-selected-1', status: 'HIRED' },
        { id: 'ref-draft-2', status: 'SELECTED' },
      ]);
      prisma.offer = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'offer-app-1',
            status: 'VIEWED',
            candidateToken: 'tok-app-1',
            expiresAt: expiry,
            acceptedAt: null,
            application: { id: 'app-direct-1', referralId: null },
            joining: {
              id: 'join-should-hide',
              status: 'PENDING',
              candidateToken: 'join-hidden-tok',
              joinDate,
            },
          },
          {
            id: 'offer-ref-1',
            status: 'ACCEPTED',
            candidateToken: 'tok-ref-1',
            expiresAt: expiry,
            acceptedAt: expiry,
            application: { id: 'app-linked-ref-1', referralId: 'ref-selected-1' },
            joining: {
              id: 'join-1',
              status: 'IN_PROGRESS',
              candidateToken: 'join-tok-1',
              joinDate,
            },
            bgvProfile: {
              id: 'bgv-1',
              status: 'CONSENT_PENDING',
              vendor: 'AUTHBRIDGE',
              consentToken: 'bgv-tok-1',
              consentedAt: null,
              retentionDays: 90,
            },
          },
        ]),
      };
      prisma.bgvProfile = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'bgv-1',
            status: 'CONSENT_PENDING',
            vendor: 'AUTHBRIDGE',
            consentToken: 'bgv-tok-1',
            consentedAt: null,
            retentionDays: 90,
            offerId: 'offer-ref-1',
            createdAt: joinDate,
            organization: { name: 'Neon Tech' },
            offer: {
              application: {
                mandate: { title: 'Senior Frontend Engineer' },
              },
            },
          },
        ]),
      };

      const res = await service.getMyApplications('profile-uuid-1', true);

      expect(prisma.offer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: ['SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'EXPIRED'] },
            OR: expect.arrayContaining([
              { application: { candidateProfileId: { in: ['profile-uuid-1'] } } },
              { application: { referralId: { in: ['ref-selected-1', 'ref-draft-2'] } } },
            ]),
          }),
        }),
      );
      expect(res.applications[0].offer).toEqual({
        id: 'offer-app-1',
        status: 'VIEWED',
        candidateToken: 'tok-app-1',
        expiresAt: expiry,
        acceptedAt: null,
        joining: null,
        bgv: null,
      });
      expect(res.applications[1].offer).toBeNull();
      expect(res.referrals[0].offer).toEqual({
        id: 'offer-ref-1',
        status: 'ACCEPTED',
        candidateToken: 'tok-ref-1',
        expiresAt: expiry,
        acceptedAt: expiry,
        joining: {
          id: 'join-1',
          status: 'IN_PROGRESS',
          candidateToken: 'join-tok-1',
          joinDate,
        },
        bgv: {
          id: 'bgv-1',
          status: 'CONSENT_PENDING',
          vendor: 'AUTHBRIDGE',
          consentToken: 'bgv-tok-1',
          consentedAt: null,
          retentionDays: 90,
        },
      });
      expect(res.referrals[1].offer).toBeNull();
      expect(res.bgvRequests).toEqual([
        {
          id: 'bgv-1',
          status: 'CONSENT_PENDING',
          vendor: 'AUTHBRIDGE',
          consentToken: 'bgv-tok-1',
          consentedAt: null,
          retentionDays: 90,
          offerId: 'offer-ref-1',
          company: 'Neon Tech',
          roleTitle: 'Senior Frontend Engineer',
          createdAt: joinDate,
        },
      ]);
    });
  });

  describe('respondToConsent', () => {
    it('emails recruiter on accept/decline and runs AI screening once on accept', async () => {
      const aiScreening = (service as any).aiScreening;
      const emailService = (service as any).emailService;

      prisma.candidateConsent.findUnique.mockResolvedValueOnce({
        id: 'con-1',
        referralId: 'ref-1',
        status: ConsentStatus.PENDING,
        expiresAt: new Date(Date.now() + 86_400_000),
        referral: {
          id: 'ref-1',
          recruiterId: 'rec-1',
          mandate: { id: 'mand-1', orgId: 'org-1', title: 'Fullstack Dev', referralRewardAmount: null },
          recruiter: { name: 'Bob Recruiter', email: 'bob@example.com', auth0Sub: 'auth0|rec-1' },
          candidateProfile: { name: 'Jane Doe' },
        },
      });
      prisma.candidateConsent.update.mockResolvedValue({
        id: 'con-1',
        status: ConsentStatus.ACCEPTED,
        ipAddress: '127.0.0.1',
        candidateProfileId: 'cand-1',
        consentToken: 'tok-accept',
      });

      const acceptResult = await service.respondToConsent('tok-accept', true, '127.0.0.1');

      expect(acceptResult).toEqual(
        expect.objectContaining({
          accepted: true,
          status: ConsentStatus.ACCEPTED,
        }),
      );
      expect((acceptResult as any).consent).toBeUndefined();

      expect(aiScreening.evaluateReferralFit).toHaveBeenCalledTimes(1);
      expect(emailService.sendReferralStatusUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          toEmail: 'bob@example.com',
          newStatus: 'Candidate Accepted Consent',
        }),
      );

      prisma.candidateConsent.findUnique.mockResolvedValueOnce({
        id: 'con-2',
        referralId: 'ref-2',
        status: ConsentStatus.PENDING,
        expiresAt: new Date(Date.now() + 86_400_000),
        referral: {
          id: 'ref-2',
          recruiterId: 'rec-1',
          mandate: { id: 'mand-1', orgId: 'org-1', title: 'Fullstack Dev', referralRewardAmount: null },
          recruiter: { name: 'Bob Recruiter', email: 'bob@example.com', auth0Sub: 'auth0|rec-1' },
          candidateProfile: { name: 'Jane Doe' },
        },
      });
      prisma.candidateConsent.update.mockResolvedValue({ id: 'con-2', status: ConsentStatus.DECLINED });

      await expect(service.respondToConsent('tok-decline', false, '127.0.0.1')).resolves.toBeDefined();

      expect(aiScreening.evaluateReferralFit).toHaveBeenCalledTimes(1);
      expect(emailService.sendReferralStatusUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          toEmail: 'bob@example.com',
          newStatus: 'Candidate Declined Consent',
        }),
      );
    });

    it('releases active ClaimScope ownership lock when candidate declines consent', async () => {
      prisma.claimScope = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
      prisma.candidateConsent.findUnique.mockResolvedValueOnce({
        id: 'con-decl',
        referralId: 'ref-decl',
        status: ConsentStatus.PENDING,
        expiresAt: new Date(Date.now() + 86_400_000),
        referral: {
          id: 'ref-decl',
          recruiterId: 'rec-1',
          mandate: { id: 'mand-1', orgId: 'org-1', title: 'Fullstack Dev', referralRewardAmount: null },
          recruiter: { name: 'Bob', email: 'bob@example.com', auth0Sub: null },
          candidateProfile: { name: 'Jane Doe' },
        },
      });
      prisma.candidateConsent.update.mockResolvedValue({ id: 'con-decl', status: ConsentStatus.DECLINED });

      await service.respondToConsent('tok-decl-lock', false, '127.0.0.1');

      expect(prisma.claimScope.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ referralId: 'ref-decl', status: 'ACTIVE' }),
          data: expect.objectContaining({ status: 'EXPIRED' }),
        }),
      );
    });
  });

  describe('updateResume & ClaimScope enforcement', () => {
    it('rejects arbitrary or cross-candidate S3 keys in updateResume and accepts candidate-scoped keys', async () => {
      await expect(
        service.updateResume('profile-uuid-1', 'offers/secret-offer.pdf'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateResume('profile-uuid-1', 'resumes/other-victim/cv.pdf'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.updateResume('profile-uuid-1', 'resumes/profile-uuid-1/../other-victim/cv.pdf'),
      ).rejects.toThrow(BadRequestException);

      prisma.candidateProfile.update.mockResolvedValue({ id: 'profile-uuid-1', resumeUrl: 'resumes/profile-uuid-1/123-cv.pdf' });
      await service.updateResume('profile-uuid-1', 'resumes/profile-uuid-1/123-cv.pdf');
      expect(prisma.candidateProfile.update).toHaveBeenCalledWith({
        where: { id: 'profile-uuid-1' },
        data: { resumeUrl: 'resumes/profile-uuid-1/123-cv.pdf' },
      });
    });

    it('blocks direct apply when candidate has an active recruiter referral ClaimScope', async () => {
      prisma.mandate.findUnique.mockResolvedValue({
        id: 'mandate-1',
        orgId: 'org-1',
        status: 'ACTIVE',
        acceptsDirectApply: true,
        applicationDeadline: null,
        organization: { name: 'Acme' },
      });
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);
      prisma.candidateApplication.findFirst.mockResolvedValue(null);
      prisma.claimScope = {
        findFirst: jest.fn().mockResolvedValue({
          status: 'ACTIVE',
          sourceType: 'RECRUITER_REFERRAL',
          ownershipExpiresAt: new Date(Date.now() + 86_400_000),
          referral: { status: 'ACTIVATED' },
        }),
      };

      await expect(
        service.applyDirectly('profile-uuid-1', 'mandate-1', {} as any, false),
      ).rejects.toThrow(/active talent scout referral/i);
    });
  });

  describe('Withdrawal, Resume Delete & Extended GDPR Erasure', () => {
    it('withdraws direct application and expires its direct ClaimScope', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue({ id: 'profile-uuid-1' });
      prisma.candidateApplication = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'app-direct-1',
          candidateProfileId: 'profile-uuid-1',
          mandateId: 'mand-1',
          referralId: null,
          status: 'ACTIVE',
          offer: null,
        }),
        update: jest.fn().mockResolvedValue({ id: 'app-direct-1', status: 'WITHDRAWN' }),
      };
      prisma.claimScope = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };

      const res = await service.withdrawDirectApplication('profile-uuid-1', 'app-direct-1');
      expect(res.status).toBe('WITHDRAWN');
      expect(prisma.candidateApplication.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'app-direct-1' },
          data: expect.objectContaining({ status: 'WITHDRAWN' }),
        }),
      );
      expect(prisma.claimScope.updateMany).toHaveBeenCalled();
    });

    it('withdraws accepted referral consent before an offer, cancels reward, and releases ClaimScope', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue({ id: 'profile-uuid-1' });
      prisma.referral = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ref-1',
          status: 'ACTIVATED',
          consent: { id: 'con-1' },
          mandate: { id: 'mand-1', orgId: 'org-1', title: 'Fullstack' },
          recruiter: { id: 'rec-1', email: 'bob@example.com', name: 'Bob', auth0Sub: 'auth0|rec-1' },
          candidateProfile: { name: 'Jane Doe' },
        }),
        update: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'WITHDRAWN' }),
      };
      prisma.candidateApplication = {
        findFirst: jest.fn().mockResolvedValue(null),
      };
      prisma.claimScope = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
      prisma.rewardTracking = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };

      await expect(service.withdrawReferralConsent('profile-uuid-1', 'ref-1')).rejects.toThrow(
        /verify your email/i,
      );
      expect(prisma.referral.update).not.toHaveBeenCalled();

      const res = await service.withdrawReferralConsent('profile-uuid-1', 'ref-1', true);
      expect(res.status).toBe('WITHDRAWN');
      expect(prisma.referral.update).toHaveBeenCalledWith({
        where: { id: 'ref-1' },
        data: { status: 'WITHDRAWN' },
      });
      expect(prisma.claimScope.updateMany).toHaveBeenCalled();
      expect(prisma.rewardTracking.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'CANCELLED' }),
        }),
      );
    });

    it('deletes candidate resume S3 key and clears resumeUrl on profile', async () => {
      const mockFileUpload: any = { deleteFile: jest.fn().mockResolvedValue(undefined) };
      (service as any).fileUpload = mockFileUpload;
      prisma.candidateProfile.findUnique.mockResolvedValue({
        id: 'profile-uuid-1',
        resumeUrl: 'resumes/profile-uuid-1/123-cv.pdf',
      });
      prisma.candidateProfile.update.mockResolvedValue({ id: 'profile-uuid-1', resumeUrl: null });

      const res = await service.deleteMyResume('profile-uuid-1');
      expect(res).toEqual({ success: true, resumeUrl: null });
      expect(mockFileUpload.deleteFile).toHaveBeenCalledWith('resumes/profile-uuid-1/123-cv.pdf');
      expect(prisma.candidateProfile.update).toHaveBeenCalledWith({
        where: { id: 'profile-uuid-1' },
        data: { resumeUrl: null, resumeSummary: null },
      });
    });

    it('keeps shared S3 resume object when a RecruiterProfile still references it', async () => {
      const mockFileUpload: any = { deleteFile: jest.fn().mockResolvedValue(undefined) };
      (service as any).fileUpload = mockFileUpload;
      prisma.recruiterProfile = {
        count: jest.fn().mockResolvedValue(1),
      };
      prisma.candidateProfile.findUnique.mockResolvedValue({
        id: 'profile-uuid-2',
        resumeUrl: 'resumes/recruiter-rec-1/shared-cv.pdf',
      });
      prisma.candidateProfile.update.mockResolvedValue({ id: 'profile-uuid-2', resumeUrl: null });

      const res = await service.deleteMyResume('profile-uuid-2');
      expect(res).toEqual({ success: true, resumeUrl: null });
      expect(prisma.recruiterProfile.count).toHaveBeenCalledWith({
        where: { resumeUrl: 'resumes/recruiter-rec-1/shared-cv.pdf' },
      });
      expect(mockFileUpload.deleteFile).not.toHaveBeenCalled();
    });

    it('scrubs External* records, legacy Candidate rows, and S3 resume in eraseCandidateData', async () => {
      const fileCleanup = { deleteFiles: jest.fn().mockResolvedValue(undefined) };
      (service as any).fileCleanup = fileCleanup;
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);
      prisma.candidateProfile.update.mockResolvedValue({ id: 'profile-uuid-1' });
      prisma.externalSavedJob = { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) };
      prisma.externalJobClick = { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) };
      prisma.externalJobMatch = { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) };
      prisma.candidate = {
        findMany: jest.fn(async ({ where }: any) =>
          // The second question is who else uses these files
          where.id?.notIn ? [] : ['cand-a', 'cand-b'].map((id) => ({ id, name: 'Jane Doe', resumeUrl: null })),
        ),
        update: jest.fn().mockResolvedValue({}),
      };
      prisma.candidateApplication.updateMany = jest.fn().mockResolvedValue({ count: 2 });
      prisma.claimScope = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };

      await service.eraseCandidateData('profile-uuid-1');

      expect(fileCleanup.deleteFiles).toHaveBeenCalledWith({
        keys: ['resumes/jane.pdf'],
        folders: ['resumes/profile-uuid-1/', 'resumes/cand-a/', 'resumes/cand-b/'],
        keep: [],
      });
      expect(prisma.externalSavedJob.deleteMany).toHaveBeenCalled();
      expect(prisma.externalJobClick.deleteMany).toHaveBeenCalled();
      expect(prisma.externalJobMatch.deleteMany).toHaveBeenCalled();
      // Two records in one company can't share an email, so each gets its own
      expect(prisma.candidate.update.mock.calls.map(([args]: any) => args)).toEqual(
        ['cand-a', 'cand-b'].map((id) => ({
          where: { id },
          data: {
            name: 'Deleted Candidate',
            email: `erased-${id}@deleted.questedge.local`,
            phone: null,
            resumeUrl: null,
            notes: null,
            currentRole: null,
            currentCompany: null,
            experienceYears: null,
            education: null,
            expectedCtc: null,
            noticePeriodDays: null,
          },
        })),
      );
      expect(prisma.candidateApplication.updateMany).toHaveBeenCalledWith({
        where: { candidateId: { in: ['cand-a', 'cand-b'] } },
        data: {
          guestResumeUrl: null,
          guestConfirmTokenHash: null,
          guestConfirmExpiresAt: null,
          guestConfirmProfileId: null,
        },
      });
    });

    it('blocks unverified email relink on both sub+email conflict merge and P2002 create collision', async () => {
      prisma.candidateProfile.delete = jest.fn();
      prisma.candidateProfile.findFirst = jest.fn();
      prisma.user.findUnique = jest.fn().mockResolvedValue(null);
      prisma.candidateProfile.findUnique
        .mockResolvedValueOnce({
          id: 'cand-attacker',
          auth0Sub: 'auth0|attacker',
          email: 'attacker@test.com',
        })
        .mockResolvedValueOnce({
          id: 'cand-victim',
          auth0Sub: 'auth0|victim',
          email: 'victim@test.com',
        });

      await expect(
        service.upsertProfile(
          'auth0|attacker',
          'victim@test.com',
          { name: 'Attacker' } as any,
          false,
        ),
      ).rejects.toThrow(/different account/i);
      expect(prisma.candidateProfile.delete).not.toHaveBeenCalled();

      prisma.candidateProfile.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);
      prisma.candidateProfile.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'cand-victim-p2002',
          auth0Sub: 'auth0|victim',
          email: 'victim@test.com',
        });
      prisma.candidateProfile.create.mockRejectedValueOnce({ code: 'P2002' });

      await expect(
        service.upsertProfile(
          'auth0|attacker-2',
          'victim@test.com',
          { name: 'Attacker 2' } as any,
          false,
        ),
      ).rejects.toThrow(/different account/i);
    });

    it('blocks unverified callers from claiming or reading an unclaimed referral stub (auth0Sub=null)', async () => {
      prisma.user.findUnique = jest.fn().mockResolvedValue(null);
      prisma.candidateProfile.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'cand-stub-1',
          auth0Sub: null,
          email: 'referred@test.com',
        });

      await expect(
        service.upsertProfile(
          'auth0|impersonator',
          'referred@test.com',
          { name: 'Impersonator' } as any,
          false,
        ),
      ).rejects.toThrow(/different account/i);

      prisma.candidateProfile.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.getMyProfile('auth0|impersonator', 'referred@test.com', false),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('re-apply, expired claim release, and consent hardening', () => {
    it('allows re-applying after WITHDRAWN and releases expired 7-day PENDING_CONSENT claims on applyDirectly', async () => {
      prisma.mandate.findUnique.mockResolvedValue({
        id: 'mandate-1',
        orgId: 'org-1',
        title: 'Backend Engineer',
        status: 'ACTIVE',
        acceptsDirectApply: true,
        applicationDeadline: null,
        ownershipPeriodDays: 90,
        organization: { name: 'Acme Corp' },
      });
      prisma.candidateProfile.findUnique.mockResolvedValue(mockProfile);
      prisma.candidateApplication.findFirst.mockResolvedValue(null);
      // The application they withdrew is still there, so it starts again
      const earlier = { id: 'app-reapply-1', mandateId: 'mandate-1', status: 'ACTIVE' };
      prisma.candidateApplication.updateMany.mockResolvedValue({ count: 1 });
      prisma.candidateApplication.findUniqueOrThrow.mockResolvedValue(earlier);
      prisma.claimScope = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'claim-1',
          status: 'ACTIVE',
          sourceType: 'RECRUITER_REFERRAL',
          ownershipExpiresAt: new Date(Date.now() + 86_400_000),
          referral: {
            id: 'ref-exp-1',
            status: 'PENDING_CONSENT',
            consent: {
              id: 'consent-exp-1',
              status: 'PENDING',
              expiresAt: new Date(Date.now() - 60_000),
            },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        upsert: jest.fn().mockResolvedValue({ id: 'claim-1' }),
      };
      prisma.candidate = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'legacy-cand-1',
          resumeUrl: 'resumes/jane.pdf',
          source: 'DIRECT',
          currentRole: 'Lead Dev',
          currentCompany: 'Tech Corp',
          experienceYears: 7.5,
        }),
        update: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({
            id: 'legacy-cand-1',
            resumeUrl: 'resumes/jane.pdf',
            ...data,
          }),
        ),
      };
      prisma.hiringPlan = { findFirst: jest.fn().mockResolvedValue({ id: 'hp-1' }) };
      prisma.pipelineStage = { findFirst: jest.fn().mockResolvedValue({ id: 'stage-1' }) };
      prisma.referral.updateMany = jest.fn().mockResolvedValue({ count: 1 });

      const result = await service.applyDirectly(
        'profile-uuid-1',
        'mandate-1',
        { coverLetter: 'Excited to apply again' },
        false,
        true,
      );

      expect(result.id).toBe('app-reapply-1');
      expect(prisma.candidateApplication.create).not.toHaveBeenCalled();
      expect(prisma.candidateApplication.updateMany).toHaveBeenCalledWith({
        where: { candidateId: 'legacy-cand-1', hiringPlanId: 'hp-1', status: 'WITHDRAWN' },
        data: expect.objectContaining({
          status: 'ACTIVE',
          coverLetter: 'Excited to apply again',
          currentStageId: 'stage-1',
        }),
      });
      expect(prisma.candidateApplication.findFirst).toHaveBeenCalledWith({
        where: {
          candidateProfileId: 'profile-uuid-1',
          mandateId: 'mandate-1',
          status: { not: 'WITHDRAWN' },
        },
      });
      expect(prisma.candidateConsent.updateMany).toHaveBeenCalledWith({
        where: { id: 'consent-exp-1', status: ConsentStatus.PENDING },
        data: { status: ConsentStatus.EXPIRED },
      });
      expect(prisma.referral.updateMany).toHaveBeenCalledWith({
        where: { id: 'ref-exp-1', status: 'PENDING_CONSENT' },
        data: { status: 'WITHDRAWN' },
      });
    });

    it('blocks consent acceptance on closed mandates and upserts RewardTracking to avoid P2002 collisions', async () => {
      prisma.candidateConsent.findUnique.mockResolvedValueOnce({
        id: 'consent-closed',
        status: ConsentStatus.PENDING,
        expiresAt: new Date(Date.now() + 86_400_000),
        referralId: 'ref-closed',
        referral: {
          mandate: { id: 'm-closed', status: 'CLOSED', applicationDeadline: null },
        },
      });

      await expect(
        service.respondToConsent('tok-closed', true, '127.0.0.1'),
      ).rejects.toThrow(BadRequestException);

      prisma.rewardTracking.upsert = jest.fn().mockResolvedValue({ id: 'rew-1' });
      prisma.candidateConsent.findUnique.mockResolvedValueOnce({
        id: 'consent-ok',
        status: ConsentStatus.PENDING,
        expiresAt: new Date(Date.now() + 86_400_000),
        referralId: 'ref-reaccept',
        referral: {
          id: 'ref-reaccept',
          recruiterId: 'rec-1',
          mandate: {
            id: 'm-active',
            orgId: 'org-1',
            title: 'Staff Engineer',
            status: 'ACTIVE',
            applicationDeadline: null,
            referralRewardAmount: 50000,
            referralRewardType: 'FIXED',
            currency: 'INR',
          },
          recruiter: { id: 'rec-1', name: 'Bob', email: 'bob@example.com' },
          candidateProfile: { id: 'profile-uuid-1', name: 'Jane Doe' },
        },
      });
      prisma.candidateConsent.update.mockResolvedValue({ id: 'consent-ok', status: ConsentStatus.ACCEPTED });
      prisma.referral.update.mockResolvedValue({ id: 'ref-reaccept', status: 'CANDIDATE_ACCEPTED' });

      await service.respondToConsent('tok-ok', true, '127.0.0.1');

      expect(prisma.rewardTracking.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { referralId: 'ref-reaccept' },
          create: expect.objectContaining({ referralId: 'ref-reaccept', status: 'POTENTIAL' }),
        }),
      );
    });

    it('projects candidate-safe mandate fields without referral rewards in getPendingConsents and previewConsent selects', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue({
        id: 'profile-uuid-1',
        emailHash: null,
        email: 'candidate@example.com',
      });
      prisma.candidateConsent.findMany = jest.fn().mockResolvedValue([]);
      await service.getPendingConsents('profile-uuid-1', true);

      const pendingCall = (prisma.candidateConsent.findMany as jest.Mock).mock.calls[0][0];
      const pendingMandateSelect = pendingCall.select.referral.select.mandate.select;
      expect(pendingMandateSelect).toBe(CANDIDATE_MANDATE_SELECT);
      expect(pendingMandateSelect.referralRewardAmount).toBeUndefined();
      expect(pendingMandateSelect.referralRewardType).toBeUndefined();
      expect(pendingMandateSelect.currency).toBe(true);

      prisma.candidateConsent.findUnique.mockResolvedValueOnce({
        id: 'c-prev-1',
        expiresAt: new Date(Date.now() + 86_400_000),
      });
      await service.previewConsent('tok-prev-1');

      const previewCall = prisma.candidateConsent.findUnique.mock.calls[0][0];
      const previewMandateSelect = previewCall.select.referral.select.mandate.select;
      expect(previewMandateSelect).toBe(CANDIDATE_MANDATE_SELECT);
      expect(previewMandateSelect.referralRewardAmount).toBeUndefined();
      expect(previewMandateSelect.referralRewardType).toBeUndefined();
      expect(previewMandateSelect.currency).toBe(true);
    });

    it('scrubs _cachedResumeText and _cachedResumeSource from resumeRankingResult on resume deletion and GDPR erasure', async () => {
      const updatedRows: any[] = [];
      prisma.candidateProfile.findUnique.mockResolvedValue({
        ...mockProfile,
        id: 'profile-uuid-1',
      });
      prisma.candidateProfile.update = jest.fn().mockResolvedValue({ ...mockProfile });
      prisma.recruiterProfile = prismaTable([]);
      prisma.resumeRankingResult = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'rank-row-1',
            scoreBreakdown: {
              skillsMatch: {
                score: 30,
                maxScore: 35,
                comment: 'Jane built JaneCorp dashboard',
                evidence: ['Built JaneCorp React portal'],
              },
              knockoutChecks: [
                { rule: 'workAuthorization', status: 'PASS', reason: 'Authorized US Citizen in Austin' },
              ],
              disqualificationReason: 'Manual note for Jane Doe',
              verificationFlags: ['Confirm Jane Doe notice period'],
              _cachedResumeText: 'Confidential full resume text of Jane Doe',
              _cachedResumeSource: 'resumes/jane.pdf',
            },
          },
        ]),
        update: jest.fn().mockImplementation(async (args: any) => {
          updatedRows.push(args);
          return args;
        }),
      };

      const mockDeleteFile = jest.fn().mockResolvedValue(undefined);
      (service as any).fileUpload = { deleteFile: mockDeleteFile };
      prisma.candidateProfile.findMany = jest
        .fn()
        .mockResolvedValue([
          { id: 'dup-profile-2', resumeUrl: 'resumes/dup-profile-2/old-cv.pdf' },
        ]);
      prisma.candidateProfile.updateMany = jest.fn().mockResolvedValue({ count: 1 });

      await service.deleteMyResume('profile-uuid-1');
      expect(mockDeleteFile).toHaveBeenCalledWith('resumes/dup-profile-2/old-cv.pdf');
      expect(prisma.candidateProfile.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['dup-profile-2'] } },
        data: { resumeUrl: null, resumeSummary: null },
      });
      expect(updatedRows).toHaveLength(1);
      expect(updatedRows[0].data.scoreBreakdown._cachedResumeText).toBeUndefined();
      expect(updatedRows[0].data.scoreBreakdown._cachedResumeSource).toBeUndefined();
      expect(updatedRows[0].data.scoreBreakdown.skillsMatch.evidence).toEqual([
        'Built JaneCorp React portal',
      ]);

      // Now test GDPR/DPDP erasure anonymizing candidateName + clearing narrative PII & cached CV text
      updatedRows.length = 0;
      prisma.candidateProfile.findUnique.mockResolvedValue({ ...mockProfile, id: 'profile-uuid-1' });
      prisma.candidateProfile.findMany = jest.fn().mockResolvedValue([]);
      prisma.referral.findMany = jest.fn().mockResolvedValue([{ id: 'ref-1' }]);
      prisma.savedJob = { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) };
      prisma.candidateConsent.updateMany = jest.fn().mockResolvedValue({ count: 0 });
      prisma.$transaction = jest.fn().mockResolvedValue([]);

      await service.eraseCandidateData('profile-uuid-1');
      expect(updatedRows).toHaveLength(1);
      expect(updatedRows[0].data.candidateName).toBe('Deleted Candidate');
      expect(updatedRows[0].data.strengths).toEqual([]);
      expect(updatedRows[0].data.gaps).toEqual([]);
      expect(updatedRows[0].data.standoutFactors).toEqual([]);
      expect(updatedRows[0].data.comparisonNote).toBeNull();
      expect(updatedRows[0].data.recommendation).toBeNull();
      expect(updatedRows[0].data.scoreBreakdown._cachedResumeText).toBeUndefined();
      expect(updatedRows[0].data.scoreBreakdown._cachedResumeSource).toBeUndefined();
      expect(updatedRows[0].data.scoreBreakdown.skillsMatch.evidence).toEqual([]);
      expect(updatedRows[0].data.scoreBreakdown.skillsMatch.comment).toBe('');
      expect(updatedRows[0].data.scoreBreakdown.disqualificationReason).toBeNull();
      expect(updatedRows[0].data.scoreBreakdown.verificationFlags).toEqual([]);
      expect(updatedRows[0].data.scoreBreakdown.knockoutChecks[0].reason).toBe('');
      const txUpdateArgs = prisma.candidateProfile.update.mock.calls.find(
        (c: any) => c[0]?.data?.resumeSummary === null,
      );
      expect(txUpdateArgs).toBeDefined();

      // Strict erasure mode must log and reject if duplicate-profile lookup fails
      const warnSpy = jest.spyOn((service as any).logger, 'warn');
      prisma.candidateProfile.findUnique.mockResolvedValueOnce({ ...mockProfile, id: 'profile-uuid-1' });
      prisma.candidateProfile.findMany.mockRejectedValueOnce(new Error('DB lookup timeout'));
      await expect(service.eraseCandidateData('profile-uuid-1')).rejects.toThrow(
        'DB lookup timeout',
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Duplicate profile lookup failed'),
      );

      // Scrub errors should log warnings instead of throwing or staying silent
      prisma.resumeRankingResult.findMany.mockRejectedValueOnce(new Error('DB busy'));
      await expect(
        (service as any).scrubCachedResumeFromRankings(['profile-uuid-1'], true),
      ).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to scrub cached resume texts from rankings'),
      );
    });
  });

  describe('linkGuestApplicationsForVerifiedProfile', () => {
    it('links only verified Guest Apply applications and skips manual HR intake rows', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue({
        id: 'profile-guest-1',
        email: 'arjun@example.com',
      });
      const mixedApps = [
        {
          id: 'app-guest-linkedin',
          mandateId: 'm-1',
          hiringPlanId: 'hp-1',
          candidate: {
            notes: '[Attribution:m-1] Source: linkedin | Medium: social | Campaign: job_share',
          },
        },
        {
          id: 'app-manual-intake',
          mandateId: 'm-2',
          hiringPlanId: 'hp-2',
          candidate: {
            notes:
              '[Attribution:m-2] Source: linkedin_easy_apply | Medium: manual_intake | Campaign: mandate_kanban',
          },
        },
      ];
      prisma.candidateApplication.findMany = jest
        .fn()
        // 1st call: getMyApplications(false) list query (no link lookup)
        .mockResolvedValueOnce([])
        // 2nd call: getMyApplications(true) link lookup
        .mockResolvedValueOnce(mixedApps)
        // 3rd call: getMyApplications(true) list query
        .mockResolvedValueOnce([]);
      prisma.candidateApplication.updateMany = jest.fn().mockResolvedValue({ count: 1 });
      prisma.referral.findMany.mockResolvedValue([]);

      // Unverified session must NOT claim anything
      await service.getMyApplications('profile-guest-1', false);
      expect(prisma.candidateApplication.updateMany).not.toHaveBeenCalled();

      // Verified session claims only Guest Apply row, never manual HR intake
      await service.getMyApplications('profile-guest-1', true);
      expect(prisma.candidateApplication.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['app-guest-linkedin'] },
          candidateProfileId: null,
          referralId: null,
        },
        data: { candidateProfileId: 'profile-guest-1', guestConfirmedAt: expect.any(Date) },
      });
      // Applications waiting for their emailed link are left for the link to add
      expect(prisma.candidateApplication.findMany.mock.calls[1][0].where).toMatchObject({
        candidateProfileId: null,
        guestConfirmTokenHash: null,
      });
    });
  });
});
