import { createHash, randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';

const GUEST_CONFIRM_DAYS = 7;

export function hashGuestConfirmToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A one-time link for a guest application. Only its hash is stored. */
export function newGuestConfirmation(candidateProfileId: string) {
  const token = randomBytes(32).toString('hex');
  return {
    token,
    fields: {
      guestConfirmTokenHash: hashGuestConfirmToken(token),
      guestConfirmExpiresAt: new Date(Date.now() + GUEST_CONFIRM_DAYS * 24 * 60 * 60 * 1000),
      guestConfirmProfileId: candidateProfileId,
    },
  };
}

/** Puts the resume sent with a guest application on file, now that its sender is confirmed. */
export async function releaseGuestResume(
  tx: Prisma.TransactionClient,
  application: { id: string; candidateId: string; guestResumeUrl?: string | null },
): Promise<void> {
  if (!application.guestResumeUrl) return;
  await tx.candidate.update({
    where: { id: application.candidateId },
    data: { resumeUrl: application.guestResumeUrl },
  });
  await tx.candidateApplication.update({
    where: { id: application.id },
    data: { guestResumeUrl: null },
  });
}
