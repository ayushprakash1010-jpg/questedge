import {
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  publicApplicationEmployerName,
} from './organization-profile';

/**
 * Offers, background checks and joining records save the employer name the candidate is shown
 * (`employerDisplayName`) when they are created, so a letter or link does not change when the
 * job or client profile is edited later. Read the name through these functions, never from
 * `organization.name`, which is the account that posted the job.
 *
 * Records created before the name was saved have `null`. They get the job's current public
 * employer name instead, which is masked when the job hides its client.
 */

/** Shown when a background check without an offer could be for more than one employer. */
const UNCLEAR_EMPLOYER = 'The hiring company';

export const OFFER_EMPLOYER_SELECT = {
  employerDisplayName: true,
  organization: { select: { name: true } },
  application: { select: { mandate: { select: MANDATE_PUBLIC_EMPLOYER_SELECT } } },
} as const;

export const BGV_EMPLOYER_SELECT = {
  employerDisplayName: true,
  organization: { select: { name: true } },
  offer: { select: OFFER_EMPLOYER_SELECT },
  candidate: {
    select: {
      applications: {
        select: { status: true, mandate: { select: MANDATE_PUBLIC_EMPLOYER_SELECT } },
      },
    },
  },
} as const;

interface OfferEmployerSource {
  employerDisplayName?: string | null;
  organization?: { name?: string | null } | null;
  application?: { mandate?: unknown } | null;
}

interface CandidateEmployerSource {
  applications?: Array<{ status?: string; mandate?: unknown }>;
}

/** Load the offer with `OFFER_EMPLOYER_SELECT`. */
export function offerEmployerName(
  offer: OfferEmployerSource,
  fallback = 'Company',
): string {
  return (
    offer.employerDisplayName ||
    publicApplicationEmployerName(offer.application, offer.organization?.name || fallback)
  );
}

export function joiningEmployerName(joining: {
  employerDisplayName?: string | null;
  offer: OfferEmployerSource;
}): string {
  return joining.employerDisplayName || offerEmployerName(joining.offer);
}

/** Load the profile with `BGV_EMPLOYER_SELECT`. */
export function bgvEmployerName(profile: {
  employerDisplayName?: string | null;
  organization?: { name?: string | null } | null;
  offer?: OfferEmployerSource | null;
  candidate?: CandidateEmployerSource | null;
}): string {
  if (profile.employerDisplayName) return profile.employerDisplayName;
  const account = profile.organization?.name || 'Company';
  if (profile.offer) return offerEmployerName(profile.offer, account);
  return candidateEmployerName(profile.candidate?.applications ?? [], account);
}

/**
 * The employer a candidate is being hired by, going by their applications: selected ones first,
 * then open ones. One account can recruit for several clients, so if these name different
 * employers this does not guess.
 */
function candidateEmployerName(
  applications: NonNullable<CandidateEmployerSource['applications']>,
  fallback: string,
): string {
  const selected = applications.filter(({ status }) => status === 'SELECTED');
  const open = applications.filter(
    ({ status }) => status !== 'REJECTED' && status !== 'WITHDRAWN',
  );
  const relevant = [selected, open, applications].find((list) => list.length > 0) ?? [];
  const names = new Set(
    relevant.map((application) => publicApplicationEmployerName(application, fallback)),
  );
  if (names.size > 1) return UNCLEAR_EMPLOYER;
  return [...names][0] ?? fallback;
}
