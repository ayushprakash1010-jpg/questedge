import { Test, TestingModule } from '@nestjs/testing';
import {
  REWARD_TENURE_DAYS,
  RewardsService,
  agreedRewardTerms,
  calculateReferralReward,
  createPaymentRef,
  estimatedReward,
  getHiredAnnualSalary,
  getPayoutBlocker,
  withAgreedReward,
} from './rewards.service';
import { prismaClient, prismaTable } from '../../../test/mocks/prisma-rows';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000);

describe('RewardsService', () => {
  let service: RewardsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RewardsService,
        {
          provide: PrismaService,
          useValue: {
            rewardTracking: {
              findUnique: jest.fn(),
              findMany: jest.fn(),
              create: jest.fn(),
              update: jest.fn(),
            },
          },
        },
      ],
    }).compile();

    service = module.get<RewardsService>(RewardsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('calculateReferralReward (P2-03)', () => {
    it('should return exact fixed reward for FIXED reward type', () => {
      const reward = calculateReferralReward({
        referralRewardAmount: 50000,
        referralRewardType: 'FIXED',
      });
      expect(reward).toBe(50000);
    });

    it('should default to FIXED reward if type is not specified', () => {
      const reward = calculateReferralReward({
        referralRewardAmount: 25000,
      });
      expect(reward).toBe(25000);
    });

    it('should calculate percentage reward from actual offered salary', () => {
      // 10% on a 2,000,000 INR salary -> 200,000 INR
      const reward = calculateReferralReward(
        {
          referralRewardAmount: 10,
          referralRewardType: 'PERCENTAGE',
          compensationMin: 1500000,
          compensationMax: 2500000,
        },
        2000000,
      );
      expect(reward).toBe(200000);
    });

    it('should calculate percentage reward from mandate compensation midpoint if actual salary not provided', () => {
      // 10% on midpoint of 1,000,000 and 2,000,000 (1,500,000) -> 150,000 INR
      const reward = calculateReferralReward({
        referralRewardAmount: 10,
        referralRewardType: 'PERCENTAGE',
        compensationMin: 1000000,
        compensationMax: 2000000,
      });
      expect(reward).toBe(150000);
    });

    it('should calculate percentage reward from max compensation if min is missing', () => {
      // 5% on 2,000,000 -> 100,000 INR
      const reward = calculateReferralReward({
        referralRewardAmount: 5,
        referralRewardType: 'PERCENTAGE',
        compensationMax: 2000000,
      });
      expect(reward).toBe(100000);
    });

    it('should clamp percentage rewards to 100% max', () => {
      // 150% clamped to 100% on 1,000,000 -> 1,000,000
      const reward = calculateReferralReward(
        {
          referralRewardAmount: 150,
          referralRewardType: 'PERCENTAGE',
        },
        1000000,
      );
      expect(reward).toBe(1000000);
    });

    it('should return 0 for negative or zero amounts', () => {
      expect(
        calculateReferralReward({ referralRewardAmount: 0 }),
      ).toBe(0);
      expect(
        calculateReferralReward({ referralRewardAmount: -500 }),
      ).toBe(0);
      expect(
        calculateReferralReward({
          referralRewardAmount: -10,
          referralRewardType: 'PERCENTAGE',
        }),
      ).toBe(0);
    });
  });

  describe('P4-05: Reward Disputes & Immutable Audit Trail', () => {
    let mockPrisma: any;
    let mockAuditService: any;
    let mockSecurityService: any;
    let disputeService: RewardsService;

    const baseReward = {
      id: 'rew-123',
      referralId: 'ref-456',
      recruiterId: 'rec-789',
      orgId: 'org-111',
      mandateId: 'man-222',
      rewardAmount: 50000,
      currency: 'INR',
      status: 'PENDING_APPROVAL',
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      recruiter: { id: 'rec-789', name: 'Alok Kumar', email: 'alok@test.com', auth0Sub: 'auth0|alok' },
      referral: {
        candidateProfile: { name: 'Rohit Verma', email: 'rohit@test.com' },
        mandate: {
          title: 'Staff Platform Engineer',
          organization: { id: 'org-111', name: 'Acme Corp' },
        },
      },
    };

    beforeEach(() => {
      mockPrisma = {
        rewardTracking: {
          findUnique: jest.fn(),
          update: jest.fn(),
          findMany: jest.fn(),
          count: jest.fn(),
        },
        auditLog: {
          findMany: jest.fn(),
        },
        securityLog: {
          findMany: jest.fn(),
        },
      };

      mockAuditService = {
        log: jest.fn().mockResolvedValue({ id: 'aud-1' }),
      };

      mockSecurityService = {
        append: jest.fn().mockResolvedValue({ id: 'sec-1', hash: 'sha256-hash-val' }),
        verifyChain: jest.fn().mockResolvedValue({ ok: true, brokenAtIndex: -1, total: 5 }),
      };

      disputeService = new RewardsService(
        mockPrisma as any,
        mockAuditService as any,
        mockSecurityService as any,
      );
    });

    it('should successfully raise a dispute and set status to DISPUTED with audit logging', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue(baseReward);
      mockPrisma.rewardTracking.update.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
      });

      const result = await disputeService.raiseDispute(
        'rew-123',
        { orgId: 'org-111', userId: 'user-admin-1', userType: 'COMPANY_ADMIN' },
        {
          reason: 'CLAWBACK_EARLY_EXIT' as any,
          details: 'Candidate resigned after 35 days within the 90 day guarantee.',
          evidenceUrls: ['https://proof.example.com/resignation.pdf'],
        },
      );

      expect(result).toBeDefined();
      expect(mockPrisma.rewardTracking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rew-123', status: 'PENDING_APPROVAL' },
          data: expect.objectContaining({
            status: 'DISPUTED',
          }),
        }),
      );
      expect(mockAuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REWARD_DISPUTED',
          entityId: 'rew-123',
        }),
      );
      expect(mockSecurityService.append).toHaveBeenCalledWith(
        expect.objectContaining({
          orgId: 'org-111',
          payload: expect.objectContaining({
            action: 'REWARD_DISPUTE_RAISED',
            rewardId: 'rew-123',
          }),
        }),
      );
    });

    it('should reject raising dispute if reward is already DISPUTED', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
      });

      await expect(
        disputeService.raiseDispute(
          'rew-123',
          { orgId: 'org-111', userType: 'COMPANY_ADMIN' },
          { reason: 'OTHER' as any, details: 'Duplicate candidate submission.' },
        ),
      ).rejects.toThrow();
    });

    it('should reject if actor belongs to a different organisation', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue(baseReward);

      await expect(
        disputeService.raiseDispute(
          'rew-123',
          { orgId: 'unauthorized-org', userType: 'COMPANY_ADMIN' },
          { reason: 'OTHER' as any, details: 'Unauthorized attempt' },
        ),
      ).rejects.toThrow('Unauthorized');
    });

    it('should resolve dispute as UPHELD by cancelling the reward', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
        notes: JSON.stringify({ dispute: { reason: 'CLAWBACK_EARLY_EXIT', status: 'OPEN' } }),
      });
      mockPrisma.rewardTracking.update.mockResolvedValue({
        ...baseReward,
        status: 'CANCELLED',
      });

      const res = await disputeService.resolveDispute(
        'rew-123',
        { userId: 'support-1', orgId: 'org-111', role: 'SUPPORT_ADMIN' },
        {
          decision: 'UPHELD' as any,
          resolutionNotes: 'Verified candidate early exit. Reward clawback applied.',
        },
      );

      expect(mockPrisma.rewardTracking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rew-123', status: 'DISPUTED' },
          data: expect.objectContaining({
            status: 'CANCELLED',
          }),
        }),
      );
      expect(res.disputeResolution.decision).toBe('UPHELD');
    });

    it('should resolve dispute as REJECTED by restoring reward to APPROVED', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
        joinedAt: daysAgo(REWARD_TENURE_DAYS),
      });
      mockPrisma.rewardTracking.update.mockResolvedValue({
        ...baseReward,
        status: 'APPROVED',
      });

      await disputeService.resolveDispute(
        'rew-123',
        { userId: 'support-1', orgId: 'org-111', role: 'SUPPORT_ADMIN' },
        {
          decision: 'REJECTED' as any,
          resolutionNotes: 'Ownership verified. Dispute dismissed.',
        },
      );

      expect(mockPrisma.rewardTracking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'APPROVED',
          }),
        }),
      );
    });

    it('should resolve dispute as SETTLED with custom settlement amount', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
        joinedAt: daysAgo(REWARD_TENURE_DAYS),
      });
      mockPrisma.rewardTracking.update.mockResolvedValue({
        ...baseReward,
        status: 'APPROVED',
        rewardAmount: 30000,
      });

      await disputeService.resolveDispute(
        'rew-123',
        { userId: 'support-1', orgId: 'org-111', role: 'SUPPORT_ADMIN' },
        {
          decision: 'SETTLED' as any,
          resolutionNotes: 'Mutual 60% settlement agreed.',
          settlementAmount: 30000,
        },
      );

      expect(mockPrisma.rewardTracking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'APPROVED',
            rewardAmount: 30000,
          }),
        }),
      );
    });

    it('should forbid company ADMIN from resolving disputes directly', async () => {
      await expect(
        disputeService.resolveDispute(
          'rew-123',
          { userId: 'admin-1', orgId: 'org-111', role: 'ADMIN' },
          {
            decision: 'UPHELD' as any,
            resolutionNotes: 'Self-resolution attempt.',
          },
        ),
      ).rejects.toThrow(/Support Admin/i);
    });

    it('should skip AuditLog write when RECRUITER raises dispute to avoid User FK violation', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        id: 'rew-rec-1',
        referralId: 'ref-1',
        recruiterId: 'rec-222',
        orgId: 'org-111',
        status: 'ELIGIBLE',
        notes: null,
        recruiter: { auth0Sub: 'auth0|rec', name: 'Recruiter' },
      });
      mockPrisma.rewardTracking.update.mockResolvedValue({
        id: 'rew-rec-1',
        status: 'DISPUTED',
      });

      await disputeService.raiseDispute(
        'rew-rec-1',
        { userId: 'rec-222', userType: 'RECRUITER', auth0Sub: 'auth0|rec' },
        { reason: 'AMOUNT_MISMATCH' as any, details: 'Reward differs from mandate' },
      );

      expect(mockAuditService.log).not.toHaveBeenCalled();
      expect(mockSecurityService.append).toHaveBeenCalled();
    });

    it('should get complete cryptographic audit trail with verified SHA-256 chain integrity', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        notes: JSON.stringify({
          dispute: { reason: 'CLAWBACK_EARLY_EXIT', status: 'RESOLVED' },
          history: [{ action: 'DISPUTE_RAISED', timestamp: '2026-10-27T00:00:00Z' }],
        }),
      });

      mockPrisma.auditLog.findMany.mockResolvedValue([
        { id: 'aud-1', action: 'REWARD_DISPUTED', entityId: 'rew-123' },
      ]);

      mockPrisma.securityLog.findMany.mockResolvedValue([
        {
          id: 'sec-1',
          eventType: 'CONFIG_CHANGED',
          hash: 'hash-1',
          prevHash: null,
          createdAt: new Date(),
          payload: { rewardId: 'rew-123', action: 'REWARD_DISPUTE_RAISED' },
        },
      ]);

      const auditTrail = await disputeService.getRewardAuditTrail('rew-123', {
        userId: 'admin-1',
        orgId: 'org-111',
        userType: 'COMPANY_ADMIN',
      });

      expect(auditTrail).toBeDefined();
      expect(auditTrail.securityChain.isTamperEvident).toBe(true);
      expect(auditTrail.securityChain.chainIntact).toBe(true);
      expect(auditTrail.securityChain.totalOrgBlocksVerified).toBe(5);
      expect(auditTrail.securityChain.entries.length).toBe(1);
      expect(auditTrail.auditLogs.length).toBe(1);
    });

    describe("the posting account's ID", () => {
      const scout = { userId: 'rec-789', userType: 'RECRUITER' };
      const reward = {
        ...baseReward,
        status: 'APPROVED',
        joinedAt: new Date('2020-01-01'),
        referral: {
          mandate: {
            orgId: 'org-111',
            title: 'Staff Platform Engineer',
            hideClientIdentity: true,
            organization: { id: 'org-111', name: 'Example Staffing' },
          },
        },
      };

      beforeEach(() => {
        mockPrisma.recruiterProfile = {
          findFirst: jest.fn().mockResolvedValue({ id: 'rec-789' }),
          findUnique: jest.fn().mockResolvedValue({ id: 'rec-789' }),
        };
        mockPrisma.referral = { findMany: jest.fn().mockResolvedValue([]) };
        mockPrisma.rewardTracking.findUnique.mockResolvedValue(reward);
        mockPrisma.rewardTracking.findMany.mockResolvedValue([reward]);
        // The updates load no more of the mandate than its title.
        mockPrisma.rewardTracking.update.mockResolvedValue({
          ...reward,
          referral: { mandate: { title: 'Staff Platform Engineer' } },
        });
        mockPrisma.auditLog.findMany.mockResolvedValue([
          {
            id: 'aud-1',
            orgId: 'org-111',
            userId: 'staff-1',
            action: 'REWARD_APPROVED',
            entityType: 'RewardTracking',
            entityId: 'rew-123',
            createdAt: new Date('2026-01-05'),
            changes: { before: { status: 'ELIGIBLE' }, after: { status: 'APPROVED' } },
            ipAddress: '203.0.113.7',
            userAgent: 'Staff browser',
            user: { id: 'staff-1', name: 'Asha Rao', email: 'asha@example.com', role: 'HR' },
          },
        ]);
        mockPrisma.securityLog.findMany.mockResolvedValue([]);
      });

      it.each<[string, () => Promise<unknown>]>([
        ['reward list', () => disputeService.getRecruiterRewards('auth0|scout')],
        ['audit trail', () => disputeService.getRewardAuditTrail('rew-123', scout)],
        ['withdrawal', () => disputeService.withdrawReward('auth0|scout', 'rew-123')],
        [
          'dispute',
          () =>
            disputeService.raiseDispute('rew-123', scout, {
              reason: 'AMOUNT_MISMATCH' as any,
              details: 'Reward differs from mandate',
            }),
        ],
      ])("is left out of a scout's %s", async (_label, call) => {
        const result = JSON.stringify(await call());
        expect(result).toContain('50000');
        expect(result).not.toContain('org-111');
      });

      it("stays in the company's own audit trail", async () => {
        const trail = await disputeService.getRewardAuditTrail('rew-123', {
          userId: 'admin-1',
          orgId: 'org-111',
          userType: 'COMPANY_ADMIN',
        });
        expect(trail).toHaveProperty('orgId', 'org-111');
        expect(trail.auditLogs[0]).toHaveProperty('orgId', 'org-111');
        expect(trail.auditLogs[0]).toHaveProperty('user.name', 'Asha Rao');
      });

      it('and the staff member behind each step are left out of a scout\'s audit trail', async () => {
        const trail = await disputeService.getRewardAuditTrail('rew-123', scout);
        expect(trail.auditLogs).toEqual([
          {
            id: 'aud-1',
            action: 'REWARD_APPROVED',
            entityType: 'RewardTracking',
            entityId: 'rew-123',
            createdAt: new Date('2026-01-05'),
            changes: { before: { status: 'ELIGIBLE' }, after: { status: 'APPROVED' } },
          },
        ]);
      });
    });

    it('should allow company ADMIN with their own auth0Sub to raise a dispute on their org reward', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        recruiter: { auth0Sub: 'auth0|recruiter-sub' },
      });
      mockPrisma.rewardTracking.update.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
      });

      const res = await disputeService.raiseDispute(
        'rew-123',
        {
          orgId: 'org-111',
          userId: 'company-admin-1',
          auth0Sub: 'auth0|company-admin-sub',
          userType: 'COMPANY_ADMIN',
        },
        {
          reason: 'CLAWBACK_EARLY_EXIT' as any,
          details: 'Verified candidate left inside guarantee window.',
        },
      );

      expect(res.status).toBe('DISPUTED');
    });

    it('should reject cross-org resolveDispute and audit-trail access', async () => {
      mockPrisma.rewardTracking.findUnique.mockResolvedValue({
        ...baseReward,
        status: 'DISPUTED',
      });

      await expect(
        disputeService.resolveDispute(
          'rew-123',
          { userId: 'other-admin', orgId: 'org-999', role: 'ADMIN' },
          {
            decision: 'UPHELD' as any,
            resolutionNotes: 'Cross-tenant attempt.',
          },
        ),
      ).rejects.toThrow(/Support Admin/i);

      await expect(
        disputeService.getRewardAuditTrail('rew-123', {
          userId: 'other-admin',
          orgId: 'org-999',
          userType: 'COMPANY_ADMIN',
        }),
      ).rejects.toThrow('Unauthorized');
    });

    it('blocks simulated withdrawReward in production unless ENABLE_SIMULATED_PAYOUTS=true', async () => {
      const prevEnv = process.env.NODE_ENV;
      const prevSim = process.env.ENABLE_SIMULATED_PAYOUTS;
      process.env.NODE_ENV = 'production';
      delete process.env.ENABLE_SIMULATED_PAYOUTS;

      try {
        await expect(
          disputeService.withdrawReward('auth0|rec', 'rew-123'),
        ).rejects.toThrow(/disabled in production/i);
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevSim === undefined) delete process.env.ENABLE_SIMULATED_PAYOUTS;
        else process.env.ENABLE_SIMULATED_PAYOUTS = prevSim;
      }
    });
  });

  describe('Payout gate: joining, tenure and safe transitions', () => {
    const support = { userId: 'support-1', role: 'SUPPORT_ADMIN' };
    const staleRow = Object.assign(new Error('not found'), { code: 'P2025' });
    let prisma: any;
    let audit: any;
    let svc: RewardsService;

    const reward = (over: any = {}) => ({
      id: 'rew-1',
      referralId: 'ref-1',
      recruiterId: 'rec-1',
      orgId: 'org-1',
      rewardAmount: 50000,
      currency: 'INR',
      status: 'PENDING_APPROVAL',
      joinedAt: null,
      paidAt: null,
      approvedAt: null,
      notes: null,
      recruiter: { name: 'Scout', email: null, auth0Sub: 'auth0|scout' },
      referral: {
        status: 'HIRED',
        createdAt: daysAgo(200),
        mandate: { title: 'Engineer' },
      },
      ...over,
    });
    const load = (over: any = {}) =>
      prisma.rewardTracking.findUnique.mockResolvedValue(reward(over));
    const written = () => prisma.rewardTracking.update.mock.calls[0][0];

    beforeEach(() => {
      prisma = {
        rewardTracking: {
          findUnique: jest.fn(),
          create: jest.fn(async ({ data }: any) => data),
          update: jest.fn(async ({ data }: any) => ({ ...reward(), ...data })),
        },
        recruiterProfile: {
          findFirst: jest.fn().mockResolvedValue({ id: 'rec-1', name: 'Scout' }),
        },
        referral: { findUnique: jest.fn() },
      };
      audit = { log: jest.fn(), logSafe: jest.fn() };
      svc = new RewardsService(prisma, audit);
    });

    describe('getPayoutBlocker', () => {
      const now = new Date('2026-12-25T00:00:00Z');
      const joinedAt = new Date('2026-09-26T00:00:00Z'); // exactly 90 days

      it('allows payout from day 90 and not a moment earlier', () => {
        const r = { joinedAt, rewardAmount: 50000 };
        expect(getPayoutBlocker(r, now)).toBeNull();
        expect(getPayoutBlocker(r, new Date(now.getTime() - 1))).toMatch(
          /25 Dec 2026.*90 days/,
        );
      });

      it.each([
        ['no joining date', { joinedAt: null, rewardAmount: 50000 }, /joined/],
        ['zero amount', { joinedAt, rewardAmount: 0 }, /no amount/],
        ['negative amount', { joinedAt, rewardAmount: -1 }, /no amount/],
        ['already paid', { joinedAt, rewardAmount: 1, paidAt: now }, /already been paid/],
      ])('blocks %s', (_name, r, message) => {
        expect(getPayoutBlocker(r, now)).toMatch(message);
      });
    });

    describe('approveReward', () => {
      it.each([
        ['joining is not confirmed', { joinedAt: null }],
        ['tenure is one day short', { joinedAt: daysAgo(REWARD_TENURE_DAYS - 1) }],
        [
          'a paid reward had its status reset',
          { joinedAt: daysAgo(120), paidAt: daysAgo(5) },
        ],
      ])('blocks approval when %s', async (_name, over) => {
        load(over);
        await expect(svc.approveReward('org-1', 'rew-1', 'user-1')).rejects.toThrow(
          BadRequestException,
        );
        expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
      });

      it.each(['PENDING_APPROVAL', 'ELIGIBLE'])(
        'approves an eligible %s reward, guarded by its current status',
        async (status) => {
          load({ status, joinedAt: daysAgo(REWARD_TENURE_DAYS) });
          const res = await svc.approveReward('org-1', 'rew-1', 'user-1');
          expect(res.status).toBe('APPROVED');
          expect(written().where).toEqual({ id: 'rew-1', status });
        },
      );

      it.each(['POTENTIAL', 'APPROVED', 'PAID', 'DISPUTED', 'CANCELLED'])(
        'rejects approval from %s',
        async (status) => {
          load({ status, joinedAt: daysAgo(120) });
          await expect(svc.approveReward('org-1', 'rew-1', 'user-1')).rejects.toThrow(
            'not pending approval',
          );
        },
      );

      it('records who approved it, on the reward and in the audit log', async () => {
        load({ joinedAt: daysAgo(120), currency: 'INR' });
        await svc.approveReward('org-1', 'rew-1', 'user-7');

        expect(written().data).toMatchObject({ status: 'APPROVED', approvedById: 'user-7' });
        expect(audit.logSafe).toHaveBeenCalledWith(
          expect.objectContaining({
            orgId: 'org-1',
            userId: 'user-7',
            action: 'REWARD_APPROVED',
            entityId: 'rew-1',
          }),
        );
      });

      it('is refused without an approver', async () => {
        load({ joinedAt: daysAgo(120) });
        await expect(
          svc.approveReward('org-1', 'rew-1', undefined as any),
        ).rejects.toThrow('approver');
        expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
      });

      it("rejects another company's reward", async () => {
        load({ joinedAt: daysAgo(120) });
        await expect(svc.approveReward('org-2', 'rew-1', 'user-1')).rejects.toThrow(
          'Unauthorized',
        );
      });

      it('returns a conflict when the reward changed since it was read', async () => {
        load({ joinedAt: daysAgo(120) });
        prisma.rewardTracking.update.mockRejectedValue(staleRow);
        await expect(svc.approveReward('org-1', 'rew-1', 'user-1')).rejects.toThrow(
          ConflictException,
        );
      });
    });

    describe('withdrawReward', () => {
      it('blocks an early payout even if the reward was already approved', async () => {
        load({ status: 'APPROVED', joinedAt: daysAgo(30) });
        await expect(svc.withdrawReward('auth0|scout', 'rew-1')).rejects.toThrow(
          /90 days/,
        );
        expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
      });

      it('pays once, and the losing concurrent request gets a conflict', async () => {
        load({ status: 'APPROVED', joinedAt: daysAgo(120) });
        const res = await svc.withdrawReward('auth0|scout', 'rew-1');
        expect(res.status).toBe('PAID');
        expect(written().where).toEqual({ id: 'rew-1', status: 'APPROVED' });

        prisma.rewardTracking.update.mockRejectedValue(staleRow);
        await expect(svc.withdrawReward('auth0|scout', 'rew-1')).rejects.toThrow(
          ConflictException,
        );
      });
    });

    describe('disputes', () => {
      const resolve = (decision: string, settlementAmount?: number) =>
        svc.resolveDispute('rew-1', support, {
          decision: decision as any,
          resolutionNotes: 'Reviewed by support.',
          settlementAmount,
        });

      it('does not make a reward payable before tenure when a dispute is dismissed or settled', async () => {
        load({ status: 'DISPUTED', joinedAt: daysAgo(30) });
        await resolve('REJECTED');
        await resolve('SETTLED', 30000);
        const [dismissed, settled] = prisma.rewardTracking.update.mock.calls;
        expect(dismissed[0].data).toMatchObject({ status: 'ELIGIBLE' });
        for (const [{ data }] of [dismissed, settled]) {
          expect(data).not.toHaveProperty('approvedAt');
          expect(data).not.toHaveProperty('approvedById');
        }
        expect(settled[0].data).toMatchObject({
          status: 'ELIGIBLE',
          rewardAmount: 30000,
        });
      });

      it('returns an already paid reward to PAID, so it cannot be paid twice', async () => {
        load({ status: 'DISPUTED', joinedAt: daysAgo(120), paidAt: daysAgo(3) });
        await resolve('REJECTED');
        expect(written().data.status).toBe('PAID');
        await expect(resolve('SETTLED', 30000)).rejects.toThrow('already paid');
      });

      it.each([undefined, 0, -500, NaN])(
        'rejects a settlement amount of %s',
        async (amount) => {
          load({ status: 'DISPUTED', joinedAt: daysAgo(120) });
          await expect(resolve('SETTLED', amount)).rejects.toThrow(
            'settlement amount',
          );
          expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
        },
      );

      it('returns a reward disputed before any hire to POTENTIAL, unless the hire has since happened', async () => {
        const notes = JSON.stringify({ dispute: { priorStatus: 'POTENTIAL' } });
        load({
          status: 'DISPUTED',
          notes,
          referral: { status: 'INTERVIEW', mandate: {} },
        });
        await resolve('REJECTED');
        await expect(resolve('SETTLED', 30000)).rejects.toThrow(
          'no confirmed hire',
        );

        load({ status: 'DISPUTED', notes });
        await resolve('REJECTED');
        const statuses = prisma.rewardTracking.update.mock.calls.map(
          ([arg]: any) => arg.data.status,
        );
        expect(statuses).toEqual(['POTENTIAL', 'ELIGIBLE']);
      });

      it('returns a conflict when raising or resolving loses a race', async () => {
        prisma.rewardTracking.update.mockRejectedValue(staleRow);
        load({ status: 'DISPUTED' });
        await expect(resolve('UPHELD')).rejects.toThrow(ConflictException);

        load({ status: 'APPROVED' });
        await expect(
          svc.raiseDispute(
            'rew-1',
            { orgId: 'org-1', userType: 'COMPANY_ADMIN' },
            { reason: 'OTHER' as any, details: 'Raised during settlement.' },
          ),
        ).rejects.toThrow(ConflictException);
      });
    });

    describe('confirmJoining', () => {
      const hr = { userId: 'hr-1', orgId: 'org-1', role: 'HR' };
      const day = (days: number) => daysAgo(days).toISOString().slice(0, 10);

      it('records the date and who confirmed it', async () => {
        load();
        await svc.confirmJoining('rew-1', hr, day(10));
        expect(written()).toEqual({
          where: { id: 'rew-1', status: 'PENDING_APPROVAL', joinedAt: null },
          data: { joinedAt: new Date(day(10)) },
        });
        expect(audit.logSafe).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'REWARD_JOINING_CONFIRMED',
            userId: 'hr-1',
            orgId: 'org-1',
          }),
        );
      });

      it.each([
        ['another company', { ...hr, orgId: 'org-2' }],
        ['a hiring manager', { ...hr, role: 'HIRING_MANAGER' }],
        ['a scout', { userId: 'rec-1' }],
        ['a support rep', { userId: 's-1', role: 'SUPPORT_REP' }],
        ['an admin with no company', { userId: 'a-1', role: 'ADMIN' }],
      ])('refuses %s', async (_name, actor) => {
        load();
        await expect(
          svc.confirmJoining('rew-1', actor, day(10)),
        ).rejects.toThrow(ForbiddenException);
      });

      it.each([
        ['in the future', day(-3), 'future'],
        ['before the referral', day(201), 'before the candidate was referred'],
        ['not a real date', 'soon', 'not valid'],
      ])('rejects a date %s', async (_name, date, message) => {
        load();
        await expect(svc.confirmJoining('rew-1', hr, date)).rejects.toThrow(
          message,
        );
      });

      it.each(['POTENTIAL', 'PAID', 'CANCELLED'])(
        'rejects a %s reward',
        async (status) => {
          load({ status });
          await expect(
            svc.confirmJoining('rew-1', hr, day(10)),
          ).rejects.toThrow(BadRequestException);
        },
      );

      it('lets only support change a confirmed date', async () => {
        load({ joinedAt: new Date(day(10)) });
        await svc.confirmJoining('rew-1', hr, day(10)); // same date: no change
        expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
        await expect(
          svc.confirmJoining('rew-1', hr, day(100)),
        ).rejects.toThrow(ConflictException);
        await svc.confirmJoining('rew-1', support, day(20));
        expect(written().data.joinedAt).toEqual(new Date(day(20)));
      });
    });

    it('tells the company when each reward becomes payable', async () => {
      (service as any).prisma.rewardTracking.findMany.mockResolvedValue([
        { id: 'joined', joinedAt: new Date('2026-09-01') },
        { id: 'not-joined', joinedAt: null },
      ]);

      const [joined, notJoined] = await service.getCompanyRewards('org-1');

      expect(joined.payableFrom).toEqual(new Date('2026-11-30'));
      expect(joined.tenureDays).toBe(REWARD_TENURE_DAYS);
      expect(notJoined.payableFrom).toBeNull();
    });

    describe('reward amounts', () => {
      it('ignores an offer in a different currency from the mandate', () => {
        const offer = { fixedAnnual: 2000000, variableAnnual: 100000 };
        expect(getHiredAnnualSalary({ ...offer, currency: 'INR' }, 'INR')).toBe(
          2100000,
        );
        expect(
          getHiredAnnualSalary({ ...offer, currency: 'INR' }, 'USD'),
        ).toBeNull();
        expect(getHiredAnnualSalary(null, 'INR')).toBeNull();
      });

      it("only reads the salary from this referral's own offer", async () => {
        prisma.referral.findUnique.mockResolvedValue({
          id: 'ref-1',
          mandate: { orgId: 'org-1', referralRewardAmount: 50000 },
        });
        await svc.triggerRewardEligibility('ref-1');
        const { include } = prisma.referral.findUnique.mock.calls[0][0];
        expect(include.candidateProfile.include.applications.where).toEqual({
          status: 'SELECTED',
          referralId: 'ref-1',
        });
      });
    });
  });
});

