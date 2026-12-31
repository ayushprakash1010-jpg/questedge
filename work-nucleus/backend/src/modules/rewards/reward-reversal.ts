import { ConflictException } from '@nestjs/common';
import { Prisma, ReferralStatus, RewardStatus } from '@prisma/client';

const REWARD_IS_SETTLED =
  "This candidate's referral reward has already been approved, paid, disputed or confirmed, so they can't be moved out of Selected here. Nothing was changed. Please contact QuestEdge support.";

/** Statuses that make a scout's reward due. */
export function isHiredStatus(status?: string | null): boolean {
  return status === ReferralStatus.SELECTED || status === ReferralStatus.HIRED;
}

/**
 * Undoes the reward request when a company moves a candidate back out of Selected. Run it inside
 * the transaction that moves them, so a refusal also cancels the move.
 *
 * The reward goes back to POTENTIAL, as it was before the selection. CANCELLED would be final: if
 * the same candidate were selected again, the scout would never be paid.
 *
 * Money that someone has already approved, paid or disputed is never changed here.
 *
 * @returns whether a reward was changed. Repeating the call changes nothing.
 */
export async function reverseRewardForDeselection(
  tx: Prisma.TransactionClient,
  referralId: string,
): Promise<boolean> {
  const reward = await tx.rewardTracking.findUnique({
    where: { referralId },
    select: { id: true, status: true, joinedAt: true },
  });
  if (
    !reward ||
    reward.status === RewardStatus.POTENTIAL ||
    reward.status === RewardStatus.CANCELLED
  ) {
    return false;
  }
  if (reward.status !== RewardStatus.PENDING_APPROVAL || reward.joinedAt) {
    throw new ConflictException(REWARD_IS_SETTLED);
  }
  // Support has established that this person was hired, whatever the pipeline says
  const confirmedHire = await tx.hireBypassFlag.findFirst({
    where: { referralId, resolution: 'CONFIRMED_HIRE' },
    select: { id: true },
  });
  if (confirmedHire) throw new ConflictException(REWARD_IS_SETTLED);

  // The status is checked again in the write, in case support approves it at the same moment
  const { count } = await tx.rewardTracking.updateMany({
    where: { id: reward.id, status: RewardStatus.PENDING_APPROVAL, joinedAt: null },
    data: { status: RewardStatus.POTENTIAL, eligibleAt: null, hiredAt: null },
  });
  if (count !== 1) throw new ConflictException(REWARD_IS_SETTLED);
  return true;
}
