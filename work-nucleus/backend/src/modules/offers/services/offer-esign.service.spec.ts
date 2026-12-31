import { MandateStatus, OfferStatus } from '@prisma/client';
import { matchesWhere, prismaTable } from '../../../../test/mocks/prisma-rows';
import { OfferESignService } from './offer-esign.service';

describe('OfferESignService hire sync', () => {
  it('syncs accepted referral offer to CandidateApplication, Referral, RewardTracking, and Mandate FILLED', async () => {
    const mockPrisma: any = {
      offer: {
        update: jest.fn().mockResolvedValue({ id: 'offer-1', status: OfferStatus.ACCEPTED }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'offer-1',
          orgId: 'org-1',
          compensation: { fixedAnnual: 1200000, variableAnnual: 0 },
          application: {
            id: 'app-1',
            candidateId: 'cand-1',
            referralId: 'ref-1',
            mandateId: 'm-1',
            hiringPlanId: 'plan-1',
            status: 'ACTIVE',
          },
        }),
      },
      hiringPlan: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orgSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      candidateApplication: {
        update: jest.fn().mockResolvedValue({ id: 'app-1', status: 'SELECTED' }),
      },
      referral: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ref-1',
          recruiterId: 'rec-1',
          mandateId: 'm-1',
          status: 'SELECTED',
          mandate: {
            id: 'm-1',
            status: MandateStatus.ACTIVE,
            rewardType: 'FIXED',
            rewardAmount: 50000,
            currency: 'INR',
            numberOfOpenings: 1,
          },
        }),
        update: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'HIRED' }),
        count: jest.fn().mockResolvedValue(1),
      },
      rewardTracking: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'rew-1' }),
      },
      mandate: {
        update: jest.fn().mockResolvedValue({ id: 'm-1', status: MandateStatus.FILLED }),
      },
      $transaction: jest.fn((work: any) => work(mockPrisma)),
    };

    const service = new OfferESignService(
      mockPrisma,
      {} as any,
      {} as any,
      {} as any,
      { enqueue: jest.fn().mockResolvedValue(undefined) } as any,
      { initiate: jest.fn() } as any,
      undefined,
    );

    await (service as any).finalizeAcceptedOffer(
      { id: 'offer-1', orgId: 'org-1', application: { candidateId: 'cand-1' } },
      new Date('2026-11-29T10:00:00Z'),
    );

    expect(mockPrisma.candidateApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'app-1' },
        data: expect.objectContaining({ status: 'SELECTED' }),
      }),
    );
    expect(mockPrisma.hiringPlan.updateMany).toHaveBeenCalledWith({
      where: { id: 'plan-1' },
      data: { filledRoles: { increment: 1 } },
    });
    expect(mockPrisma.referral.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ref-1' },
        data: { status: 'HIRED' },
      }),
    );
    expect(mockPrisma.rewardTracking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          referralId: 'ref-1',
          recruiterId: 'rec-1',
          mandateId: 'm-1',
          status: 'PENDING_APPROVAL',
        }),
      }),
    );
    expect(mockPrisma.mandate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm-1' },
        data: expect.objectContaining({ status: MandateStatus.FILLED }),
      }),
    );
  });

  describe('reward amount', () => {
    async function accept(opts: { currency: string; existingReward?: any }) {
      const rewardTracking = {
        findUnique: jest.fn().mockResolvedValue(opts.existingReward ?? null),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      };
      const mandate = {
        // 10% of the salary, or of the 1,500,000 midpoint when there is none
        referralRewardAmount: 10,
        referralRewardType: 'PERCENTAGE',
        compensationMin: 1000000,
        compensationMax: 2000000,
        currency: 'INR',
        status: MandateStatus.FILLED,
      };
      const mockPrisma: any = {
        offer: {
          update: jest.fn(),
          findUnique: jest.fn().mockResolvedValue({
            id: 'offer-1',
            compensation: {
              fixedAnnual: 2000000,
              variableAnnual: 0,
              currency: opts.currency,
            },
            application: { id: 'app-1', referralId: 'ref-1', status: 'SELECTED' },
          }),
        },
        orgSettings: { findUnique: jest.fn().mockResolvedValue(null) },
        referral: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'ref-1',
            recruiterId: 'rec-1',
            mandateId: 'm-1',
            status: 'HIRED',
            mandate,
          }),
        },
        rewardTracking,
        $transaction: jest.fn((work: any) => work(mockPrisma)),
      };
      const service = new OfferESignService(
        mockPrisma,
        {} as any,
        {} as any,
        {} as any,
        { enqueue: jest.fn() } as any,
        { initiate: jest.fn() } as any,
        undefined,
      );
      await (service as any).finalizeAcceptedOffer(
        { id: 'offer-1', orgId: 'org-1', application: { candidateId: 'cand-1' } },
        new Date('2026-12-25T10:00:00Z'),
      );
      return rewardTracking;
    }

    it('uses the accepted salary only when it is in the mandate currency', async () => {
      const sameCurrency = await accept({ currency: 'INR' });
      expect(sameCurrency.create.mock.calls[0][0].data.rewardAmount).toBe(200000);

      const otherCurrency = await accept({ currency: 'USD' });
      expect(otherCurrency.create.mock.calls[0][0].data).toMatchObject({
        rewardAmount: 150000,
        currency: 'INR',
      });
    });

    it('never reopens a reward that was approved after it was read', async () => {
      const rewardTracking = await accept({
        currency: 'INR',
        existingReward: { id: 'rew-1', status: 'PENDING_APPROVAL' },
      });

      // The write itself is limited to open rewards, so it matches nothing here
      expect(rewardTracking.updateMany.mock.calls[0][0].where).toEqual({
        id: 'rew-1',
        status: { in: ['POTENTIAL', 'PENDING_APPROVAL'] },
      });
      expect(rewardTracking.update).not.toHaveBeenCalled();
      expect(rewardTracking.create).not.toHaveBeenCalled();
    });
  });

  it('prevents duplicate finalization and logs error on late SIGNED after EXPIRED via atomic updateMany', async () => {
    const queue = { enqueue: jest.fn().mockResolvedValue(undefined) };
    const mockPrisma: any = {
      offer: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'offer-2', status: OfferStatus.EXPIRED }),
      },
      orgSettings: { findUnique: jest.fn() },
    };

    const service = new OfferESignService(
      mockPrisma,
      {} as any,
      {} as any,
      {} as any,
      queue as any,
      { initiate: jest.fn() } as any,
      undefined,
    );
    const errorSpy = jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    const result = await (service as any).finalizeAcceptedOffer(
      { id: 'offer-2', orgId: 'org-1', application: { candidateId: 'cand-1' } },
      new Date('2026-12-22T10:00:00Z'),
    );

    expect(mockPrisma.offer.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'offer-2',
          status: { in: [OfferStatus.SENT, OfferStatus.VIEWED] },
        },
      }),
    );
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('EXPIRED'));
    expect(result?.status).toBe(OfferStatus.EXPIRED);
  });
});

