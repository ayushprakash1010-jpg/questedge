import { BadRequestException } from '@nestjs/common';
import { OfferStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export async function expireOfferIfNeeded<
  T extends { id: string; status: OfferStatus; expiresAt?: Date | string | null },
>(prisma: PrismaService, offer: T): Promise<T> {
  if (
    offer.expiresAt &&
    new Date(offer.expiresAt).getTime() < Date.now() &&
    (offer.status === OfferStatus.SENT || offer.status === OfferStatus.VIEWED)
  ) {
    await prisma.offer.update({
      where: { id: offer.id },
      data: { status: OfferStatus.EXPIRED },
    });
    return { ...offer, status: OfferStatus.EXPIRED };
  }
  return offer;
}

export async function assertOfferCanRespond<
  T extends { id: string; status: OfferStatus; expiresAt?: Date | string | null },
>(prisma: PrismaService, offer: T, actionLabel: string): Promise<T> {
  const current = await expireOfferIfNeeded(prisma, offer);
  if (current.status === OfferStatus.EXPIRED) {
    throw new BadRequestException('Offer has expired');
  }
  if (
    current.status !== OfferStatus.SENT &&
    current.status !== OfferStatus.VIEWED
  ) {
    throw new BadRequestException(
      `Offer cannot be ${actionLabel} in status ${current.status}`,
    );
  }
  return current;
}
