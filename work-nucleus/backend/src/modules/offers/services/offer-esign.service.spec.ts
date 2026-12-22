import { MandateStatus, OfferStatus } from '@prisma/client';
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
            status: 'ACTIVE',
          },
        }),
      },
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
