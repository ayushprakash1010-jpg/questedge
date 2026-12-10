"use client";

import posthog from "posthog-js";

export type ShareChannel =
  | "copy_link"
  | "copy_post"
  | "linkedin"
  | "whatsapp"
  | "x"
  | "email"
  | "native_share"
  | "qr_download";

const CHANNEL_UTM: Record<
  ShareChannel,
  { source: string; medium: string; campaign: string }
> = {
  copy_link: { source: "questedge", medium: "share_link", campaign: "job_share" },
  copy_post: { source: "social_post", medium: "share_text", campaign: "job_share" },
  linkedin: { source: "linkedin", medium: "social", campaign: "job_share" },
  whatsapp: { source: "whatsapp", medium: "messaging", campaign: "job_share" },
  x: { source: "x", medium: "social", campaign: "job_share" },
  email: { source: "email", medium: "email", campaign: "job_share" },
  native_share: { source: "device_share", medium: "share_sheet", campaign: "job_share" },
  qr_download: { source: "qr_code", medium: "offline_qr", campaign: "job_share" },
};

/**
 * Appends standard UTM parameters to a shareable job URL so PostHog reports
 * which channel brought views and applications without touching Postgres.
 */
export function buildUtmShareUrl(baseUrl: string, channel: ShareChannel): string {
  const utm = CHANNEL_UTM[channel];
  try {
    const url = new URL(baseUrl);
    url.searchParams.set("utm_source", utm.source);
    url.searchParams.set("utm_medium", utm.medium);
    url.searchParams.set("utm_campaign", utm.campaign);
    return url.toString();
  } catch {
    const sep = baseUrl.includes("?") ? "&" : "?";
    return `${baseUrl}${sep}utm_source=${encodeURIComponent(
      utm.source,
    )}&utm_medium=${encodeURIComponent(utm.medium)}&utm_campaign=${encodeURIComponent(
      utm.campaign,
    )}`;
  }
}

export function readCurrentUtmParams(): {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
} {
  if (typeof window === "undefined") return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const utm_source = params.get("utm_source") || undefined;
    const utm_medium = params.get("utm_medium") || undefined;
    const utm_campaign = params.get("utm_campaign") || undefined;
    return {
      ...(utm_source ? { utm_source } : {}),
      ...(utm_medium ? { utm_medium } : {}),
      ...(utm_campaign ? { utm_campaign } : {}),
    };
  } catch {
    return {};
  }
}

/**
 * Emits a safe, PII-free PostHog event if PostHog is loaded in the browser.
 */
export function trackAnalyticsEvent(
  eventName: string,
  properties?: Record<string, string | number | boolean | null | undefined>,
) {
  if (typeof window === "undefined") return;
  try {
    if ((posthog as { __loaded?: boolean }).__loaded) {
      posthog.capture(eventName, properties);
    }
  } catch {
    // Non-blocking: ignore ad-blocker or analytics failures
  }
}