describe('accepting an offer in the portal', () => {
  const MINUTE = 60_000;
  let offer: any;
  let emails: { to: string; code: string }[];
  let emailWorks: boolean;
  let service: OfferESignService;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-30T10:00:00Z') });
    emails = [];
    emailWorks = true;
    offer = {
      id: 'offer-1',
      orgId: 'org-1',
      status: 'SENT',
      candidateToken: 'tok',
      expiresAt: null,
      negotiationLog: [],
      acceptCodeHash: null,
      acceptCodeSentAt: null,
      acceptCodeExpiresAt: null,
      acceptCodeAttempts: 0,
      acceptedIp: null,
      acceptedUserAgent: null,
    };
    const write = ({ where, data }: any) => {
      if (!matchesWhere(offer, where)) return { count: 0 };
      for (const [key, value] of Object.entries<any>(data)) {
        offer[key] = value?.increment ? offer[key] + value.increment : value;
      }
      return { count: 1 };
    };
    const application = {
      candidateId: 'cand-1',
      // Company staff can edit the first address, but not the candidate's own account
      candidate: { name: 'Asha Rao', email: 'edited@example.com' },
      candidateProfile: { email: 'asha@example.com' },
    };
    const prisma: any = {
      offer: {
        findFirst: jest.fn(async ({ where }: any) =>
          matchesWhere(offer, where) ? { ...offer, application } : null,
        ),
        findUnique: jest.fn(async () => ({ ...offer })),
        update: jest.fn(async (args: any) => write(args)),
        updateMany: jest.fn(async (args: any) => write(args)),
      },
      orgSettings: prismaTable([]),
    };
    const email = {
      sendNotificationEmail: jest.fn(async (to: string, _subject: string, body: string) => {
        if (emailWorks) emails.push({ to, code: /\b\d{6}\b/.exec(body)![0] });
        return emailWorks;
      }),
    };
    service = new OfferESignService(
      prisma,
      {} as any,
      {} as any,
      {} as any,
      { enqueue: jest.fn() } as any,
      {} as any,
      undefined,
      email as any,
    );
    jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const accept = (code: string) =>
    service.acceptViaPortal('tok', {
      signerName: ' Asha Rao ',
      code,
      ipAddress: '203.0.113.7',
      userAgent: 'Firefox',
    });
  const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

  it('needs the code emailed to the candidate, and records who accepted and from where', async () => {
    const sent = await service.sendAcceptCode('tok');
    expect(sent).toEqual({ sentTo: 'a***@example.com', expiresInSec: 600 });
    expect(emails).toEqual([{ to: 'asha@example.com', code: expect.any(String) }]);
    expect(JSON.stringify([sent, offer])).not.toContain(emails[0].code);

    await accept(emails[0].code);

    expect(offer).toMatchObject({
      status: 'ACCEPTED',
      acceptedIp: '203.0.113.7',
      acceptedUserAgent: 'Firefox',
      acceptCodeHash: null,
    });
    expect(offer.negotiationLog).toEqual([
      {
        type: 'ACCEPT_PORTAL',
        signerName: 'Asha Rao',
        confirmedEmail: 'asha@example.com',
        at: '2026-12-30T10:00:00.000Z',
      },
    ]);
  });

  it('is refused with the link alone', async () => {
    await expect(accept('123456')).rejects.toThrow('request a confirmation code');
    expect(offer.status).toBe('SENT');
  });

  it('is refused with a wrong, expired or replaced code', async () => {
    await service.sendAcceptCode('tok');
    const first = emails[0].code;
    await expect(accept(wrong(first))).rejects.toThrow('not correct');

    jest.advanceTimersByTime(10 * MINUTE + 1);
    await expect(accept(first)).rejects.toThrow('expired');

    await service.sendAcceptCode('tok');
    const second = emails[1].code;
    if (second !== first) await expect(accept(first)).rejects.toThrow('not correct');
    await accept(second);
    expect(offer.status).toBe('ACCEPTED');
  });

  it('locks after ten wrong codes, even when they are sent together or a new code is asked for', async () => {
    await service.sendAcceptCode('tok');
    const { code } = emails[0];
    const guesses = await Promise.allSettled(Array.from({ length: 15 }, () => accept(wrong(code))));

    expect(guesses.every(({ status }) => status === 'rejected')).toBe(true);
    expect(offer.acceptCodeAttempts).toBe(10);
    await expect(accept(code)).rejects.toThrow('Too many incorrect codes');
    jest.advanceTimersByTime(MINUTE);
    await expect(service.sendAcceptCode('tok')).rejects.toThrow('Too many incorrect codes');
    expect(offer.status).toBe('SENT');
  });

  it('emails one code when the button is clicked twice', async () => {
    const clicks = await Promise.allSettled([
      service.sendAcceptCode('tok'),
      service.sendAcceptCode('tok'),
    ]);
    expect(clicks.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(emails).toHaveLength(1);
  });

  it('says so in production when the email fails, and lets them try again at once', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      emailWorks = false;
      await expect(service.sendAcceptCode('tok')).rejects.toThrow("couldn't email");
      emailWorks = true;
      await service.sendAcceptCode('tok');
    } finally {
      process.env.NODE_ENV = env;
    }
    expect(emails).toHaveLength(1);
    expect(JSON.stringify((service as any).logger.warn.mock.calls)).not.toMatch(/\d{6}/);
  });

  it.each(['DRAFT', 'ACCEPTED', 'DECLINED', 'EXPIRED'])('sends no code for a %s offer', async (status) => {
    offer.status = status;
    await expect(service.sendAcceptCode('tok')).rejects.toThrow();
    expect(emails).toEqual([]);
  });
});
