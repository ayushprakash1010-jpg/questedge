export interface ReferralStatusMeta {
  label: string;
  color: string;
}

// Status badge families — Paper `05b · Components & data`. No indigo / sky /
// purple (purple is reserved for AI).
const WAITING =
  "bg-amber-50 text-amber-800 border-amber-200";
const QUEUED =
  "bg-slate-100 text-slate-700 border-slate-200";
const ADVANCING =
  "bg-teal-50 text-teal-800 border-teal-200";
const POSITIVE =
  "bg-emerald-50 text-emerald-700 border-emerald-200";
const HIRED =
  "bg-emerald-100 text-emerald-800 border-emerald-300";
const CLOSED =
  "bg-slate-50 text-slate-600 border-slate-200";
const DECLINED =
  "bg-rose-50 text-rose-700 border-rose-200";

export const REFERRAL_STATUS_META: Record<string, ReferralStatusMeta> = {
  PENDING_CONSENT: { label: "Awaiting consent", color: WAITING },
  CONSENT_REQUESTED: { label: "Email sent", color: QUEUED },
  CANDIDATE_ACCEPTED: { label: "Accepted", color: POSITIVE },
  ACTIVATED: { label: "In pipeline", color: QUEUED },
  UNDER_REVIEW: { label: "Under review", color: QUEUED },
  SHORTLISTED: { label: "Shortlisted", color: ADVANCING },
  INTERVIEW: { label: "Interview", color: ADVANCING },
  SELECTED: { label: "Selected", color: POSITIVE },
  HIRED: { label: "Hired", color: HIRED },
  REJECTED: { label: "Not selected", color: CLOSED },
  CANDIDATE_DECLINED: { label: "Declined", color: DECLINED },
  WITHDRAWN: { label: "Withdrawn", color: CLOSED },
};

export const APPLICATION_STATUS_META: Record<string, ReferralStatusMeta> = {
  ACTIVE: { label: "In progress", color: QUEUED },
  SUBMITTED: { label: "Submitted", color: QUEUED },
  UNDER_REVIEW: { label: "Under review", color: QUEUED },
  SHORTLISTED: { label: "Shortlisted", color: ADVANCING },
  INTERVIEW: { label: "Interview", color: ADVANCING },
  SELECTED: { label: "Selected", color: POSITIVE },
  HIRED: { label: "Hired", color: HIRED },
  REJECTED: { label: "Not selected", color: CLOSED },
  WITHDRAWN: { label: "Withdrawn", color: CLOSED },
};

function resolveStatusMeta(
  status: string,
  table: Record<string, ReferralStatusMeta>,
): ReferralStatusMeta {
  if (table[status]) return table[status];
  const words = (status || "Unknown")
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .join(" ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return { label, color: CLOSED };
}

/** Formats referral enum statuses consistently across Recruiter and Candidate portal views. */
export function getReferralStatusMeta(status: string): ReferralStatusMeta {
  return resolveStatusMeta(status, REFERRAL_STATUS_META);
}

/** Formats direct application enum statuses consistently across portal views. */
export function getApplicationStatusMeta(status: string): ReferralStatusMeta {
  return resolveStatusMeta(status, APPLICATION_STATUS_META);
}

/**
 * What a company reads in place of a referred candidate's name. The server sends no name, contact
 * details or resume until the candidate accepts the referral.
 */
export function getHiddenCandidateText(
  consentStatus?: string | null,
  referralStatus?: string | null,
): { title: string; hint: string } {
  if (consentStatus === "DECLINED" || referralStatus === "CANDIDATE_DECLINED") {
    return { title: "Candidate declined", hint: "Their details stay private" };
  }
  if (consentStatus === "EXPIRED" || referralStatus === "WITHDRAWN") {
    return { title: "Consent no longer active", hint: "Their details are private" };
  }
  return {
    title: "Awaiting candidate consent",
    hint: "Name, contact details and resume appear once they accept",
  };
}
