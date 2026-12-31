import { Prisma } from '@prisma/client';

/** What the earlier attempt left on the row. Its stage history and interview feedback stay. */
const FRESH_START = {
  status: 'ACTIVE',
  rejectionReason: null,
  selectionNotes: null,
  coverLetter: null,
  completedAt: null,
  totalScore: null,
  aiSummary: null,
  aiMatchScore: null,
  aiMatchSummary: null,
  candidateProfileId: null,
  referralId: null,
  sourceType: null,
  guestConfirmTokenHash: null,
  guestConfirmExpiresAt: null,
  guestConfirmProfileId: null,
  guestConfirmedAt: null,
  guestResumeUrl: null,
} satisfies Prisma.CandidateApplicationUncheckedUpdateManyInput;

/** The fields to write when an application its owner withdrew starts again. */
export function reopenedApplication(now = new Date()) {
  return { ...FRESH_START, appliedAt: now, stageEnteredAt: now };
}

/**
 * Saves someone's application and puts them in the first stage.
 *
 * A person has one row per role, so applying again after withdrawing reuses that row. Applying
 * twice without withdrawing fails with Prisma's P2002, also when both arrive together.
 */
export async function saveApplication(
  tx: Prisma.TransactionClient,
  data: Prisma.CandidateApplicationUncheckedCreateInput & {
    candidateId: string;
    hiringPlanId: string;
  },
): Promise<{ id: string }> {
  const { candidateId, hiringPlanId } = data;
  const now = new Date();
  const { count } = await tx.candidateApplication.updateMany({
    where: { candidateId, hiringPlanId, status: 'WITHDRAWN' },
    data: { ...reopenedApplication(now), ...data } as Prisma.CandidateApplicationUpdateManyMutationInput,
  });
  const saved =
    count === 0
      ? await tx.candidateApplication.create({ data, select: { id: true } })
      : await tx.candidateApplication.findUniqueOrThrow({
          where: { candidateId_hiringPlanId: { candidateId, hiringPlanId } },
          select: { id: true },
        });
  if (count > 0) {
    await tx.candidateStageHistory.updateMany({
      where: { applicationId: saved.id, exitedAt: null },
      data: { exitedAt: now },
    });
  }
  if (data.currentStageId) {
    await tx.candidateStageHistory.create({
      data: { applicationId: saved.id, stageId: data.currentStageId },
    });
  }
  return saved;
}
