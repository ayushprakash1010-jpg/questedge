import { getApiUrl } from "@/lib/api-url";
import {
  getCurrencySymbol,
  type Mandate,
  type PaginatedResult,
} from "@/lib/marketplace-api";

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

export function previewGridClass(count: number): string {
  if (count <= 1) return "grid gap-6 md:max-w-[392px]";
  if (count === 2) return "grid gap-6 md:grid-cols-2";
  return "grid gap-6 lg:grid-cols-3";
}

function formatCompactMoney(amount: number, currency?: string | null): string {
  const symbol = getCurrencySymbol(currency);
  const code = (currency || "INR").toUpperCase();

  if (code === "INR" && amount >= 100000) {
    const lakhs = amount / 100000;
    const formatted = Number.isInteger(lakhs) ? String(lakhs) : lakhs.toFixed(1);
    return `${symbol}${formatted}L`;
  }
  if (code !== "INR" && amount >= 1000) {
    const thousands = amount / 1000;
    const formatted = Number.isInteger(thousands)
      ? String(thousands)
      : thousands.toFixed(1);
    return `${symbol}${formatted}k`;
  }
  return `${symbol}${amount.toLocaleString("en-IN")}`;
}

export function formatCompensationRange(
  min?: number | string | null,
  max?: number | string | null,
  currency?: string | null,
): string | null {
  const minVal = min != null ? Number(min) : 0;
  const maxVal = max != null ? Number(max) : 0;
  if (minVal > 0 && maxVal > 0) {
    return `${formatCompactMoney(minVal, currency)}–${formatCompactMoney(maxVal, currency)}`;
  }
  if (minVal > 0) return `From ${formatCompactMoney(minVal, currency)}`;
  if (maxVal > 0) return `Up to ${formatCompactMoney(maxVal, currency)}`;
  return null;
}
