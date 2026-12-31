import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { RewardStatus } from '@prisma/client';
import { PlatformMarketplaceService } from './platform-marketplace.service';

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000);

describe('PlatformMarketplaceService - Reward Settlement', () => {
  function buildService() {
    const prisma: any = {
      rewardTracking: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      auditLog: {
        create: jest.fn(),
      },
      $transaction: jest.fn(async (arg: any) =>
        typeof arg === 'function' ? arg(prisma) : Promise.all(arg),
      ),
    };
    const svc = new PlatformMarketplaceService(prisma, {} as any);
    return { svc, prisma };
  }

  it('settles an APPROVED reward to PAID with custom paymentRef and logs audit trail', async () => {
    const { svc, prisma } = buildService();
    prisma.rewardTracking.findUnique.mockResolvedValue({
      id: 'rew-1',
      orgId: 'org-1',
      status: RewardStatus.APPROVED,
      rewardAmount: 50000,
      joinedAt: daysAgo(90),
      notes: JSON.stringify({ history: [{ action: 'APPROVED' }] }),
      recruiter: { id: 'rec-1', name: 'Chandra Pradhan', email: 'chandra@example.com' },
    });
    prisma.rewardTracking.update.mockImplementation(async ({ data }: any) => ({
      id: 'rew-1',
      ...data,
    }));

    const res = await svc.settleReward('rew-1', 'admin-1', {
      paymentRef: 'UTR-NEFT-987654',
      notes: 'Settled via NEFT batch',
    });

    expect(res.status).toBe(RewardStatus.PAID);
    expect(res.paymentRef).toBe('UTR-NEFT-987654');
    const updateArg = prisma.rewardTracking.update.mock.calls[0][0];
    const parsedNotes = JSON.parse(updateArg.data.notes);
    expect(parsedNotes.history).toHaveLength(2);
    expect(parsedNotes.history[1]).toEqual(
      expect.objectContaining({
        action: 'PAYOUT_SETTLED',
        actorId: 'admin-1',
        paymentRef: 'UTR-NEFT-987654',
        notes: 'Settled via NEFT batch',
      }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: 'org-1',
          userId: 'admin-1',
          action: 'REWARD_PAYOUT_SETTLED',
          entityId: 'rew-1',
        }),
      }),
    );
  });

  it('auto-generates PAY reference when paymentRef is omitted', async () => {
    const { svc, prisma } = buildService();
    prisma.rewardTracking.findUnique.mockResolvedValue({
      id: 'rew-2',
      orgId: 'org-1',
      status: RewardStatus.APPROVED,
      rewardAmount: 50000,
      joinedAt: daysAgo(90),
      notes: null,
      recruiter: { id: 'rec-1', name: 'Chandra', email: 'c@example.com' },
    });
    prisma.rewardTracking.update.mockImplementation(async ({ data }: any) => ({
      id: 'rew-2',
      ...data,
    }));

    const res = await svc.settleReward('rew-2', 'admin-1', {});
    expect(res.paymentRef).toMatch(/^PAY-[0-9A-F]{20}$/);
  });

  it('throws NotFoundException or BadRequestException when reward is missing or not APPROVED', async () => {
    const { svc, prisma } = buildService();
    prisma.rewardTracking.findUnique.mockResolvedValueOnce(null);
    await expect(svc.settleReward('missing', 'admin-1', {})).rejects.toThrow(
      NotFoundException,
    );

    prisma.rewardTracking.findUnique.mockResolvedValueOnce({
      id: 'rew-3',
      status: RewardStatus.PENDING_APPROVAL,
    });
    await expect(svc.settleReward('rew-3', 'admin-1', {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it('lists the joining date and when each reward becomes payable', async () => {
    const { svc, prisma } = buildService();
    const row = {
      recruiter: {},
      referral: { mandate: { organization: {} }, candidateProfile: {} },
    };
    prisma.rewardTracking.findMany.mockResolvedValue([
      { ...row, id: 'joined', joinedAt: new Date('2026-09-01') },
      { ...row, id: 'not-joined', joinedAt: null },
    ]);
    prisma.rewardTracking.count.mockResolvedValue(2);

    const { data } = await svc.listRewards({ isAdmin: true });

    expect(data[0]).toMatchObject({
      joinedAt: new Date('2026-09-01'),
      payableFrom: new Date('2026-11-30'),
      tenureDays: 90,
    });
    expect(data[1]).toMatchObject({ joinedAt: null, payableFrom: null });
  });

  describe('payout gate', () => {
    const approved = (over: any = {}) => ({
      id: 'rew-1',
      orgId: 'org-1',
      status: RewardStatus.APPROVED,
      rewardAmount: 50000,
      joinedAt: daysAgo(90),
      paidAt: null,
      notes: null,
      recruiter: null,
      ...over,
    });

    it.each([
      ['joining was never confirmed', { joinedAt: null }],
      ['tenure is one day short', { joinedAt: daysAgo(89) }],
      ['the reward was already paid once', { paidAt: daysAgo(2) }],
      ['the amount is zero', { rewardAmount: 0 }],
      ['the amount is negative', { rewardAmount: -100 }],
    ])('refuses to settle when %s', async (_name, over) => {
      const { svc, prisma } = buildService();
      prisma.rewardTracking.findUnique.mockResolvedValue(approved(over));
      await expect(svc.settleReward('rew-1', 'admin-1', {})).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.rewardTracking.update).not.toHaveBeenCalled();
    });

    it('pays only from APPROVED, and logs nothing for the request that loses a race', async () => {
      const { svc, prisma } = buildService();
      prisma.rewardTracking.findUnique.mockResolvedValue(approved());
      prisma.rewardTracking.update.mockRejectedValue({ code: 'P2025' });
      await expect(svc.settleReward('rew-1', 'admin-1', {})).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.rewardTracking.update.mock.calls[0][0].where).toEqual({
        id: 'rew-1',
        status: RewardStatus.APPROVED,
      });
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });
  });
});
