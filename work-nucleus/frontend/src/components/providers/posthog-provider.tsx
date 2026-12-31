"use client";

import { useEffect, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useUser } from "@auth0/nextjs-auth0/client";
import posthog from "posthog-js";
import { PostHogProvider as PHProvider } from "posthog-js/react";
import {
  isPrivateLinkPath,
  redactPrivateLinks,
  scrubAnalyticsEvent,
} from "@/lib/analytics-privacy";

/** Where PostHog stores the visitor's first URL and referrer. */
const FIRST_VISIT = "$initial_person_info";

/**
 * Starts PostHog on the first ordinary page, and pauses recording while a private-link page is
 * open. It never starts on a private page, because it would store that page's URL.
 * Safe to call more than once per page.
 */
function syncPostHog(pathname: string) {
  const isLoaded = Boolean((posthog as { __loaded?: boolean }).__loaded);
  if (isPrivateLinkPath(pathname)) {
    if (isLoaded) posthog.stopSessionRecording();
    return;
  }
  if (isLoaded) {
    if (posthog.config.disable_session_recording) posthog.startSessionRecording();
    return;
  }

  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST || "/ingest";
  if (!posthogKey) return;
  posthog.init(posthogKey, {
    api_host: posthogHost,
    ui_host: "https://us.i.posthog.com",
    person_profiles: "identified_only",
    capture_pageview: false, // Handled explicitly below for Next.js App Router SPA navigation
    capture_pageleave: true,
    autocapture: true, // Automatically captures clicks, button interactions, form submits
    before_send: (event) => scrubAnalyticsEvent(event),
    loaded: (client) => {
      // Feature flag requests send this without going through `before_send`.
      const firstVisit = client.get_property(FIRST_VISIT);
      if (firstVisit) client.register({ [FIRST_VISIT]: redactPrivateLinks(firstVisit) });
    },
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: "*",
      maskInputOptions: {
        password: true,
        email: true,
        tel: true,
      },
      // Ordinary pages contain private links too, e.g. the candidate dashboard.
      maskAttributeFn: (_name, value) => redactPrivateLinks(value),
      // Also applied to the page URLs in a recording.
      maskCapturedNetworkRequestFn: (request) => redactPrivateLinks(request),
    },
  });
}

function PostHogPageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useUser();
  const isPrivate = isPrivateLinkPath(pathname ?? "");

  // Track pageview on path or search param change
  useEffect(() => {
    if (pathname && !isPrivate) {
      // This effect runs before the provider's, so PostHog may not have started yet.
      syncPostHog(pathname);
      let url = window.origin + pathname;
      if (searchParams && searchParams.toString()) {
        url = url + `?${searchParams.toString()}`;
      }
      posthog.capture("$pageview", {
        $current_url: url,
      });
    }
  }, [pathname, searchParams, isPrivate]);

  // Identify user in PostHog by opaque Auth0 subject ID only (avoid transmitting PII)
  useEffect(() => {
    if (user && user.sub && !isPrivate) {
      posthog.identify(user.sub);
    }
  }, [user, isPrivate]);

  return null;
}

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) syncPostHog(pathname);
  }, [pathname]);

  return (
    <PHProvider client={posthog}>
      <Suspense fallback={null}>
        <PostHogPageViewTracker />
      </Suspense>
      {children}
    </PHProvider>
  );
}
