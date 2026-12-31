import { Test, TestingModule } from '@nestjs/testing';
import { prismaTable, savingTable } from '../../../test/mocks/prisma-rows';
import { HireDetectionService } from './hire-detection.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { StatusCheckResponse, BypassRiskLevel, TrustLevel } from '@prisma/client';

describe('HireDetectionService', () => {
  let service: HireDetectionService;
  let prisma: any;
  let emailService: any;
  let notifications: any;

  beforeEach(async () => {
    prisma = {
      mandate: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      hireBypassFlag: {
        findFirst: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'flag-1' }),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockResolvedValue({}),
      },
      candidateStatusCheck: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'check-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      companyTrustScore: {
        findUnique: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      organization: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn((fn: any) => fn(prisma)),
    };

    emailService = {
      sendCandidateStatusCheckEmail: jest.fn().mockResolvedValue(undefined),
    };

    notifications = {
      create: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HireDetectionService,
        { provide: PrismaService, useValue: prisma },
        { provide: EmailService, useValue: emailService },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();

    service = module.get<HireDetectionService>(HireDetectionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('onMandateStatusChange', () => {
    it('should dispatch check-ins when mandate is marked FILLED', async () => {
      prisma.referral.findMany.mockResolvedValue([
        {
          id: 'ref-1',
          candidateProfileId: 'cand-1',
          mandateId: 'mandate-1',
          mandate: { title: 'Lead Architect', organization: { name: 'Acme Corp' } },
          candidateProfile: { name: 'Alice Dev', email: 'alice@example.com' },
          statusChecks: [],
        },
      ]);

      await service.onMandateStatusChange('mandate-1', 'FILLED');

      expect(prisma.candidateStatusCheck.create).toHaveBeenCalled();
      expect(emailService.sendCandidateStatusCheckEmail).toHaveBeenCalled();
    });

    it('should ignore mandates when status is not FILLED or CLOSED', async () => {
      await service.onMandateStatusChange('mandate-1', 'ACTIVE');
      expect(prisma.referral.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getStatusCheckByToken', () => {
    it('should throw NotFoundException if token does not exist', async () => {
      prisma.candidateStatusCheck.findUnique.mockResolvedValue(null);
      await expect(service.getStatusCheckByToken('invalid-token')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return sanitized check data for a valid token', async () => {
      prisma.candidateStatusCheck.findUnique.mockResolvedValue({
        id: 'check-1',
        question: 'Did you get hired?',
        response: null,
        expiresAt: new Date(Date.now() + 86400000),
        candidateProfile: { name: 'Alice' },
        referral: {
          mandate: {
            title: 'Senior Engineer',
            organization: { name: 'Tech Co' },
          },
        },
      });

      const res = await service.getStatusCheckByToken('valid-token');
      expect(res.candidateName).toBe('Alice');
      expect(res.companyName).toBe('Tech Co');
      expect(res.hasResponded).toBe(false);
    });
  });

  describe('processCandidateResponse', () => {
    it('should update check and flag critical risk if candidate reports HIRED', async () => {
      prisma.candidateStatusCheck.findUnique.mockResolvedValue({
        id: 'check-1',
        referralId: 'ref-1',
        response: null,
        expiresAt: new Date(Date.now() + 86400000),
        candidateProfile: { name: 'Alice' },
        referral: {
          id: 'ref-1',
          mandateId: 'mandate-1',
          status: 'ACTIVATED',
          mandate: { id: 'mandate-1', orgId: 'org-1', title: 'Senior Engineer' },
        },
      });

      const res = await service.processCandidateResponse(
        'valid-token',
        StatusCheckResponse.HIRED,
        'Joined two weeks ago',
      );

      expect(res.success).toBe(true);
      expect(prisma.candidateStatusCheck.update).toHaveBeenCalled();
      expect(prisma.hireBypassFlag.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            riskLevel: BypassRiskLevel.CRITICAL,
          }),
        }),
      );
    });
  });

  describe('confirmReferralStatus', () => {
    it('syncs HIRED confirmation to RewardTracking, CandidateApplication, and Mandate FILLED status', async () => {
      prisma.referral.findFirst.mockResolvedValue({
        id: 'ref-1',
        recruiterId: 'rec-1',
        mandateId: 'mandate-1',
        status: 'SELECTED',
        recruiter: { name: 'Rec', email: 'rec@test.com', auth0Sub: 'auth0|rec' },
        candidateProfile: { name: 'Alice', applications: [] },
        mandate: {
          id: 'mandate-1',
          title: 'Senior Engineer',
          rewardType: 'FIXED',
          rewardAmount: 50000,
          currency: 'INR',
          numberOfOpenings: 1,
          status: 'ACTIVE',
        },
      });
      prisma.hireBypassFlag.updateMany = jest.fn().mockResolvedValue({ count: 1 });
      prisma.rewardTracking = {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'rew-1' }),
      };
      prisma.candidateApplication = savingTable([
        { id: 'app-1', referralId: 'ref-1', mandateId: 'mandate-1', status: 'ACTIVE', hiringPlanId: 'plan-1' },
        // Already counted, so confirming the hire again must not count it twice
        { id: 'app-2', referralId: 'ref-1', mandateId: 'mandate-1', status: 'SELECTED', hiringPlanId: 'plan-1' },
      ]);
      prisma.hiringPlan = savingTable([{ id: 'plan-1', filledRoles: 1 }]);
      prisma.referral.count = jest.fn().mockResolvedValue(1);
      prisma.mandate.update = jest.fn().mockResolvedValue({ id: 'mandate-1', status: 'FILLED' });

      const res = await service.confirmReferralStatus(
        'org-1',
        'mandate-1',
        'ref-1',
        'HIRED',
        'Candidate joined on Monday',
      );

      expect(res.success).toBe(true);
      expect(prisma.rewardTracking.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            referralId: 'ref-1',
            mandateId: 'mandate-1',
            recruiterId: 'rec-1',
            status: 'PENDING_APPROVAL',
          }),
        }),
      );
      expect(await prisma.candidateApplication.findMany()).toEqual([
        expect.objectContaining({ id: 'app-1', status: 'SELECTED', completedAt: expect.any(Date) }),
        expect.objectContaining({ id: 'app-2', status: 'SELECTED' }),
      ]);
      expect(await prisma.hiringPlan.findMany()).toEqual([{ id: 'plan-1', filledRoles: 2 }]);
      expect(prisma.mandate.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'mandate-1' },
          data: expect.objectContaining({ status: 'FILLED' }),
        }),
      );
    });
  });

  describe('confirmReferralStatus before the hire', () => {
    let referral: any;
    let flags: any[];

    beforeEach(() => {
      flags = [];
      referral = {
        id: 'ref-1',
        mandateId: 'mandate-1',
        status: 'ACTIVATED',
        consent: { status: 'ACCEPTED' },
        inProcessReplies: null, // rows from before the column existed
        statusCheckCount: 2,
        lastCheckedAt: null,
        candidateProfile: { name: 'Alice' },
        recruiter: { name: 'Rec' },
        mandate: { id: 'mandate-1', orgId: 'org-1', title: 'Senior Engineer' },
      };
      prisma.referral.findFirst.mockImplementation(async () => ({ ...referral }));
      prisma.referral.update.mockImplementation(async ({ data }: any) => {
        for (const [key, value] of Object.entries<any>(data)) {
          referral[key] = value?.increment ? (referral[key] ?? 0) + value.increment : value;
        }
        return { ...referral };
      });
      prisma.hireBypassFlag.findFirst.mockImplementation(async () => flags[0] ?? null);
      prisma.hireBypassFlag.create.mockImplementation(async ({ data }: any) => {
        flags.push({ id: 'flag-1', ...data });
        return flags[0];
      });
    });
    const answer = (status: string) =>
      service.confirmReferralStatus('org-1', 'mandate-1', 'ref-1', status);

    it.each([
      ['PENDING_CONSENT', 'PENDING'],
      ['CANDIDATE_DECLINED', 'DECLINED'],
      ['REJECTED', 'PENDING'],
    ])('refuses a hire or progress on a %s referral with consent %s', async (status, consent) => {
      Object.assign(referral, { status, consent: { status: consent } });
      await expect(answer('HIRED')).rejects.toThrow('has not accepted');
      await expect(answer('IN_PROCESS')).rejects.toThrow('has not accepted');
      expect(prisma.referral.update).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(flags).toEqual([]);
    });

    it('restarts the reminder clock for three "in process" answers, then asks support to look', async () => {
      for (let reply = 1; reply <= 3; reply++) {
        Object.assign(referral, { lastCheckedAt: null, statusCheckCount: 2 });
        await answer('IN_PROCESS');
        expect(referral).toMatchObject({
          lastCheckedAt: expect.any(Date),
          statusCheckCount: 0,
          inProcessReplies: reply,
        });
      }
      expect(flags).toEqual([]);

      for (let reply = 4; reply <= 6; reply++) {
        Object.assign(referral, { lastCheckedAt: null, statusCheckCount: 2 });
        const { message } = await answer('IN_PROCESS');
        expect(message).toContain('support');
        expect(referral).toMatchObject({ lastCheckedAt: null, statusCheckCount: 2 });
      }
      // One case, however often they repeat it
      expect(flags).toHaveLength(1);
      expect(flags[0]).toMatchObject({ orgId: 'org-1', referralId: 'ref-1', riskLevel: 'HIGH' });
    });
  });

  describe('getBypassFlags & getBypassStats', () => {
    it('passes isResolved undefined when omitted so both resolved and unresolved flags load', async () => {
      await service.getBypassFlags({});
      expect(prisma.hireBypassFlag.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {},
        }),
      );

      await service.getBypassFlags({ isResolved: true });
      expect(prisma.hireBypassFlag.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { isResolved: true },
        }),
      );

      const { HireDetectionController } = await import('./hire-detection.controller');
      const mockSvc: any = { getBypassFlags: jest.fn().mockResolvedValue({ data: [], meta: {} }) };
      const ctrl = new HireDetectionController(mockSvc);
      await ctrl.getBypassFlags({ role: 'SUPPORT_ADMIN' }, undefined, undefined, undefined);
      expect(mockSvc.getBypassFlags).toHaveBeenCalledWith(
        expect.objectContaining({ isResolved: undefined }),
      );
      await ctrl.getBypassFlags({ role: 'SUPPORT_ADMIN' }, undefined, undefined, 'false');
      expect(mockSvc.getBypassFlags).toHaveBeenLastCalledWith(
        expect.objectContaining({ isResolved: false }),
      );
    });

    it('returns non-hardcoded bypass statistics from database counts', async () => {
      prisma.hireBypassFlag.count
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(6)
        .mockResolvedValueOnce(2);

      const stats = await service.getBypassStats();
      expect(stats.total).toBe(10);
      expect(stats.unresolved).toBe(4);
      expect(stats.resolved).toBe(6);
      expect(stats.confirmedHires).toBe(2);
      expect(stats.recoveredCommissionValue).toBe(0);
    });
  });

  describe('resolveBypassFlag', () => {
    let flags: any[];
    let reward: any;
    let referral: any;

    // Small in-memory tables, so repeated and competing calls see each other's writes
    beforeEach(() => {
      flags = ['flag-1', 'flag-2'].map((id) => ({
        id,
        referralId: 'ref-1',
        isResolved: false,
        resolution: null,
      }));
      reward = null;
      referral = {
        id: 'ref-1',
        recruiterId: 'rec-1',
        mandateId: 'mandate-1',
        status: 'REJECTED',
        recruiter: { name: 'Rec', email: 'rec@test.com', auth0Sub: 'auth0|rec' },
        candidateProfile: {
          name: 'Alice',
          applications: [
            {
              offer: {
                compensation: { fixedAnnual: 2000000, currency: 'INR' },
              },
            },
          ],
        },
        mandate: {
          id: 'mandate-1',
          orgId: 'org-1',
          title: 'Senior Engineer',
          referralRewardAmount: 10,
          referralRewardType: 'PERCENTAGE',
          currency: 'INR',
          numberOfOpenings: 2,
          status: 'ACTIVE',
        },
      };

      prisma.hireBypassFlag.findUnique = jest.fn(async ({ where }: any) => {
        const flag = flags.find((f) => f.id === where.id);
        return flag ? { ...flag } : null;
      });
      prisma.hireBypassFlag.updateMany = jest.fn(async ({ where, data }: any) => {
        const open = flags.filter(
          (f) =>
            (!where.id || f.id === where.id) &&
            (!where.referralId || f.referralId === where.referralId) &&
            (!f.isResolved || f.resolution === 'UNDER_REVIEW'),
        );
        open.forEach((f) => Object.assign(f, data));
        return { count: open.length };
      });
      prisma.referral.findUnique = jest.fn(async () => ({ ...referral }));
      prisma.referral.update = jest.fn(async ({ data }: any) =>
        Object.assign(referral, data),
      );
      prisma.referral.count = jest.fn().mockResolvedValue(1);
      prisma.candidateApplication = prismaTable([]);
      prisma.rewardTracking = {
        findUnique: jest.fn(async () => reward && { ...reward }),
        create: jest.fn(async ({ data }: any) => (reward = { id: 'rew-1', ...data })),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const match = where.status.in.includes(reward.status);
          if (match) Object.assign(reward, data);
          return { count: match ? 1 : 0 };
        }),
      };
    });

    const confirm = (flagId = 'flag-1') =>
      service.resolveBypassFlag(flagId, 'CONFIRMED_HIRE', 'Payslip seen', 'sup-1');

    it('creates the same reward a normal hire confirmation would', async () => {
      const res = await confirm();

      expect(res).toMatchObject({
        isResolved: true,
        resolution: 'CONFIRMED_HIRE',
        resolvedById: 'sup-1',
      });
      expect(referral.status).toBe('HIRED');
      expect(flags.every((f) => f.isResolved)).toBe(true);
      expect(notifications.create).toHaveBeenCalledTimes(1);

      const fromBypass = reward;
      reward = null;
      prisma.referral.findFirst.mockResolvedValue({ ...referral });
      await service.confirmReferralStatus('org-1', 'mandate-1', 'ref-1', 'HIRED');
      const pick = ({ eligibleAt, hiredAt, notes, ...rest }: any) => rest;
      expect(pick(fromBypass)).toEqual(pick(reward));
      expect(fromBypass).toMatchObject({
        rewardAmount: 200000,
        currency: 'INR',
        status: 'PENDING_APPROVAL',
        recruiterId: 'rec-1',
        orgId: 'org-1',
      });
    });

    it('does not put the internal investigation notes on the reward', async () => {
      await confirm();
      expect(reward.notes).not.toContain('Payslip');
      expect(flags[0].notes).toBe('Payslip seen');
    });

    it('creates one reward however many times the hire is confirmed', async () => {
      await confirm();
      await confirm();
      await confirm('flag-2');
      expect(prisma.rewardTracking.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
    });

    it('adds the missing reward to a hire confirmed before this was fixed', async () => {
      Object.assign(flags[0], { isResolved: true, resolution: 'CONFIRMED_HIRE' });
      referral.status = 'HIRED';
      await confirm();
      expect(reward.status).toBe('PENDING_APPROVAL');
    });

    it('upgrades a POTENTIAL reward and leaves a decided one alone', async () => {
      reward = { id: 'rew-1', status: 'POTENTIAL', rewardAmount: 100 };
      await confirm();
      expect(reward).toMatchObject({
        status: 'PENDING_APPROVAL',
        rewardAmount: 200000,
      });

      for (const status of ['APPROVED', 'PAID', 'DISPUTED', 'CANCELLED']) {
        reward = { id: 'rew-1', status, rewardAmount: 100 };
        await confirm();
        expect(reward).toEqual({ id: 'rew-1', status, rewardAmount: 100 });
      }
      expect(prisma.rewardTracking.create).not.toHaveBeenCalled();
    });

    it('keeps an UNDER_REVIEW case open so the hire can still be confirmed', async () => {
      await service.resolveBypassFlag('flag-1', 'UNDER_REVIEW', 'Checking', 'sup-1');
      expect(flags[0]).toMatchObject({ isResolved: false, resolvedAt: null });
      expect(reward).toBeNull();

      flags[0].isResolved = true; // how older rows were saved
      await confirm();
      expect(reward.status).toBe('PENDING_APPROVAL');
    });

    it('rejects changing a closed decision, unknown resolutions and flags without a referral', async () => {
      await confirm();
      await expect(
        service.resolveBypassFlag('flag-1', 'FALSE_POSITIVE', 'x', 'sup-1'),
      ).rejects.toThrow(ConflictException);

      Object.assign(flags[1], { resolution: 'FALSE_POSITIVE' });
      await expect(confirm('flag-2')).rejects.toThrow(ConflictException);
      await expect(
        service.resolveBypassFlag('flag-1', 'confirmed', 'x', 'sup-1'),
      ).rejects.toThrow(BadRequestException);

      flags[0].referralId = null;
      await expect(confirm()).rejects.toThrow(BadRequestException);
    });

    describe('company answering REJECTED', () => {
      const reject = (over: any = {}) => {
        prisma.referral.findFirst.mockResolvedValue({
          ...referral,
          status: 'INTERVIEW',
          ...over,
        });
        return service.confirmReferralStatus(
          'org-1',
          'mandate-1',
          'ref-1',
          'REJECTED',
        );
      };

      it('cannot undo a confirmed hire', async () => {
        await expect(reject({ status: 'HIRED' })).rejects.toThrow(
          BadRequestException,
        );
        expect(prisma.referral.update).not.toHaveBeenCalled();
      });

      it('cannot close a case the candidate reported or support is reviewing', async () => {
        await reject({ candidateReportedHire: true });
        expect(prisma.hireBypassFlag.updateMany).not.toHaveBeenCalled();

        await reject();
        expect(
          prisma.hireBypassFlag.updateMany.mock.calls[0][0].where,
        ).toEqual({ referralId: 'ref-1', isResolved: false, resolution: null });
      });
    });
  });
});
