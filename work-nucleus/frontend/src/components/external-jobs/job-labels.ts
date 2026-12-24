import { ExternalJob } from "@/lib/external-jobs-api";
import { formatCompactInr } from "@/lib/currency";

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
