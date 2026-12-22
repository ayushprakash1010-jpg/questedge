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

const REFERRER_SOURCE_RULES: Array<{
  hosts: string[];
  utm_source: string;
  utm_medium: string;
}> = [
  {
    hosts: ["linkedin.com", "lnkd.in"],
    utm_source: "linkedin",
    utm_medium: "social",
  },
  {
    hosts: ["x.com", "twitter.com", "t.co"],
    utm_source: "x",
    utm_medium: "social",
  },
  {
    hosts: ["whatsapp.com", "wa.me"],
    utm_source: "whatsapp",
    utm_medium: "social",
  },
  {
    hosts: ["facebook.com", "fb.com", "fb.me"],
    utm_source: "facebook",
    utm_medium: "social",
  },
  {
    hosts: ["instagram.com"],
    utm_source: "instagram",
    utm_medium: "social",
  },
];

const ANDROID_APP_SOURCE_RULES: Record<
  string,
  { utm_source: string; utm_medium: string }
> = {
  "com.linkedin.android": { utm_source: "linkedin", utm_medium: "social" },
  "com.twitter.android": { utm_source: "x", utm_medium: "social" },
  "com.whatsapp": { utm_source: "whatsapp", utm_medium: "social" },
  "com.whatsapp.w4b": { utm_source: "whatsapp", utm_medium: "social" },
  "com.facebook.katana": { utm_source: "facebook", utm_medium: "social" },
  "com.facebook.orca": { utm_source: "facebook", utm_medium: "social" },
  "com.instagram.android": { utm_source: "instagram", utm_medium: "social" },
};

function inferUtmFromReferrer(): {
  utm_source?: string;
  utm_medium?: string;
} {
  if (typeof document === "undefined" || !document.referrer) return {};
  try {
    const parsed = new URL(document.referrer);
    if (parsed.protocol === "android-app:") {
      const pkg = parsed.hostname.toLowerCase();
      return ANDROID_APP_SOURCE_RULES[pkg]
        ? { ...ANDROID_APP_SOURCE_RULES[pkg] }
        : {};
    }
    const host = parsed.hostname.toLowerCase();
    for (const rule of REFERRER_SOURCE_RULES) {
      if (rule.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        return { utm_source: rule.utm_source, utm_medium: rule.utm_medium };
      }
    }
  } catch {
    // Ignore malformed referrer strings
  }
  return {};
}

export function readCurrentUtmParams(scopeKey?: string): {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
} {
  if (typeof window === "undefined") return {};
  const storageKey = scopeKey ? `qe_utm:${scopeKey}` : null;
  try {
    const params = new URLSearchParams(window.location.search);
    const utm_source = params.get("utm_source") || undefined;
    const utm_medium = params.get("utm_medium") || undefined;
    const utm_campaign = params.get("utm_campaign") || undefined;
    const current = {
      ...(utm_source ? { utm_source } : {}),
      ...(utm_medium ? { utm_medium } : {}),
      ...(utm_campaign ? { utm_campaign } : {}),
    };

    if (storageKey) {
      if (Object.keys(current).length > 0) {
        try {
          window.sessionStorage.setItem(storageKey, JSON.stringify(current));
        } catch {
          // Ignore storage quota/privacy restrictions
        }
        return current;
      }
      try {
        const saved = window.sessionStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved) as Record<string, unknown>;
          return {
            ...(typeof parsed.utm_source === "string"
              ? { utm_source: parsed.utm_source }
              : {}),
            ...(typeof parsed.utm_medium === "string"
              ? { utm_medium: parsed.utm_medium }
              : {}),
            ...(typeof parsed.utm_campaign === "string"
              ? { utm_campaign: parsed.utm_campaign }
              : {}),
          };
        }
      } catch {
        // Ignore storage read/parse failures
      }
    }

    if (Object.keys(current).length > 0) {
      return current;
    }

    // Fallback when platforms like LinkedIn strip query params from link preview cards
    const fromReferrer = inferUtmFromReferrer();
    if (storageKey && Object.keys(fromReferrer).length > 0) {
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(fromReferrer));
      } catch {
        // Ignore storage quota/privacy restrictions
      }
    }
    return fromReferrer;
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