describe('the bounty a scout was promised', () => {
  /** The role after the company cut the bounty and changed its currency. */
  const editedRole = {
    id: 'mandate-1',
    orgId: 'org-1',
    title: 'Engineer',
    referralRewardAmount: 5000,
    referralRewardType: 'FIXED',
    currency: 'USD',
    compensationMin: 1000000,
    compensationMax: 2000000,
  };
  const agreed = { agreedRewardAmount: 50000, agreedRewardType: 'FIXED', agreedCurrency: 'INR' };
  const legacy = { agreedRewardAmount: null, agreedRewardType: null, agreedCurrency: null };

  it('is copied from the role, with zero for a role that has no bounty', () => {
    expect(agreedRewardTerms(editedRole)).toEqual({
      agreedRewardAmount: 5000,
      agreedRewardType: 'FIXED',
      agreedCurrency: 'USD',
    });
    // Never null: that would mean "use the role's current terms"
    expect(agreedRewardTerms({ referralRewardAmount: null }).agreedRewardAmount).toBe(0);
  });

  it('is used instead of the role, except for referrals older than the saved terms', () => {
    expect(withAgreedReward(agreed, editedRole)).toMatchObject({
      referralRewardAmount: 50000,
      referralRewardType: 'FIXED',
      currency: 'INR',
      compensationMin: 1000000,
    });
    expect(withAgreedReward(legacy, editedRole)).toBe(editedRole);
  });

  it('stays zero when a bounty is added to the role later', () => {
    const terms = withAgreedReward({ ...agreed, agreedRewardAmount: 0 }, editedRole);
    expect(calculateReferralReward(terms)).toBe(0);
  });

  it('keeps an agreed percentage when the role switches to a fixed amount', () => {
    const terms = withAgreedReward(
      { agreedRewardAmount: 10, agreedRewardType: 'PERCENTAGE', agreedCurrency: 'INR' },
      editedRole,
    );
    expect(calculateReferralReward(terms, 2000000)).toBe(200000);
  });

  it.each([
    ['a new referral keeps its own terms', agreed, { rewardAmount: 50000, currency: 'INR' }],
    ['an older referral uses the role', legacy, { rewardAmount: 5000, currency: 'USD' }],
  ])('becomes the payout: %s', async (_name, saved, expected) => {
    const create = jest.fn(async ({ data }: any) => data);
    const service = new RewardsService({
      referral: {
        findUnique: jest.fn(async () => ({
          id: 'ref-1',
          recruiterId: 'rec-1',
          mandateId: 'mandate-1',
          candidateProfile: { applications: [] },
          mandate: editedRole,
          ...saved,
        })),
      },
      rewardTracking: { findUnique: jest.fn(async () => null), create },
    } as any);

    await service.triggerRewardEligibility('ref-1');

    expect(create.mock.calls[0][0].data).toMatchObject(expected);
  });
});

