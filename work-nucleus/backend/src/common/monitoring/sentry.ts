import type { ExhaustiveDataCollection, NodeOptions } from '@sentry/node';
import { createEventLimit } from './event-limit';
import { scrubBreadcrumb, scrubEvent } from './scrub-event';

type SentrySdk = typeof import('@sentry/node');

/** Set once Sentry is on. Without it, the report functions below do nothing. */
let sentry: SentrySdk | undefined;

/** `https://<public key>@<host>/<project number>` */
export function isSentryDsn(value: string): boolean {
  return /^https?:\/\/\w+@[\w.-]+(:\d+)?\/\d+$/.test(value);
}

/**
 * Sentry collects everything it is not told to leave out, such as cookies, request bodies and the
 * values of variables. `satisfies` stops the build when an update adds a category, so that
 * someone decides on it first. (`sendDefaultPii: false` did this before version 11.)
 */
const COLLECT_NOTHING = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5, // our own code around the error
} satisfies ExhaustiveDataCollection;

export function sentryOptions(sdk: SentrySdk, dsn: string): NodeOptions {
  const isWithinLimit = createEventLimit();
  return {
    dsn,
    environment: process.env.NODE_ENV || 'development',
    dataCollection: COLLECT_NOTHING,
    includeServerName: false,
    maxBreadcrumbs: 20,
    // Errors only: no performance tracing, and no tracing headers on our calls to other services
    tracesSampleRate: 0,
    tracePropagationTargets: [],
    sendClientReports: false,
    // Sentry's own list also hooks into incoming requests, outgoing calls and the console
    defaultIntegrations: false,
    integrations: [
      sdk.eventFiltersIntegration(),
      sdk.linkedErrorsIntegration(),
      sdk.dedupeIntegration(),
      sdk.contextLinesIntegration(),
      sdk.nodeContextIntegration(),
      sdk.onUncaughtExceptionIntegration(),
      // "strict" still stops the process, as Node does by itself, so that Render restarts it
      sdk.onUnhandledRejectionIntegration({ mode: 'strict' }),
    ],
    beforeBreadcrumb: scrubBreadcrumb,
    beforeSend: (event) => {
      try {
        const cleaned = scrubEvent(event);
        return isWithinLimit(cleaned) ? cleaned : null;
      } catch {
        return null; // better no report than one that was not cleaned
      }
    },
  };
}

/** Turns on error reports. Does nothing without a valid SENTRY_DSN. */
export function initSentry(dsn = process.env.SENTRY_DSN?.trim()): void {
  if (!dsn || !isSentryDsn(dsn)) return;
  // Loaded only when it is needed, because it takes about 30 MB of memory
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sdk: SentrySdk = require('@sentry/node');
  sdk.init(sentryOptions(sdk, dsn));
  sentry = sdk;
}

/** Reports a request that failed with a 5xx. The ID leads to the request in the API's log. */
export function reportServerError(error: unknown, requestId?: string): void {
  if (isClientMistake(error)) return;
  const tags = requestId && /^[\w-]{1,64}$/.test(requestId) ? { requestId } : {};
  sentry?.captureException(toError(error), { tags });
}

/** Reports a background job that will not be tried again. Never pass the job's data. */
export function reportJobFailure(queue: string, error: unknown): void {
  sentry?.captureException(toError(error), { tags: { queue } });
}

/** Such as a request body that is too large or not valid JSON, which Express reports itself. */
function isClientMistake(error: unknown): boolean {
  const status = Number((error as { status?: unknown } | null | undefined)?.status);
  return status >= 400 && status < 500;
}

/** Sentry sends every field of an object that is not an Error, so only its message is used. */
function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  const { message, stack } = (value ?? {}) as Partial<Error>;
  const error = new Error(typeof value === 'string' ? value : message || 'Unknown error');
  if (stack) error.stack = stack;
  return error;
}
