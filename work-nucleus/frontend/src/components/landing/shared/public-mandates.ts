import { getApiUrl } from "@/lib/api-url";
import type { Mandate, PaginatedResult } from "@/lib/marketplace-api";
export { formatCompensationRange } from "@/lib/mandate-utils";

export const PUBLIC_PREVIEW_REVALIDATE_SECONDS = 60;
const PUBLIC_PREVIEW_TIMEOUT_MS = 4000;

export async function getPublicMandatesPreview(limit = 3): Promise<Mandate[]> {
  try {
    const res = await fetch(
      `${getApiUrl()}/api/v1/mandates/public?page=1&limit=${limit}`,
      {
        next: { revalidate: PUBLIC_PREVIEW_REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(PUBLIC_PREVIEW_TIMEOUT_MS),
      },
    );
    if (!res.ok) return [];
    const body = (await res.json()) as PaginatedResult<Mandate>;
    return Array.isArray(body?.data) ? body.data.slice(0, limit) : [];
  } catch {
    return [];
  }
}

export function formatLocationParts(
  location?: string | null,
  workModel?: string | null,
): { location: string; workModel: string | null } {
  const cleanLocation = location
    ?.replace(/\s*,\s*/g, ", ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const cleanModel = workModel?.trim() || null;
  if (!cleanLocation) {
    return { location: cleanModel || "Location flexible", workModel: null };
  }
  const isRepeat = cleanModel?.toLowerCase() === cleanLocation.toLowerCase();
  return { location: cleanLocation, workModel: isRepeat ? null : cleanModel };
}

export function formatLocationLine(
  location?: string | null,
  workModel?: string | null,
): string {
  const parts = formatLocationParts(location, workModel);
  return parts.workModel ? `${parts.location} · ${parts.workModel}` : parts.location;
}

export function buildJobsFilterKey(filters: {
  page: number;
  q: string;
  location: string;
  workModel: string;
  department: string;
  minReward?: number;
}): string {
  return JSON.stringify([
    filters.page,
    filters.q,
    filters.location,
    filters.workModel,
    filters.department,
    filters.minReward ?? "",
  ]);
}

export function previewGridClass(count: number): string {
  if (count <= 1) return "grid grid-cols-1 gap-6 md:max-w-[392px]";
  if (count === 2) return "grid grid-cols-1 gap-6 md:grid-cols-2";
  return "grid grid-cols-1 gap-6 lg:grid-cols-3";
}
