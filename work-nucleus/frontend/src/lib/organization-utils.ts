export interface PublicOrganizationProfile {
  id?: string;
  name?: string | null;
  industry?: string | null;
  description?: string | null;
  website?: string | null;
  location?: string | null;
  companySize?: string | null;
}

export const COMPANY_SIZE_OPTIONS = [
  "1-10 employees",
  "11-50 employees",
  "51-200 employees",
  "201-500 employees",
  "500+ employees",
] as const;

/**
 * Validates and normalizes an external company website URL.
 * Rejects non-HTTP(S) schemes such as javascript: or data:.
 */
export function getSafeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s<>"]/.test(trimmed)) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !parsed.hostname ||
      !parsed.hostname.includes(".")
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatWebsiteDisplay(url?: string | null): string {
  const safe = getSafeExternalUrl(url);
  if (!safe) return "";
  return safe.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");
}
