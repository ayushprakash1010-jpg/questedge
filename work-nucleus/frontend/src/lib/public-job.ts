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

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

export const fetchUnifiedPublicJob = cache(
  async (slug: string): Promise<UnifiedPublicJob | null> => {
    if (!SAFE_SLUG_PATTERN.test(slug)) {
      return null;
    }

    const base = getApiUrl();
    const encoded = encodeURIComponent(slug);

    const visitor = getVisitorHeaders(headers());

    const mandateRes = await fetch(`${base}/api/v1/mandates/public/${encoded}`, {
      headers: visitor,
      cache: "no-store",
      signal: createTimeoutSignal(5000),
    });
    if (mandateRes.ok) {
      const mandate = (await mandateRes.json()) as Mandate;
      return normalizeMandateToPublicJob(mandate);
    }

    if (mandateRes.status !== 404) {
      throw new Error(
        `Public job lookup temporarily unavailable (HTTP ${mandateRes.status})`,
      );
    }

    const legacyRes = await fetch(`${base}/api/v1/public/jobs/${encoded}`, {
      headers: visitor,
      cache: "no-store",
      signal: createTimeoutSignal(5000),
    });
    if (legacyRes.ok) {
      const legacyData = await legacyRes.json();
      return normalizeLegacyPublishingToPublicJob(legacyData);
    }

    if (legacyRes.status === 404) {
      return null;
    }

    throw new Error(
      `Legacy public job lookup temporarily unavailable (HTTP ${legacyRes.status})`,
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
