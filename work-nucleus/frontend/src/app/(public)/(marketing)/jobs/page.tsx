import type { Metadata } from "next";
import { Suspense } from "react";
import { getApiUrl } from "@/lib/api-url";
import type { Mandate, PaginatedResult } from "@/lib/marketplace-api";
import { buildJobsFilterKey } from "@/components/landing/shared/public-mandates";
import { JobsDirectoryClient } from "./jobs-directory-client";

export const metadata: Metadata = {
  title: "Browse Open Roles",
  description:
    "Explore active company openings on QuestEdge — apply directly or refer trusted candidates from your network.",
};

export const dynamic = "force-dynamic";

type RawSearchParams = Record<string, string | string[] | undefined>;

function readParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

async function fetchInitialMandates(filters: {
  page: number;
  q: string;
  location: string;
  workModel: string;
  department: string;
  minReward?: number;
}): Promise<PaginatedResult<Mandate> | null> {
  try {
    const params = new URLSearchParams();
    params.set("page", String(filters.page));
    params.set("limit", "12");
    if (filters.q) params.set("q", filters.q);
    if (filters.location) params.set("location", filters.location);
    if (filters.workModel) params.set("workModel", filters.workModel);
    if (filters.department) params.set("department", filters.department);
    if (filters.minReward) params.set("minReward", String(filters.minReward));

    const res = await fetch(
      `${getApiUrl()}/api/v1/mandates/public?${params.toString()}`,
      {
        next: { revalidate: 60 },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as PaginatedResult<Mandate>;
    if (!Array.isArray(body?.data) || !body?.meta) return null;
    return body;
  } catch {
    return null;
  }
}

export default async function JobsPage({
  searchParams,
}: {
  searchParams?: RawSearchParams;
}) {
  const q = readParam(searchParams?.q).trim();
  const location = readParam(searchParams?.location).trim();
  const workModel = readParam(searchParams?.workModel).trim();
  const department = readParam(searchParams?.department).trim();
  const minRewardRaw = Number(readParam(searchParams?.minReward));
  const minReward =
    Number.isFinite(minRewardRaw) && minRewardRaw > 0 ? minRewardRaw : undefined;
  const pageRaw = Number(readParam(searchParams?.page));
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;

  const filters = { page, q, location, workModel, department, minReward };
  const initialResult = await fetchInitialMandates(filters);
  const initialKey = buildJobsFilterKey(filters);

  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--qe-bg-surface)]" />}>
      <JobsDirectoryClient initialResult={initialResult} initialKey={initialKey} />
    </Suspense>
  );
}
