import { OwnershipStatus, Prisma, SourceType } from '@prisma/client';

/** Load these on a claim to use the checks below. */
export const CLAIM_REFERRAL_INCLUDE = {
  referral: {
    select: {
      id: true,
      status: true,
      consent: { select: { id: true, status: true, expiresAt: true } },
    },
  },
} satisfies Prisma.ClaimScopeInclude;

interface ClaimWithReferral {
  status: string;
  sourceType: string;
  ownershipExpiresAt: Date | string;
  referral?: {
    status?: string | null;
    consent?: { status?: string | null; expiresAt?: Date | string | null } | null;
  } | null;
}

/** The scout's invitation ran out before the candidate answered it. */
export function isUnansweredInviteExpired(
  claim?: ClaimWithReferral | null,
  now = Date.now(),
): boolean {
  const consent = claim?.referral?.consent;
  return (
    claim?.referral?.status === 'PENDING_CONSENT' &&
    consent?.status === 'PENDING' &&
    Boolean(consent.expiresAt) &&
    new Date(consent.expiresAt!).getTime() < now
  );
}

/** Whether the claim still decides who represents the candidate for this job. */
export function isClaimInForce(
  claim?: ClaimWithReferral | null,
  now = Date.now(),
): boolean {
  if (!claim || claim.status !== OwnershipStatus.ACTIVE) return false;
  if (new Date(claim.ownershipExpiresAt).getTime() <= now) return false;
  if (isUnansweredInviteExpired(claim, now)) return false;
  return !['CANDIDATE_DECLINED', 'WITHDRAWN'].includes(claim.referral?.status ?? '');
}

/** The candidate made this claim by applying, rather than through a scout. */
export function isOwnApplicationClaim(claim?: { sourceType: string } | null): boolean {
  return (
    claim?.sourceType === SourceType.DIRECT_APPLICATION ||
    claim?.sourceType === SourceType.RECRUITER_SELF_APPLY
  );
}

/** Records that the candidate applied for this job themselves. */
export async function claimForDirectApplication(
  tx: Prisma.TransactionClient,
  params: {
    candidateProfileId: string;
    mandateId: string;
    orgId: string;
    ownershipPeriodDays?: number | null;
    sourceType?: SourceType;
  },
): Promise<void> {
  const { candidateProfileId, mandateId, orgId } = params;
  const ownershipExpiresAt = new Date();
  ownershipExpiresAt.setDate(
    ownershipExpiresAt.getDate() + (params.ownershipPeriodDays || 90),
  );
  const claim = {
    sourceType: params.sourceType ?? SourceType.DIRECT_APPLICATION,
    status: OwnershipStatus.ACTIVE,
    ownershipExpiresAt,
  };
  await tx.claimScope.upsert({
    where: { candidateProfileId_mandateId: { candidateProfileId, mandateId } },
    update: {
      ...claim,
      ownedByRecruiterId: null,
      referralId: null,
      ownershipStartsAt: new Date(),
    },
    create: { ...claim, candidateProfileId, mandateId, orgId },
  });
}
