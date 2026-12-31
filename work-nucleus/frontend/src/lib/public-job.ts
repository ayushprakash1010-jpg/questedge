import { headers } from "next/headers";
import { cache } from "react";
import { getApiUrl, getVisitorHeaders } from "@/lib/api-url";
import type { PublicOrganizationProfile } from "@/lib/organization-utils";
import {
  formatCompensationRange,
  formatRequiredExperience,
  getMandateDeadlineState,
  joinDistinct,
} from "@/lib/mandate-utils";
import { formatMandateRewardLabel, type Mandate } from "@/lib/marketplace-api";
import { sendRequest } from "@/lib/request";
import { loadWithCopy, type CopyLimits } from "@/lib/stored-copy";

export interface UnifiedPublicJob {
  kind: "mandate" | "hiringPlan";
  id: string;
  slug: string;
  title: string;
  organization: string;
  organizationProfile?: PublicOrganizationProfile;
  department?: string | null;
  designation?: string | null;
  location?: string | null;
  workModel?: string | null;
  employmentType?: string | null;
  requiredExperience?: string | null;
  educationRequirement?: string | null;
  numberOfOpenings?: number | null;
  compensationLabel?: string | null;
  compensationMin?: number | null;
  compensationMax?: number | null;
  currency?: string | null;
  description?: string | null;
  summary?: string | null;
  responsibilities?: string[];
  qualifications?: { required: string[]; preferred: string[] };
  aboutCompany?: string | null;
  mandatorySkills: string[];
  preferredSkills: string[];
  skills?: { name: string; category: string; priority: string }[];
  acceptsDirectApply: boolean;
  acceptsReferrals: boolean;
  referralRewardAmount?: number | null;
  referralRewardType?: string | null;
  rewardLabel?: string | null;
  status: string;
  applicationDeadline?: string | null;
  publishedAt?: string | null;
  isClosed: boolean;
  isDeadlinePassed: boolean;
}

export function normalizeMandateToPublicJob(m: Mandate): UnifiedPublicJob {
  const deadline = getMandateDeadlineState(m.applicationDeadline);
  const compMin = m.compensationMin != null ? Number(m.compensationMin) : null;
  const compMax = m.compensationMax != null ? Number(m.compensationMax) : null;
  const rewardAmt =
    m.referralRewardAmount != null ? Number(m.referralRewardAmount) : null;
  const isClosed =
    m.status !== "ACTIVE" || deadline.isDeadlinePassed;

  return {
    kind: "mandate",
    id: m.id,
    slug: m.publicSlug || m.id,
    title: m.title,
    organization: m.organization?.name || "Company",
    organizationProfile: m.organization
      ? {
          id: m.organization.id,
          name: m.organization.name,
          industry: m.organization.industry ?? undefined,
          description: m.organization.description ?? undefined,
          website: m.organization.website ?? undefined,
          location: m.organization.location ?? undefined,
          companySize: m.organization.companySize ?? undefined,
          isConfidential: m.organization.isConfidential ?? undefined,
          postedVia: m.organization.postedVia ?? undefined,
        }
      : undefined,
    department: m.department ?? null,
    location: m.location ?? null,
    workModel: m.workModel ?? null,
    employmentType: m.employmentType ?? null,
    requiredExperience: formatRequiredExperience(m.requiredExperience),
    educationRequirement: m.educationRequirement ?? null,
    numberOfOpenings: m.numberOfOpenings ?? 1,
    compensationMin: compMin,
    compensationMax: compMax,
    currency: m.currency || "INR",
    compensationLabel: formatCompensationRange(compMin, compMax, m.currency),
    description: m.description,
    aboutCompany: m.organization?.description || "",
    mandatorySkills: Array.isArray(m.mandatorySkills) ? m.mandatorySkills : [],
    preferredSkills: Array.isArray(m.preferredSkills) ? m.preferredSkills : [],
    acceptsDirectApply: m.acceptsDirectApply !== false,
    acceptsReferrals: m.acceptsReferrals !== false,
    referralRewardAmount: rewardAmt,
    referralRewardType: m.referralRewardType ?? null,
    rewardLabel: formatMandateRewardLabel(
      m.referralRewardAmount,
      m.referralRewardType,
      m.currency,
    ),
    status: m.status,
    applicationDeadline: m.applicationDeadline ?? null,
    publishedAt: m.publishedAt ?? null,
    isClosed,
    isDeadlinePassed: deadline.isDeadlinePassed,
  };
}

