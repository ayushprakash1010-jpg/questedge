import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RewardStatus } from '@prisma/client';
import { PlatformMarketplaceService } from './platform-marketplace.service';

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
      notes: null,
      recruiter: { id: 'rec-1', name: 'Chandra', email: 'c@example.com' },
    });
    prisma.rewardTracking.update.mockImplementation(async ({ data }: any) => ({
      id: 'rew-2',
      ...data,
    }));

    const res = await svc.settleReward('rew-2', 'admin-1', {});
    expect(res.paymentRef).toMatch(/^PAY-\d{6}$/);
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
});
