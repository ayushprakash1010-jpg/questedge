export interface ReferralStatusMeta {
  label: string;
  color: string;
}

export const REFERRAL_STATUS_META: Record<string, ReferralStatusMeta> = {
  PENDING_CONSENT: { label: "Awaiting Consent", color: "bg-amber-50 text-amber-700 border-amber-200" },
  CONSENT_REQUESTED: { label: "Email Sent", color: "bg-blue-50 text-blue-700 border-blue-200" },
  CANDIDATE_ACCEPTED: { label: "Accepted", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  ACTIVATED: { label: "In Pipeline", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  UNDER_REVIEW: { label: "Under Review", color: "bg-sky-50 text-sky-700 border-sky-200" },
  SHORTLISTED: { label: "Shortlisted", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  INTERVIEW: { label: "Interview", color: "bg-purple-50 text-purple-700 border-purple-200" },
  SELECTED: { label: "Selected", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  HIRED: { label: "Hired", color: "bg-emerald-50 text-emerald-800 border-emerald-300" },
  REJECTED: { label: "Not Selected", color: "bg-slate-100 text-slate-600 border-slate-200" },
  CANDIDATE_DECLINED: { label: "Declined", color: "bg-rose-50 text-rose-600 border-rose-200" },
  WITHDRAWN: { label: "Withdrawn", color: "bg-slate-100 text-slate-500 border-slate-200" },
};

export const APPLICATION_STATUS_META: Record<string, ReferralStatusMeta> = {
  ACTIVE: { label: "In Progress", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  SUBMITTED: { label: "Submitted", color: "bg-sky-50 text-sky-700 border-sky-200" },
  UNDER_REVIEW: { label: "Under Review", color: "bg-sky-50 text-sky-700 border-sky-200" },
  SHORTLISTED: { label: "Shortlisted", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  INTERVIEW: { label: "Interview", color: "bg-purple-50 text-purple-700 border-purple-200" },
  SELECTED: { label: "Selected", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  HIRED: { label: "Hired", color: "bg-emerald-50 text-emerald-800 border-emerald-300" },
  REJECTED: { label: "Not Selected", color: "bg-rose-50 text-rose-600 border-rose-200" },
  WITHDRAWN: { label: "Withdrawn", color: "bg-slate-100 text-slate-500 border-slate-200" },
};

function resolveStatusMeta(
  status: string,
  table: Record<string, ReferralStatusMeta>,
): ReferralStatusMeta {
  if (table[status]) return table[status];
  const label = (status || "Unknown")
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return { label, color: "bg-slate-50 text-slate-600 border-slate-200" };
}

/** Formats referral enum statuses consistently across Recruiter and Candidate portal views. */
export function getReferralStatusMeta(status: string): ReferralStatusMeta {
  return resolveStatusMeta(status, REFERRAL_STATUS_META);
}

/** Formats direct application enum statuses consistently across portal views. */
export function getApplicationStatusMeta(status: string): ReferralStatusMeta {
  return resolveStatusMeta(status, APPLICATION_STATUS_META);
}