export function normalizeLegacyPublishingToPublicJob(
  data: any,
): UnifiedPublicJob {
  const skillsList = Array.isArray(data.skills) ? data.skills : [];
  const mustHave = skillsList
    .filter((s: any) => s.priority === "MUST_HAVE")
    .map((s: any) => s.name);
  const niceToHave = skillsList
    .filter((s: any) => s.priority !== "MUST_HAVE")
    .map((s: any) => s.name);

  return {
    kind: "hiringPlan",
    id: data.slug,
    slug: data.slug,
    title: data.title,
    organization: data.organization || "Company",
    organizationProfile: data.organizationProfile,
    department: data.department ?? null,
    designation: data.designation ?? null,
    workModel: data.workMode ?? null,
    summary: data.summary ?? null,
    responsibilities: Array.isArray(data.responsibilities)
      ? data.responsibilities
      : [],
    qualifications: data.qualifications,
    aboutCompany: data.aboutCompany ?? "",
    mandatorySkills: mustHave,
    preferredSkills: niceToHave,
    skills: skillsList,
    acceptsDirectApply: true,
    acceptsReferrals: false,
    status: "ACTIVE",
    isClosed: false,
    isDeadlinePassed: false,
  };
}

const SAFE_SLUG_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/** Two tries of this length fit inside the time our host gives a page. */
const LOOKUP_TIMEOUT_MS = 8_000;

const JOB_COPY: CopyLimits = {
  freshMs: 60_000,
  // Short, because the role may have closed since, or its employer may have been hidden.
  usableMs: 60 * 60_000,
  waitMs: 4_000,
};

function lookUp<T>(path: string, visitorHeaders: Record<string, string>): Promise<T | null> {
  return sendRequest(
    `${getApiUrl()}${path}`,
    { headers: visitorHeaders, cache: "no-store" },
    async (res) => {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Public job lookup failed (HTTP ${res.status})`);
      return res.json();
    },
    { timeoutMs: LOOKUP_TIMEOUT_MS, maxTries: 2, shouldRetry: (res) => res.status >= 500 },
  );
}

async function loadPublicJob(
  slug: string,
  visitorHeaders: Record<string, string>,
): Promise<UnifiedPublicJob | null> {
  const encoded = encodeURIComponent(slug);
  const mandate = await lookUp<Mandate>(`/api/v1/mandates/public/${encoded}`, visitorHeaders);
  if (mandate) return normalizeMandateToPublicJob(mandate);
  const legacy = await lookUp(`/api/v1/public/jobs/${encoded}`, visitorHeaders);
  return legacy ? normalizeLegacyPublishingToPublicJob(legacy) : null;
}

/** The job behind a public link, or null when there is none. */
export const fetchUnifiedPublicJob = cache(
  async (slug: string): Promise<UnifiedPublicJob | null> => {
    if (!SAFE_SLUG_PATTERN.test(slug)) {
      return null;
    }

    const visitorHeaders = getVisitorHeaders(headers());
    return loadWithCopy(
      ["public-job", slug],
      () => loadPublicJob(slug, visitorHeaders),
      JOB_COPY,
    );
  },
);

export function buildPublicJobExcerpt(job: UnifiedPublicJob): string {
  const prefix = joinDistinct([
    job.organization,
    job.location,
    job.workModel,
    job.requiredExperience,
    job.compensationLabel,
  ]);

  const rawBody = (job.summary || job.description || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!rawBody) {
    return prefix || "Explore this open role and apply or refer on QuestEdge.";
  }

  const combined = prefix ? `${prefix} — ${rawBody}` : rawBody;
  return combined.length > 158 ? `${combined.slice(0, 155).trim()}...` : combined;
}
