import { Test, TestingModule } from '@nestjs/testing';
import { CandidatePortalService } from './candidate-portal.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConsentStatus } from '@prisma/client';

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
    prisma = {
      mandate: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      candidateApplication: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
      },
      referral: {
        findMany: jest.fn(),
        update: jest.fn(),
      },
      candidateProfile: {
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
      $transaction: jest.fn(async (actions: any[]) => Promise.all(actions)),
    };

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

      const result = await service.exportCandidateData('profile-uuid-1');
      expect(result).toBeDefined();
      expect(result.compliance).toBe('GDPR_ARTICLE_20_AND_DPDP_SECTION_11');
      expect(result.dataSubject.email).toBe('candidate@example.com');
      expect(result.dataSubject.name).toBe('Jane Doe');
      expect(result.applications).toHaveLength(1);
      expect(result.referrals).toHaveLength(1);
      expect(result.consents).toHaveLength(1);
      expect(result.savedJobs).toHaveLength(1);
    });
  });

  describe('eraseCandidateData (P2-12)', () => {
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
        where: { candidateProfileId: 'profile-uuid-1' },
      });
      expect(prisma.candidateConsent.updateMany).toHaveBeenCalledWith({
        where: {
          candidateProfileId: 'profile-uuid-1',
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
        applicationDeadline: new Date(Date.now() - 60_000),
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
      ]);
    });
  });

  describe('getMyApplications', () => {
    it('excludes pending, declined, and withdrawn referrals from active referrals', async () => {
      prisma.candidateProfile.findUnique.mockResolvedValue(null);
      prisma.candidateApplication.findMany.mockResolvedValue([]);
      prisma.referral.findMany.mockResolvedValue([]);

      await service.getMyApplications('profile-uuid-1');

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
      prisma.candidateConsent.update.mockResolvedValue({ id: 'con-1', status: ConsentStatus.ACCEPTED });

      await service.respondToConsent('tok-accept', true, '127.0.0.1');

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

      await service.respondToConsent('tok-decline', false, '127.0.0.1');

      expect(aiScreening.evaluateReferralFit).toHaveBeenCalledTimes(1);
      expect(emailService.sendReferralStatusUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          toEmail: 'bob@example.com',
          newStatus: 'Candidate Declined Consent',
        }),
      );
    });
  });
});
