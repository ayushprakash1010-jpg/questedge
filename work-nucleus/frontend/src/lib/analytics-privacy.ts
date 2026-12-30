/**
 * Keeps private links out of PostHog. Offer, consent, joining, interview, feedback, status-check,
 * assessment and confirm-application links work without a login, so whoever sees the token in one
 * can open it.
 */

const REDACTED = "[redacted]";

const PRIVATE_PAGE =
  /^\/(?:offer|consent|bgv\/consent|joining|interview|peer-feedback|status-check|assessment|confirm-application)\/./i;

/** The same links and the API calls behind them, wherever they appear in a longer text. */
const TOKEN_IN_PATH =
  /((?:\/|%2F)(?:offer|public(?:\/|%2F)offers|consents?|joining|interview|peer-feedback|(?:candidate-)?status-check|confirm-application|applications(?:\/|%2F)confirm|assessment|assessment-take(?:(?:\/|%2F)video)?)(?:\/|%2F))[^/?#&%\s"'<>]+/gi;

const SENSITIVE_QUERY_PARAM =
  /([?&](?:[\w-]*(?:token|key|secret|password|signature)|code|email)=)[^&#\s"'<>]+/gi;

/** What most private-link tokens look like, in case one turns up anywhere else. */
const LONG_HEX = /\b[0-9a-f]{32,}\b/gi;

/** Whether a page is opened through a private link, so nothing on it may be tracked. */
export function isPrivateLinkPath(pathname: string): boolean {
  return PRIVATE_PAGE.test(pathname);
}

/** Removes private-link tokens and sensitive query params from every string in a value. */
export function redactPrivateLinks<T>(value: T): T {
  return redact(value) as T;
}

function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(TOKEN_IN_PATH, `$1${REDACTED}`)
      .replace(SENSITIVE_QUERY_PARAM, `$1${REDACTED}`)
      .replace(LONG_HEX, REDACTED);
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    // Keys too: PostHog's heatmaps are keyed by page URL.
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [redact(key), redact(item)]),
    );
  }
  return value;
}

/**
 * PostHog's `before_send`, which sees every event: page views, clicks, page leaves, recordings.
 * Drops all of them on private pages and cleans the rest.
 */
export function scrubAnalyticsEvent<
  T extends { event: string; properties: object; $set?: object; $set_once?: object },
>(event: T | null, pathname: string = window.location.pathname): T | null {
  if (!event || isPrivateLinkPath(pathname)) return null;
  // Recording data is compressed by now. The `session_recording` options clean it earlier.
  if (event.event === "$snapshot") return event;
  return {
    ...event,
    properties: redactPrivateLinks(event.properties),
    ...(event.$set && { $set: redactPrivateLinks(event.$set) }),
    ...(event.$set_once && { $set_once: redactPrivateLinks(event.$set_once) }),
  };
}
