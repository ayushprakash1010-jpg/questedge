import { ConsentStatus, Prisma, ReferralStatus } from '@prisma/client';

/**
 * Until a referred candidate agrees, the hiring company may see what they do, not who they are.
 * Everything a company user can read about a referral must go through this file: filter with
 * `CONSENTED_REFERRAL_WHERE`, or load `consent: { select: { status: true } }` and mask.
 */

/** Never consented, whatever the consent row says. */
const NOT_CONSENTED: ReferralStatus[] = [
  ReferralStatus.PENDING_CONSENT,
  ReferralStatus.CONSENT_REQUESTED,
  ReferralStatus.CANDIDATE_DECLINED,
  ReferralStatus.WITHDRAWN,
];

/** A referral only reaches these after consent. Used for old rows that have no consent row. */
const CONSENT_IMPLIED: ReferralStatus[] = [
  ReferralStatus.CANDIDATE_ACCEPTED,
  ReferralStatus.ACTIVATED,
  ReferralStatus.UNDER_REVIEW,
  ReferralStatus.SHORTLISTED,
  ReferralStatus.INTERVIEW,
  ReferralStatus.SELECTED,
  ReferralStatus.HIRED,
];

interface ConsentSource {
  status: string;
  consent?: { status: string } | null;
}

export function hasCandidateConsent(referral: ConsentSource): boolean {
  const status = referral.status as ReferralStatus;
  if (NOT_CONSENTED.includes(status)) return false;
  return referral.consent
    ? referral.consent.status === ConsentStatus.ACCEPTED
    : CONSENT_IMPLIED.includes(status);
}

/** The same rule as `hasCandidateConsent`, as a filter. Put it in `AND` next to other filters. */
export const CONSENTED_REFERRAL_WHERE = {
  status: { notIn: NOT_CONSENTED },
  OR: [
    { consent: { is: { status: ConsentStatus.ACCEPTED } } },
    { consent: { is: null }, status: { in: CONSENT_IMPLIED } },
  ],
} satisfies Prisma.ReferralWhereInput;

/**
 * The same rule as `hasCandidateConsent`, for raw SQL. Pass the two status columns; the second is
 * null when there is no consent row.
 */
export function consentedReferralSql(status: Prisma.Sql, consentStatus: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(
    ${status}::text NOT IN (${Prisma.join(NOT_CONSENTED)})
    AND CASE
      WHEN ${consentStatus} IS NULL THEN ${status}::text IN (${Prisma.join(CONSENT_IMPLIED)})
      ELSE ${consentStatus}::text = ${ConsentStatus.ACCEPTED}
    END
  )`;
}

/** How a company user's notifications and activity refer to the candidate. */
export function companyCandidateName(
  referral: ConsentSource & { candidateProfile?: { name?: string | null } | null },
): string {
  return (hasCandidateConsent(referral) && referral.candidateProfile?.name) || 'a candidate';
}

/** Free text the candidate wrote, or null when it would give away who they are. */
function anonymousText(text: string | null | undefined, name?: string | null): string | null {
  if (!text) return null;
  const hasContact = /@|https?:|www\.|linkedin|(?:\d[\s().-]*){8,}/i.test(text);
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const hasName = (name ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .some((part) => part.length > 2 && words.includes(part));
  return hasContact || hasName ? null : text;
}

/** What a company sees of a candidate who has not consented. Every other field is left out. */
export function anonymousCandidate(
  profile?: {
    name?: string | null;
    headline?: string | null;
    currentDesignation?: string | null;
    experienceYears?: unknown;
    skills?: string[];
  } | null,
) {
  return {
    id: null,
    name: null,
    email: null,
    phone: null,
    resumeUrl: null,
    headline: anonymousText(profile?.headline, profile?.name),
    currentDesignation: anonymousText(profile?.currentDesignation, profile?.name),
    experienceYears: profile?.experienceYears ?? null,
    skills: profile?.skills ?? [],
  };
}

/**
 * A referral as the company may see it. Before consent this also drops the scout's note and the
 * AI texts, which usually name the person.
 */
export function maskReferralForCompany<T extends ConsentSource & { candidateProfile?: any }>(
  referral: T,
) {
  if (hasCandidateConsent(referral)) return { ...referral, isCandidateHidden: false };
  return {
    ...referral,
    isCandidateHidden: true,
    candidateProfileId: null,
    candidateProfile: anonymousCandidate(referral.candidateProfile),
    recruiterNote: null,
    aiSummary: null,
    aiMatchScore: null,
    aiMatchSummary: null,
  };
}