describe('createPaymentRef', () => {
  it('never repeats, even for payments made in the same millisecond', () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const refs = Array.from({ length: 2000 }, createPaymentRef);
    jest.restoreAllMocks();

    expect(new Set(refs).size).toBe(refs.length);
    expect(refs[0]).toMatch(/^PAY-[0-9A-F]{20}$/);
  });
});

describe("a scout's pipeline potential", () => {
  const mandate = (over: Record<string, any> = {}) => ({
    referralRewardAmount: 50000,
    referralRewardType: 'FIXED',
    currency: 'INR',
    compensationMin: null,
    compensationMax: null,
    ...over,
  });
  const potential = async (...referrals: any[]) => {
    const service = new RewardsService(
      prismaClient({
        recruiterProfile: prismaTable([{ id: 'scout-1', auth0Sub: 'auth0|scout' }]),
        referral: prismaTable(
          referrals.map((referral) => ({
            recruiterId: 'scout-1',
            status: 'ACTIVATED',
            reward: null,
            agreedRewardAmount: null,
            agreedRewardType: null,
            agreedCurrency: null,
            mandate: mandate(),
            ...referral,
          })),
        ),
      }),
    );
    const { pipelinePotential, pipelineByCurrency } = await service.getRecruiterRewards('auth0|scout');
    return { pipelinePotential, pipelineByCurrency };
  };

  it('counts referrals still in progress, not those that ended or already have a reward', async () => {
    // A different amount for each, so the total shows which ones were counted
    const paying = (referralRewardAmount: number, over: Record<string, any>) => ({
      ...over,
      mandate: mandate({ referralRewardAmount }),
    });
    const result = await potential(
      paying(1, { status: 'ACTIVATED' }),
      paying(20, { status: 'INTERVIEW' }),
      paying(300, { status: 'REJECTED' }),
      paying(4000, { status: 'WITHDRAWN' }),
      paying(50000, { status: 'CANDIDATE_DECLINED' }),
      paying(600000, { status: 'HIRED', reward: { id: 'rew-1' } }),
      paying(7000000, { recruiterId: 'scout-2' }),
    );
    expect(result.pipelinePotential).toBe(21);
  });

  it('turns a percentage into money, and keeps currencies apart', async () => {
    const percentage = { referralRewardAmount: 10, referralRewardType: 'PERCENTAGE' };
    const result = await potential(
      { mandate: mandate({ ...percentage, compensationMin: 1000000, compensationMax: 2000000 }) },
      { mandate: mandate({ ...percentage, currency: 'USD', compensationMax: 90000 }) },
      // No salary range, so there is nothing to take 10% of
      { mandate: mandate(percentage) },
    );
    expect(result).toEqual({
      pipelinePotential: 150000,
      pipelineByCurrency: [
        { currency: 'INR', amount: 150000 },
        { currency: 'USD', amount: 9000 },
      ],
    });
  });

  it('uses the bounty the scout was promised', async () => {
    const agreed = { agreedRewardAmount: 700, agreedRewardType: 'FIXED', agreedCurrency: 'USD' };
    expect(await potential(agreed)).toEqual({
      pipelinePotential: 0,
      pipelineByCurrency: [{ currency: 'USD', amount: 700 }],
    });
  });

  it('never shows a percentage as an amount of money', () => {
    const percentage = { referralRewardAmount: 8, referralRewardType: 'PERCENTAGE' };
    expect(estimatedReward(percentage as any)).toBe(0);
    expect(estimatedReward({ ...percentage, compensationMin: 100000 } as any)).toBe(8000);
  });
});
