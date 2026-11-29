import { BadRequestException } from '@nestjs/common';
import { OfferStatus } from '@prisma/client';
import { OffersService } from './offers.service';

describe('OffersService expiry and status lifecycle', () => {
  const buildService = () => {
    const prisma: any = {
      offer: {
        findFirst: jest.fn(),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'offer-1', ...data })),
      },
    };
    const service = new OffersService(prisma, {} as any, {} as any);
    return { service, prisma };
  };

  it('auto-transitions expired SENT offer to EXPIRED in findByToken', async () => {
    const { service, prisma } = buildService();
    const expiredOffer = {
      id: 'offer-1',
      status: OfferStatus.SENT,
      expiresAt: new Date(Date.now() - 60_000),
    };
    prisma.offer.findFirst.mockResolvedValue(expiredOffer);

    const res = await service.findByToken('tok-1');

    expect(res.status).toBe(OfferStatus.EXPIRED);
    expect(prisma.offer.update).toHaveBeenCalledWith({
      where: { id: 'offer-1' },
      data: { status: OfferStatus.EXPIRED },
    });
  });

  it('rejects candidateDecline on DRAFT or expired SENT offers', async () => {
    const { service, prisma } = buildService();

    prisma.offer.findFirst.mockResolvedValueOnce({
      id: 'offer-draft',
      status: OfferStatus.DRAFT,
      expiresAt: null,
    });
    await expect(
      service.candidateDecline('tok-draft', 'OTHER'),
    ).rejects.toThrow(BadRequestException);

    prisma.offer.findFirst.mockResolvedValueOnce({
      id: 'offer-exp',
      status: OfferStatus.SENT,
      expiresAt: new Date(Date.now() - 60_000),
    });
    await expect(
      service.candidateDecline('tok-exp', 'OTHER'),
    ).rejects.toThrow(/expired/i);
    expect(prisma.offer.update).toHaveBeenCalledWith({
      where: { id: 'offer-exp' },
      data: { status: OfferStatus.EXPIRED },
    });
  });

  it('rejects candidateNegotiate once an offer is expired', async () => {
    const { service, prisma } = buildService();
    prisma.offer.findFirst.mockResolvedValue({
      id: 'offer-exp',
      status: OfferStatus.VIEWED,
      expiresAt: new Date(Date.now() - 60_000),
    });

    await expect(
      service.candidateNegotiate('tok-exp', 'Can we increase base?'),
    ).rejects.toThrow(/expired/i);
  });
});
