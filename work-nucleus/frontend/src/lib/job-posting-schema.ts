import type { UnifiedPublicJob } from "@/lib/public-job";

const EMPLOYMENT_TYPES: [RegExp, string][] = [
  [/intern/i, "INTERN"],
  [/part[\s_-]*time/i, "PART_TIME"],
  [/contract|freelance|consult/i, "CONTRACTOR"],
  [/temp/i, "TEMPORARY"],
  [/full[\s_-]*time|permanent/i, "FULL_TIME"],
];

/** Countries, and the places people write without one. */
const COUNTRIES: [RegExp, string][] = [
  [/\bindia\b/i, "IN"],
  [/\b(uae|united arab emirates|dubai|abu dhabi)\b/i, "AE"],
  [/\bsingapore\b/i, "SG"],
  [/\b(uk|united kingdom|england|london)\b/i, "GB"],
  [/\b(usa|us|united states)\b/i, "US"],
  [/\bcanada\b/i, "CA"],
  [/\baustralia\b/i, "AU"],
  [/\bgermany\b/i, "DE"],
  [/\bnetherlands\b/i, "NL"],
  [/\bireland\b/i, "IE"],
];

function countryOf(job: UnifiedPublicJob): string | undefined {
  const named = COUNTRIES.find(([pattern]) => pattern.test(job.location ?? ""))?.[1];
  // Most roles name only an Indian city.
  return named ?? (job.currency === "INR" ? "IN" : undefined);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toHtml(text: string): string {
  return text
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\s*\n\s*/g, "<br>")}</p>`)
    .join("");
}

function salaryOf(job: UnifiedPublicJob) {
  const minValue = job.compensationMin || undefined;
  const maxValue = job.compensationMax || undefined;
  if (!job.currency || (!minValue && !maxValue)) return undefined;
  return {
    "@type": "MonetaryAmount",
    currency: job.currency,
    value: { "@type": "QuantitativeValue", minValue, maxValue, unitText: "YEAR" },
  };
}

function placeOf(job: UnifiedPublicJob) {
  const country = countryOf(job);
  if (job.workModel?.toLowerCase() === "remote") {
    return {
      jobLocationType: "TELECOMMUTE",
      applicantLocationRequirements: country && { "@type": "Country", name: country },
    };
  }
  if (!job.location) return {};
  return {
    jobLocation: {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressLocality: job.location.replace(/,\s*india\s*$/i, ""),
        addressCountry: country,
      },
    },
  };
}

/**
 * The details Google Jobs reads, or null when the role is closed or lacks a required one.
 *
 * It says only what the page already shows. The website is left out for a hidden employer or one
 * shown under another name, because it would give the real name away.
 */
export function buildJobPostingSchema(job: UnifiedPublicJob, url: string) {
  const description = toHtml(job.description || job.summary || "");
  if (job.isClosed || !job.publishedAt || !description) return null;

  const employer = job.organizationProfile;
  const isNamed = employer?.name === job.organization && !employer.isConfidential;
  return {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: job.title,
    description,
    datePosted: job.publishedAt,
    validThrough: job.applicationDeadline || undefined,
    employmentType: EMPLOYMENT_TYPES.find(([pattern]) => pattern.test(job.employmentType ?? ""))?.[1],
    hiringOrganization: {
      "@type": "Organization",
      name: job.organization,
      sameAs: (isNamed && employer.website) || undefined,
    },
    identifier: { "@type": "PropertyValue", name: "QuestEdge", value: job.slug },
    ...placeOf(job),
    baseSalary: salaryOf(job),
    experienceRequirements: job.requiredExperience || undefined,
    skills: job.mandatorySkills.join(", ") || undefined,
    totalJobOpenings: job.numberOfOpenings || undefined,
    directApply: job.acceptsDirectApply,
    url,
  };
}
