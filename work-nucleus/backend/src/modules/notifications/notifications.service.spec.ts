import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from './notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prisma: any;
  let emailService: any;

  beforeEach(async () => {
    prisma = {
      notification: {
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'notif-1', ...data })),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'notif-1',
            userId: 'user-uuid-1',
            orgId: 'org-uuid-1',
            type: 'REFERRAL_SUBMITTED',
            title: 'New Referral',
            body: 'John was referred',
            read: false,
            createdAt: new Date(),
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'user-uuid-1', email: 'user@example.com' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'user-uuid-1', email: 'admin@example.com' }]),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      claimScope: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      candidateConsent: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      candidateProfile: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      candidateApplication: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      assessmentAttempt: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      mandate: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      mandateParticipation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      videoInterview: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      bgvProfile: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      rewardTracking: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      hireBypassFlag: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      notificationReadState: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
      },
      // There is no database here, so counts come from the list unless a test says otherwise
      $queryRaw: jest.fn().mockRejectedValue(new Error('no database')),
    };

    emailService = {
      sendNotificationEmail: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: EmailService, useValue: emailService },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create notification row and send email for valid company user', async () => {
      const result = await service.create({
        userId: 'user-uuid-1',
        orgId: 'org-uuid-1',
        type: 'REFERRAL_SUBMITTED',
        title: 'New Candidate',
        body: 'Candidate referred',
      });

      expect(prisma.notification.create).toHaveBeenCalled();
      expect(emailService.sendNotificationEmail).toHaveBeenCalledWith(
        'user@example.com',
        'New Candidate',
        'Candidate referred',
        undefined,
      );
      expect(result.title).toBe('New Candidate');
    });

    it('should not fail if user is not in users table (principal-agnostic safety)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const result = await service.create({
        userId: 'candidate-profile-uuid',
        orgId: 'org-uuid-1',
        type: 'CONSENT_REQUESTED',
        title: 'Consent Needed',
        body: 'Please review',
        toEmail: 'candidate@example.com',
      });

      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(emailService.sendNotificationEmail).toHaveBeenCalledWith(
        'candidate@example.com',
        'Consent Needed',
        'Please review',
        undefined,
      );
      expect(result).toBeDefined();
    });
  });

  describe('findAll', () => {
    it('should query notification table for company users with category filtering', async () => {
      const user = { id: 'user-uuid-1', orgId: 'org-uuid-1', userType: 'COMPANY_USER' };
      const res = await service.findAll(user, { page: 1, limit: 10, type: 'REFERRAL' });

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ userId: 'user-uuid-1', orgId: 'org-uuid-1' }),
        }),
      );
      expect(res.data).toHaveLength(1);
      expect(res.meta.total).toBe(1);
      expect(res.meta.unreadCount).toBe(1);
    });

    it('should query live marketplace events for recruiters', async () => {
      prisma.referral.findMany.mockResolvedValue([
        {
          id: 'ref-1',
          status: 'ACTIVATED',
          mandate: { id: 'm-1', title: 'Tech Lead', organization: { name: 'Acme' } },
          candidateProfile: { name: 'Rohan' },
          updatedAt: new Date(),
        },
      ]);

      const recruiter = { id: 'recruiter-uuid-1', userType: 'RECRUITER' };
      const res = await service.findAll(recruiter, { page: 1, limit: 10 });

      expect(prisma.referral.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { recruiterId: 'recruiter-uuid-1' } }),
      );
      expect(res.data).toHaveLength(1);
      expect(res.data[0].title).toContain('Candidate Consented: Rohan');
    });

    it('should include referral progressions, selections, rewards, mandates, and self-apply decisions for recruiters', async () => {
      const t1 = new Date('2026-11-28T09:00:00Z');
      const t2 = new Date('2026-11-28T10:00:00Z');
      const t3 = new Date('2026-11-28T11:00:00Z');
      const t4 = new Date('2026-11-28T12:00:00Z');

      prisma.candidateProfile.findMany.mockResolvedValue([
        { id: 'cp-rec-1', email: 'recruiter@example.com' },
      ]);
      prisma.referral.findMany.mockResolvedValue([
        {
          id: 'ref-sel-1',
          status: 'SELECTED',
          activatedAt: t1,
          updatedAt: t3,
          mandate: { id: 'm-1', title: 'Senior Full Stack Developer', organization: { name: 'roboto' } },
          candidateProfile: { name: 'Ayush Prakash' },
          reward: { id: 'rew-1', status: 'PAID', rewardAmount: 25000, updatedAt: t4 },
          consent: { status: 'ACCEPTED', respondedAt: t1 },
        },
      ]);
      prisma.mandateParticipation.findMany.mockResolvedValue([
        {
          id: 'part-1',
          mandateId: 'm-1',
          joinedAt: t1,
          mandate: { id: 'm-1', title: 'Senior Full Stack Developer', organization: { name: 'roboto' } },
        },
      ]);
      prisma.candidateApplication.findMany.mockImplementation(
        ({ where }: { where?: any } = {}) => {
          if (where?.referralId) {
            return Promise.resolve([
              {
                id: 'ref-app-1',
                referralId: 'ref-sel-1',
                completedAt: t3,
                stageHistory: [
                  { id: 'rh-1', enteredAt: t1, stage: { id: 's-src', name: 'Sourced', stageOrder: 1 } },
                  { id: 'rh-2', enteredAt: t2, stage: { id: 's-scr', name: 'Screening', stageOrder: 2 } },
                ],
                decision: { id: 'dec-sel-1', decision: 'SELECTED', createdAt: t3 },
              },
            ]);
          }
          return Promise.resolve([
            {
              id: 'self-app-1',
              referralId: null,
              status: 'REJECTED',
              appliedAt: t1,
              stageEnteredAt: t3,
              completedAt: t3,
              mandate: { id: 'm-1', title: 'Senior Full Stack Developer', organization: { name: 'roboto' } },
              hiringPlan: null,
              candidate: { id: 'cand-self', bgvProfiles: [] },
              currentStage: { id: 's-int', name: 'Interview', stageType: 'HR', stageOrder: 4 },
              stageHistory: [
                { id: 'sh-1', enteredAt: t1, stage: { id: 's-src', name: 'Sourced', stageOrder: 1 } },
                { id: 'sh-2', enteredAt: t2, stage: { id: 's-int', name: 'Interview', stageOrder: 4 } },
              ],
              decision: { id: 'dec-rej-1', decision: 'REJECTED', createdAt: t3 },
              offer: null,
            },
          ]);
        },
      );

      const recruiter = {
        id: 'recruiter-uuid-1',
        auth0Sub: 'google-oauth2|rec1',
        email: 'recruiter@example.com',
        userType: 'RECRUITER',
      };

      const res = await service.findAll(recruiter, { page: 1, limit: 20 });
      const titles = res.data.map((n) => n.title);

      expect(titles).toContain('Candidate Consented: Ayush Prakash');
      expect(titles).toContain('Referral Moved to Screening: Ayush Prakash');
      expect(titles).toContain('Referral Selected: Ayush Prakash');
      expect(titles).toContain('Reward PAID: ₹25,000');
      expect(titles).toContain('Joined Mandate: Senior Full Stack Developer');
      expect(titles).toContain('Moved to Interview: Senior Full Stack Developer');
      expect(titles).toContain('Application Update: Senior Full Stack Developer');

      const selfDecision = res.data.find((n) => n.id.includes('rec-self-decision'));
      expect(selfDecision?.actionUrl).toBe('/recruiter/applications');

      const mandateTab = await service.findAll(recruiter, {
        page: 1,
        limit: 20,
        type: 'MANDATES',
      });
      expect(mandateTab.data.some((n) => n.type === 'PIPELINE')).toBe(true);
      expect(mandateTab.data.some((n) => n.type === 'DECISION')).toBe(true);
      expect(mandateTab.data.some((n) => n.type === 'MANDATE')).toBe(true);
    });

    it('should build stage progression, decision, offer, joining, assessment, and consent notifications for candidates', async () => {
      const t1 = new Date('2026-11-28T09:00:00Z');
      const t2 = new Date('2026-11-28T10:00:00Z');
      const t3 = new Date('2026-11-28T11:00:00Z');
      const t4 = new Date('2026-11-28T12:00:00Z');
      const t5 = new Date('2026-11-28T13:00:00Z');

      prisma.candidateProfile.findMany.mockResolvedValue([
        { id: 'cand-profile-1', email: 'ayush@example.com' },
      ]);
      prisma.candidateConsent.findMany.mockResolvedValue([
        {
          id: 'consent-1',
          referralId: 'ref-1',
          status: 'ACCEPTED',
          requestedAt: t1,
          respondedAt: t1,
          referral: {
            mandate: {
              title: 'Senior Full Stack Developer',
              organization: { name: 'roboto' },
            },
            recruiter: { name: 'Recruiter One' },
          },
        },
      ]);
      prisma.candidateApplication.findMany.mockResolvedValue([
        {
          id: 'app-1',
          referralId: 'ref-1',
          status: 'SELECTED',
          appliedAt: t1,
          stageEnteredAt: t3,
          completedAt: t3,
          mandate: {
            id: 'mandate-1',
            title: 'Senior Full Stack Developer',
            organization: { name: 'roboto' },
          },
          hiringPlan: null,
          candidate: { id: 'cand-1', bgvProfiles: [] },
          currentStage: { id: 's-2', name: 'Interview', stageType: 'HR', stageOrder: 4 },
          stageHistory: [
            {
              id: 'h-1',
              enteredAt: t1,
              stage: { id: 's-1', name: 'Sourced', stageType: 'SCREENING', stageOrder: 1 },
            },
            {
              id: 'h-2',
              enteredAt: t2,
              stage: { id: 's-2', name: 'Interview', stageType: 'HR', stageOrder: 4 },
            },
          ],
          decision: {
            id: 'dec-1',
            decision: 'SELECTED',
            offerDesignation: 'Senior Full Stack Developer',
            createdAt: t3,
          },
          offer: {
            id: 'offer-1',
            status: 'SENT',
            candidateToken: 'offer-tok-1',
            createdAt: t4,
            updatedAt: t4,
            joining: {
              id: 'join-1',
              status: 'IN_PROGRESS',
              candidateToken: 'join-tok-1',
              createdAt: t5,
              updatedAt: t5,
            },
            bgvProfile: {
              id: 'bgv-1',
              status: 'CONSENT_PENDING',
              consentToken: 'bgv-tok-1',
              createdAt: t5,
              updatedAt: t5,
            },
          },
        },
      ]);
      prisma.assessmentAttempt.findMany.mockResolvedValue([
        {
          id: 'attempt-1',
          status: 'NOT_STARTED',
          accessToken: 'assess-tok-1',
          createdAt: t2,
          assessment: { id: 'a-1', title: 'System Design Screen', type: 'TECHNICAL' },
        },
      ]);

      const candidate = {
        id: 'cand-profile-1',
        email: 'ayush@example.com',
        emailVerified: true,
        userType: 'CANDIDATE',
      };

      const allRes = await service.findAll(candidate, { page: 1, limit: 20 });
      const titles = allRes.data.map((n) => n.title);
      expect(titles).toContain('Referral Accepted: Senior Full Stack Developer');
      expect(titles).toContain('Moved to Interview: Senior Full Stack Developer');
      expect(titles).toContain('Selected for Senior Full Stack Developer!');
      expect(titles).toContain('Offer Letter Ready: Senior Full Stack Developer');
      expect(titles).toContain('Joining Checklist Ready: Senior Full Stack Developer');
      expect(titles).toContain('Background Verification Consent Needed: Senior Full Stack Developer');
      expect(titles).toContain('Assessment Assigned: System Design Screen');

      const pipelineRes = await service.findAll(candidate, {
        page: 1,
        limit: 20,
        type: 'MANDATES',
      });
      expect(pipelineRes.data.some((n) => n.type === 'PIPELINE')).toBe(true);
      expect(pipelineRes.data.some((n) => n.type === 'DECISION')).toBe(true);
      expect(pipelineRes.data.some((n) => n.type === 'OFFER')).toBe(true);

      const refRes = await service.findAll(candidate, {
        page: 1,
        limit: 20,
        type: 'REFERRALS',
      });
      expect(refRes.data).toHaveLength(1);
      expect(refRes.data[0].type).toBe('REFERRAL');

      // The same account before it confirms its email: no link that only the owner may open
      for (const emailVerified of [false, undefined]) {
        const { data } = await service.findAll({ ...candidate, emailVerified }, { page: 1, limit: 20 });
        expect(JSON.stringify(data)).not.toMatch(/tok-1/);
        expect(data.map((n) => n.type)).not.toContain('OFFER');
      }
    });

    it('should synthesize comprehensive deduplicated notifications across referrals, pipeline, offers, BGV, assessments, and rewards for company admins', async () => {
      const t1 = new Date('2026-11-27T16:38:00Z');
      const t2 = new Date('2026-11-27T16:39:00Z');
      const t3 = new Date('2026-11-28T09:00:00Z');
      const t4 = new Date('2026-11-28T11:00:00Z');
      const t5 = new Date('2026-11-28T13:00:00Z');

      // Overlapping legacy referral DB rows + standalone confirmation alert
      prisma.notification.findMany.mockResolvedValue([
        {
          id: 'legacy-1',
          type: 'REFERRAL_SUBMITTED',
          title: 'New Candidate Referral',
          body: 'Ayush Prakash referred Ayush Prakash',
          read: false,
          entityType: 'REFERRAL',
          entityId: 'ref-1',
          actionUrl: '/mandates/m-1/referrals',
          createdAt: t1,
        },
        {
          id: 'legacy-2',
          type: 'NEW_REFERRAL',
          title: 'New Candidate Referral!',
          body: 'AI Scoring is in progress.',
          read: false,
          entityType: 'REFERRAL',
          entityId: 'ref-1',
          actionUrl: '/mandates/m-1',
          createdAt: t2,
        },
        {
          id: 'custom-check-1',
          type: 'HIRE_CONFIRMATION_REQUEST',
          title: 'Candidate Status Update Required',
          body: 'Please confirm hiring status.',
          read: false,
          entityType: 'REFERRAL',
          entityId: 'ref-other',
          actionUrl: '/mandates/m-1/referrals',
          createdAt: t3,
        },
      ]);

      prisma.referral.findMany.mockResolvedValue([
        {
          id: 'ref-1',
          mandateId: 'm-1',
          status: 'ACTIVATED',
          aiMatchScore: 91,
          activatedAt: t2,
          createdAt: t1,
          updatedAt: t2,
          mandate: { id: 'm-1', title: 'Senior Full Stack Developer' },
          recruiter: { name: 'Riya' },
          candidateProfile: { name: 'Ayush Prakash' },
          consent: { status: 'ACCEPTED', respondedAt: t2 },
        },
      ]);
      prisma.mandate.findMany.mockResolvedValue([
        {
          id: 'm-1',
          title: 'Senior Full Stack Developer',
          status: 'ACTIVE',
          numberOfOpenings: 2,
          referralRewardAmount: 25000,
          publishedAt: t1,
          createdAt: t1,
          updatedAt: t1,
        },
      ]);
      prisma.mandateParticipation.findMany.mockResolvedValue([
        {
          id: 'part-1',
          mandateId: 'm-1',
          joinedAt: t1,
          mandate: { id: 'm-1', title: 'Senior Full Stack Developer' },
          recruiter: { name: 'Riya' },
        },
      ]);
      prisma.candidateApplication.findMany.mockResolvedValue([
        {
          id: 'app-direct-1',
          candidateId: 'cand-1',
          mandateId: 'm-1',
          referralId: null,
          status: 'SELECTED',
          appliedAt: t2,
          stageEnteredAt: t4,
          completedAt: t4,
          aiMatchScore: 88,
          candidate: { id: 'cand-1', name: 'Kabir Mehta' },
          mandate: { id: 'm-1', title: 'Senior Full Stack Developer' },
          hiringPlan: null,
          feedbacks: [
            {
              id: 'fb-1',
              overallRating: 5,
              recommendation: 'STRONG_YES',
              submittedAt: t3,
              updatedAt: t3,
              stage: { name: 'Technical' },
              interviewer: { name: 'Ananya' },
            },
          ],
          decision: {
            id: 'dec-1',
            decision: 'SELECTED',
            offerDesignation: 'Senior Full Stack Developer',
            createdAt: t4,
          },
          offer: {
            id: 'off-1',
            status: 'ACCEPTED',
            acceptedAt: t5,
            createdAt: t4,
            updatedAt: t5,
            joining: {
              id: 'join-1',
              status: 'READY_TO_JOIN',
              createdAt: t5,
              updatedAt: t5,
            },
          },
        },
      ]);
      prisma.assessmentAttempt.findMany.mockResolvedValue([
        {
          id: 'att-1',
          assessmentId: 'ass-1',
          status: 'COMPLETED',
          percentage: 86,
          passed: true,
          completedAt: t3,
          assessment: { id: 'ass-1', title: 'System Design Screen' },
          candidateProfile: { name: 'Kabir Mehta' },
          application: null,
        },
      ]);
      prisma.bgvProfile.findMany.mockResolvedValue([
        {
          id: 'bgv-1',
          status: 'NEEDS_REVIEW',
          createdAt: t4,
          updatedAt: t5,
          candidate: { id: 'cand-1', name: 'Kabir Mehta' },
        },
      ]);
      prisma.rewardTracking.findMany.mockResolvedValue([
        {
          id: 'rew-1',
          mandateId: 'm-1',
          rewardAmount: 25000,
          status: 'PENDING_APPROVAL',
          eligibleAt: t5,
          updatedAt: t5,
          recruiter: { name: 'Riya' },
          referral: {
            candidateProfile: { name: 'Ayush Prakash' },
            mandate: { title: 'Senior Full Stack Developer' },
          },
        },
      ]);

      const companyAdmin = {
        id: 'admin-1',
        orgId: 'org-1',
        role: 'ADMIN',
        userType: 'COMPANY_ADMIN',
      };

      const allRes = await service.findAll(companyAdmin, { page: 1, limit: 30 });
      const titles = allRes.data.map((n) => n.title);

      // Deduplicated canonical referral event instead of two conflicting referral rows
      expect(titles).toContain('New Verified Referral: Ayush Prakash');
      expect(titles).not.toContain('New Candidate Referral!');
      expect(titles).not.toContain('New Candidate Referral');
      expect(titles).toContain('Candidate Status Update Required');

      expect(titles).toContain('Mandate Live: Senior Full Stack Developer');
      expect(titles).toContain('Talent Scout Joined Mandate: Riya');
      expect(titles).toContain('New Application: Kabir Mehta');
      expect(titles).toContain('Interview Feedback Submitted: Kabir Mehta');
      expect(titles).toContain('Candidate Selected: Kabir Mehta');
      expect(titles).toContain('Offer Accepted: Kabir Mehta');
      expect(titles).toContain('Onboarding Ready: Kabir Mehta');
      expect(titles).toContain('Assessment Completed: Kabir Mehta');
      expect(titles).toContain('BGV Review Needed: Kabir Mehta');
      expect(titles).toContain('Referral Reward Approval Needed: ₹25,000');

      const rewardTab = await service.findAll(companyAdmin, {
        page: 1,
        limit: 10,
        type: 'REWARDS',
      });
      expect(rewardTab.data).toHaveLength(1);
      expect(rewardTab.data[0].actionUrl).toBe('/mandates/rewards');

      const pipelineTab = await service.findAll(companyAdmin, {
        page: 1,
        limit: 20,
        type: 'MANDATES',
      });
      expect(pipelineTab.data.some((n) => n.type === 'OFFER')).toBe(true);
      expect(pipelineTab.data.some((n) => n.type === 'BGV')).toBe(true);
      expect(pipelineTab.data.some((n) => n.type === 'ASSESSMENT')).toBe(true);

      // Interviewers see pipeline/feedback/assessments but not private financial/BGV/offer alerts
      const interviewer = {
        id: 'int-1',
        orgId: 'org-1',
        role: 'INTERVIEWER',
        userType: 'COMPANY_USER',
      };
      const intRes = await service.findAll(interviewer, { page: 1, limit: 30 });
      const intTitles = intRes.data.map((n) => n.title);
      expect(intTitles).toContain('Interview Feedback Submitted: Kabir Mehta');
      expect(intTitles).toContain('Assessment Completed: Kabir Mehta');
      expect(intTitles).not.toContain('Referral Reward Approval Needed: ₹25,000');
      expect(intTitles).not.toContain('BGV Review Needed: Kabir Mehta');
      expect(intTitles).not.toContain('Offer Accepted: Kabir Mehta');
    });
  });

  describe('getUnreadCount', () => {
    const people = {
      company: { id: 'user-uuid-1', orgId: 'org-uuid-1', role: 'ADMIN', userType: 'COMPANY_USER' },
      scout: { id: 'rec-1', userType: 'RECRUITER' },
      candidate: { id: 'cand-1', userType: 'CANDIDATE', emailVerified: true },
    };
    const lastQuery = () => prisma.$queryRaw.mock.calls.at(-1)[0];

    beforeEach(() => {
      prisma.$queryRaw = jest.fn().mockResolvedValue([{ unreadCount: 7 }]);
    });

    it.each(Object.entries(people))('counts in one query for a %s, without the list', async (_, user) => {
      const buildList = jest.spyOn(service, 'findAll');

      expect(await service.getUnreadCount(user)).toEqual({ unreadCount: 7 });

      expect(buildList).not.toHaveBeenCalled();
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.referral.findMany).not.toHaveBeenCalled();
      expect(prisma.candidateApplication.findMany).not.toHaveBeenCalled();
    });

    it('leaves out what was marked read but could not be saved, for that person only', async () => {
      prisma.notificationReadState.upsert.mockRejectedValue(new Error('no table'));
      await service.markAsRead(people.scout, ['rec-mandate-1']);

      await service.getUnreadCount(people.scout);
      expect(lastQuery().values).toContainEqual(['rec-mandate-1']);
      await service.getUnreadCount(people.candidate);
      expect(lastQuery().values).not.toContainEqual(['rec-mandate-1']);
    });

    it('only counts offers, rewards and background checks for the people told about them', async () => {
      const sources = async (role: string) => {
        await service.getUnreadCount({ ...people.company, role });
        return ['offers', 'reward_tracking', 'bgv_profiles'].filter((table) =>
          lastQuery().sql.includes(table),
        );
      };
      expect(await sources('HR')).toEqual(['offers', 'reward_tracking', 'bgv_profiles']);
      expect(await sources('HIRING_MANAGER')).toEqual(['offers']);
      expect(await sources('EMPLOYEE')).toEqual([]);
    });

    it('leaves out private links until the email is confirmed', async () => {
      await service.getUnreadCount({ ...people.candidate, emailVerified: false });
      expect(lastQuery().sql).not.toMatch(/offers|candidate_joinings|bgv_profiles|candidate_consents/);
      await service.getUnreadCount(people.candidate);
      expect(lastQuery().sql).toMatch(/candidate_consents/);
    });

    it('counts the list when the query fails', async () => {
      prisma.$queryRaw.mockRejectedValue(new Error('timeout'));
      expect(await service.getUnreadCount(people.company)).toEqual({ unreadCount: 1 });
    });
  });

  describe('markAsRead & markAllRead', () => {
    it('should update read flag in database for company users', async () => {
      const user = { id: 'user-uuid-1', orgId: 'org-uuid-1', userType: 'COMPANY_USER' };
      const res = await service.markAsRead(user, ['notif-1']);

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['notif-1'] }, userId: 'user-uuid-1' },
        data: { read: true },
      });
      expect(res.success).toBe(true);
    });

    it('should mark all read in database for company users', async () => {
      const user = { id: 'user-uuid-1', orgId: 'org-uuid-1', userType: 'COMPANY_USER' };
      const res = await service.markAllRead(user);

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-uuid-1', read: false },
        data: { read: true },
      });
      expect(res.success).toBe(true);
    });

    it('should persist markAllRead and markAsRead across service restarts for recruiters and candidates', async () => {
      const store = new Map<string, { principalKey: string; itemId: string; readAt: Date }>();
      prisma.notificationReadState.findMany.mockImplementation(({ where }: any) =>
        Promise.resolve(
          Array.from(store.values()).filter((r) => r.principalKey === where.principalKey),
        ),
      );
      prisma.notificationReadState.upsert.mockImplementation(
        ({ where, update, create }: any) => {
          const key = `${where.principalKey_itemId.principalKey}::${where.principalKey_itemId.itemId}`;
          const existing = store.get(key);
          const next = existing
            ? { ...existing, ...update }
            : { ...create };
          store.set(key, next);
          return Promise.resolve(next);
        },
      );

      const oldEvent = new Date('2026-11-28T01:00:00Z');
      prisma.mandateParticipation.findMany.mockResolvedValue([
        {
          id: 'part-1',
          mandateId: 'm-1',
          joinedAt: oldEvent,
          mandate: {
            id: 'm-1',
            title: 'Senior Full Stack Developer',
            organization: { name: 'roboto' },
          },
        },
      ]);

      const recruiter = { id: 'rec-persist-1', userType: 'RECRUITER' };
      await service.markAllRead(recruiter);

      // Simulate fresh NestJS instance (empty in-memory Sets) after Render restart/deploy
      const freshModule: TestingModule = await Test.createTestingModule({
        providers: [
          NotificationsService,
          { provide: PrismaService, useValue: prisma },
          { provide: EmailService, useValue: emailService },
        ],
      }).compile();
      const restartedService =
        freshModule.get<NotificationsService>(NotificationsService);

      const unreadAfterRestart = await restartedService.getUnreadCount(recruiter);
      expect(unreadAfterRestart.unreadCount).toBe(0);

      // Future event after mark-all-read should show up as unread, then stay read via markAsRead
      const futureEvent = new Date(Date.now() + 60_000);
      prisma.mandateParticipation.findMany.mockResolvedValue([
        {
          id: 'part-1',
          mandateId: 'm-1',
          joinedAt: oldEvent,
          mandate: {
            id: 'm-1',
            title: 'Senior Full Stack Developer',
            organization: { name: 'roboto' },
          },
        },
        {
          id: 'part-2',
          mandateId: 'm-2',
          joinedAt: futureEvent,
          mandate: {
            id: 'm-2',
            title: 'AI Engineer',
            organization: { name: 'roboto' },
          },
        },
      ]);

      const withNew = await restartedService.getUnreadCount(recruiter);
      expect(withNew.unreadCount).toBe(1);

      await restartedService.markAsRead(recruiter, ['rec-mandate-part-2']);

      const anotherRestartModule: TestingModule = await Test.createTestingModule({
        providers: [
          NotificationsService,
          { provide: PrismaService, useValue: prisma },
          { provide: EmailService, useValue: emailService },
        ],
      }).compile();
      const thirdService =
        anotherRestartModule.get<NotificationsService>(NotificationsService);

      const afterSingleRead = await thirdService.getUnreadCount(recruiter);
      expect(afterSingleRead.unreadCount).toBe(0);

      // Verify Company markAllRead persists across restarts while inheriting read state on legacy referral rows
      const pastRefDate = new Date('2026-11-28T01:00:00Z');
      prisma.referral.findMany.mockResolvedValue([
        {
          id: 'ref-old-1',
          mandateId: 'm-1',
          status: 'ACTIVATED',
          activatedAt: pastRefDate,
          createdAt: pastRefDate,
          updatedAt: pastRefDate,
          mandate: { id: 'm-1', title: 'Backend Lead' },
          recruiter: { name: 'Riya' },
          candidateProfile: { name: 'Meera' },
          consent: { status: 'ACCEPTED', respondedAt: pastRefDate },
        },
      ]);
      const companyAdmin = {
        id: 'comp-persist-1',
        orgId: 'org-persist-1',
        role: 'ADMIN',
        userType: 'COMPANY_ADMIN',
      };
      await thirdService.markAllRead(companyAdmin);

      const fourthModule: TestingModule = await Test.createTestingModule({
        providers: [
          NotificationsService,
          { provide: PrismaService, useValue: prisma },
          { provide: EmailService, useValue: emailService },
        ],
      }).compile();
      const fourthService =
        fourthModule.get<NotificationsService>(NotificationsService);

      const compAfterRestart = await fourthService.getUnreadCount(companyAdmin);
      expect(compAfterRestart.unreadCount).toBe(0);
    });

    it('formats PERCENTAGE referral bounties as % of CTC instead of currency in mandate notifications', async () => {
      prisma.mandate.findMany.mockResolvedValue([
        {
          id: 'm-pct-1',
          title: 'Senior Frontend Engineer',
          status: 'ACTIVE',
          numberOfOpenings: 1,
          referralRewardAmount: 8.33,
          referralRewardType: 'PERCENTAGE',
          currency: 'INR',
          publishedAt: new Date('2026-11-30T05:00:00Z'),
          createdAt: new Date('2026-11-30T05:00:00Z'),
          updatedAt: new Date('2026-11-30T05:00:00Z'),
        },
      ]);

      const feed = await service.findAll(
        {
          id: 'comp-user-pct',
          orgId: 'org-pct',
          role: 'ADMIN',
          userType: 'COMPANY_ADMIN',
        },
        { page: 1, limit: 30 },
      );

      const liveNotice = feed.data.find((i: any) => i.id === 'comp-mandate-active-m-pct-1');
      expect(liveNotice?.body).toContain('8.33% of CTC referral reward');
      expect(liveNotice?.body).not.toContain('₹8.33');
    });
  });
});
