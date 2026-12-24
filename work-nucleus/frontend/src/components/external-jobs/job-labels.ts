import { ExternalJob } from "@/lib/external-jobs-api";
import { formatCompactInr } from "@/lib/currency";

/** Names as the job sites write them. */
export const SOURCE_LABELS: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  jobicy: "Jobicy",
  remotive: "Remotive",
  remoteok: "Remote OK",
  himalayas: "Himalayas",
  jsearch: "JSearch",
};

export function getSourceLabel(source: string): string {
  return SOURCE_LABELS[source.toLowerCase()] ?? source.charAt(0).toUpperCase() + source.slice(1);
}

/**
 * Himalayas, Remote OK, Remotive and Jobicy let us show their jobs on the condition that we name them
 * and link back to the job on their site. The link must stay a normal one, without "nofollow".
 */
export function getLinkBackUrl(job: ExternalJob): string | null {
  const wantsLink = ["himalayas", "remoteok", "remotive", "jobicy"].includes(
    job.sourceName.toLowerCase(),
  );
  return wantsLink && /^https?:\/\//i.test(job.applyUrl || "") ? job.applyUrl : null;
}

export function formatWorkplaceType(value: string): string {
  return /^on[\s_-]?site$/i.test(value) ? "On-site" : value;
}

export function formatEmploymentType(value: string): string {
  const spaced = value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  const normalized = spaced.toLowerCase();
  if (normalized === "full time" || normalized === "fulltime") return "Full-time";
  if (normalized === "part time" || normalized === "parttime") return "Part-time";
  return spaced.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Lakhs only make sense for rupees. Other currencies read "$150K" or "CA$280K". */
function formatPay(amount: number, currency?: string | null): string {
  if (currency === "INR") return formatCompactInr(amount);
  const options: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
  if (currency && /^[A-Z]{3}$/.test(currency)) {
    options.style = "currency";
    options.currency = currency;
  }
  return new Intl.NumberFormat("en-US", options).format(amount);
}

export function getSalaryLabel(job: ExternalJob): string | null {
  if (job.salaryRaw) return job.salaryRaw;
  // The API sends amounts as text.
  const min = Number(job.salaryMin) || 0;
  const max = Number(job.salaryMax) || 0;
  const format = (amount: number) => formatPay(amount, job.salaryCurrency);
  if (min && max) return min === max ? format(max) : `${format(min)} - ${format(max)}`;
  if (min) return `${format(min)}+`;
  if (max) return `Up to ${format(max)}`;
  return null;
}

/** Where the job is. Leaves out "Remote" when that is all we know, because it has its own badge. */
export function getLocationLabel(job: ExternalJob): string | null {
  const place = (job.location || job.city || "").trim();
  if (place === "IN") return "India";
  if (place === "US") return "United States";
  if (job.workplaceType?.toLowerCase() !== "remote") return place || null;
  const withoutBadge = place.replace(/\s*\(remote\)$/i, "");
  return withoutBadge.toLowerCase() === "remote" ? null : withoutBadge || null;
}
