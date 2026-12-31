import { ApplicationStatus, Prisma } from '@prisma/client';

/**
 * Keeps a hiring plan's number of filled positions right when an application changes status. Run
 * it in the transaction that changes the status, so the two can't disagree.
 */
export async function countFilledRole(
  tx: Prisma.TransactionClient,
  hiringPlanId: string,
  change: { from: string; to: string },
): Promise<void> {
  const wasFilled = change.from === ApplicationStatus.SELECTED;
  const isFilled = change.to === ApplicationStatus.SELECTED;
  if (wasFilled === isFilled) return;
  await tx.hiringPlan.updateMany({
    // Hires from before every path was counted can be undone too, so never go below zero
    where: { id: hiringPlanId, ...(isFilled ? {} : { filledRoles: { gt: 0 } }) },
    data: { filledRoles: isFilled ? { increment: 1 } : { decrement: 1 } },
  });
}
