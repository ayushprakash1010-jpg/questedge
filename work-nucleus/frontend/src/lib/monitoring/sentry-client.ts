import {
  breadcrumbsIntegration,
  captureException,
  dedupeIntegration,
  eventFiltersIntegration,
  globalHandlersIntegration,
  httpContextIntegration,
  init,
  linkedErrorsIntegration,
  type BreadcrumbHint,
  type BrowserOptions,
  type ExhaustiveDataCollection,
} from "@sentry/nextjs";
import { createEventFilter } from "./filter-event";
import { scrubBreadcrumb } from "./scrub-event";

/**
 * Sentry collects everything it is not told to leave out, such as cookies and request bodies.
 * `satisfies` stops the build when an update adds a category, so that someone decides on it first.
 * (`sendDefaultPii: false` did this before version 11.)
 */
const COLLECT_NOTHING = {
  userInfo: false, // also stops Sentry from saving the visitor's IP address
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

/** Next loads linked pages ahead of time, which would push what the visitor did off the list. */
function isPrefetch(hint?: BreadcrumbHint): boolean {
  return String(hint?.input?.[0]).includes("_rsc=");
}

export function sentryOptions(dsn: string): BrowserOptions {
  return {
    dsn,
    environment: process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || undefined,
    dataCollection: COLLECT_NOTHING,
    maxBreadcrumbs: 20,
    // Errors only: no performance tracing, no recordings, no usage counts
    tracesSampleRate: 0,
    tracePropagationTargets: [],
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    sendClientReports: false,
    enhanceFetchErrorMessages: false, // would change messages that visitors see
    defaultIntegrations: false,
    integrations: [
      eventFiltersIntegration(),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
      httpContextIntegration(),
      // No clicks: a button can be named after a candidate, such as "Actions for Asha Rao"
      breadcrumbsIntegration({ dom: false, sentry: false }),
    ],
    beforeBreadcrumb: (breadcrumb, hint) => (isPrefetch(hint) ? null : scrubBreadcrumb(breadcrumb)),
    beforeSend: createEventFilter(),
  };
}

export function startSentry(dsn: string): void {
  init(sentryOptions(dsn));
}

/**
 * Reports an error that took down a page. Errors from our own server arrive without a message. Their
 * digest leads to the full error in Vercel's log.
 */
export function capturePageError(error: Error & { digest?: string }): void {
  captureException(
    error,
    error.digest
      ? { tags: { digest: error.digest }, fingerprint: ["{{ default }}", error.digest] }
      : undefined,
  );
}
