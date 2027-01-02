import type { Breadcrumb, ErrorEvent } from '@sentry/node';

/*
 * Removes personal data and secrets from an error report before it is sent to Sentry.
 * The website has the same rules in frontend/src/lib/monitoring/scrub-event.ts. Change both:
 * frontend/test/monitoring.test.cjs runs the same examples through each.
 */

const REDACTED = '[redacted]';

/** Long enough for any real message, short enough that a whole document never fits. */
const MAX_TEXT_LENGTH = 4000;

/** Leaves out the last word too, because half an email or token would not be recognised. */
function shorten(text: string): string {
  if (text.length <= MAX_TEXT_LENGTH) return text;
  return text.slice(0, MAX_TEXT_LENGTH).replace(/\S+$/, '');
}

/** The login in an address, such as postgres://user:password@host. */
const URL_LOGIN = /(:\/\/)[^\s/@]+@/g;

const QUERY_STRING = /[?#][\w.~%[\]-]+=[^\s"'<>]*/g;

/**
 * Private links work without signing in, so whoever sees the token in one can open it. Covers the
 * pages, the API calls behind them, and links inside other links.
 */
const TOKEN_IN_PATH =
  /((?:\/|%2F)(?:offer|public(?:\/|%2F)offers|consents?|joining|interview|peer-feedback|(?:candidate-)?status-check|confirm-application|applications(?:\/|%2F)confirm|assessment|assessment-take(?:(?:\/|%2F)video)?)(?:\/|%2F))[^/?#&%\s"'<>]+/gi;

const BEARER = /\bBearer\s+[^\s"',;]+/gi;
const JWT = /\beyJ[\w-]+(?:\.[\w-]+){1,2}/g;

/** `password=…`, `"apiKey": "…"` and similar. */
const SECRET_VALUE =
  /([\w-]{0,40}(?:token|secret|password|passcode|api[_-]?key|authorization|cookie|signature|otp)[\w-]*["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi;

/** Postgres repeats the saved values: `Key (name)=(…) already exists`. */
const DATABASE_VALUE = /(Key \([^)]*\)=\()[^)]*/g;

const EMAIL = /[\w.%+-]{1,64}(?:@|%40)(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;

/** With a country code, or ten digits that start like an Indian mobile number. */
const PHONE_WITH_CODE = /(?:\+|%2B)\d(?:[\s()-]{0,2}\d){7,14}/gi;
const INDIAN_MOBILE = /(^|[^\w.])(?:(?:00)?91[\s-]?|0)?[6-9](?:[\s-]?\d){9}(?!\w)/g;

/** Uploaded documents are often named after the person, such as `resumes/…/Asha Rao CV.pdf`. */
const DOCUMENT_NAME =
  /(?:\/[^/"'<>\n]{1,150}|[^\s/"'<>]{1,150})\.(?:pdf|docx?|rtf|odt|png|jpe?g|webp|mp4|webm)\b/gi;

/** What most private-link tokens look like, in case one turns up anywhere else. */
const LONG_HEX = /\b[0-9a-f]{32,}\b/gi;

/** Removes personal data and secrets from a text. */
export function scrubText(text: string): string {
  return shorten(text)
    .replace(URL_LOGIN, `$1${REDACTED}@`)
    .replace(QUERY_STRING, `?${REDACTED}`)
    .replace(TOKEN_IN_PATH, `$1${REDACTED}`)
    .replace(BEARER, `Bearer ${REDACTED}`)
    .replace(JWT, REDACTED)
    .replace(SECRET_VALUE, `$1${REDACTED}`)
    .replace(DATABASE_VALUE, `$1${REDACTED}`)
    .replace(EMAIL, REDACTED)
    .replace(PHONE_WITH_CODE, REDACTED)
    .replace(INDIAN_MOBILE, `$1${REDACTED}`)
    .replace(DOCUMENT_NAME, REDACTED)
    .replace(LONG_HEX, REDACTED);
}

/** Never sent, whatever they hold. `extra` is where Sentry puts objects that were thrown. */
const DROPPED_FIELDS = new Set(['user', 'extra', 'server_name', 'vars', 'params']);

/** Sentry's own IDs and versions. Some look like tokens, but they say nothing about a person. */
const SENTRY_FIELDS = new Set([
  'event_id',
  'timestamp',
  'release',
  'dist',
  'sdk',
  'trace',
  'debug_meta',
  'sdkProcessingMetadata',
]);

const SENSITIVE_FIELD =
  /authorization|cookie|token|secret|password|passcode|key|signature|otp|email|phone|mobile|address/i;

/** Code files in a stack trace. Folders such as `joining/` in their paths are not private links. */
const CODE_FILE = /^[^?#]+\.[cm]?[jt]sx?(?=$|[?#])/i;

function scrubValue(value: unknown, field = ''): unknown {
  if (SENTRY_FIELDS.has(field)) return value;
  if (SENSITIVE_FIELD.test(field)) return REDACTED;
  if (typeof value === 'string') {
    const isPath = field === 'filename' || field === 'abs_path';
    return (isPath && CODE_FILE.exec(value)?.[0]) || scrubText(value);
  }
  if (Array.isArray(value)) return value.map((item) => scrubValue(item));
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([name]) => !DROPPED_FIELDS.has(name))
        .map(([name, item]) => [scrubText(name), scrubValue(item, name)]),
    );
  }
  return value;
}

const SAFE_HEADERS = ['user-agent', 'content-type', 'content-length'];

/** Keeps the method, the address without its query, and harmless headers. No body, no cookies. */
function scrubRequest({ method, url, headers }: NonNullable<ErrorEvent['request']>) {
  return {
    ...(method && { method }),
    ...(url && { url: scrubText(url) }),
    headers: Object.fromEntries(
      Object.entries(headers ?? {})
        .filter(([name]) => SAFE_HEADERS.includes(name.toLowerCase()))
        .map(([name, value]) => [name, scrubText(String(value))]),
    ),
  };
}

const SAFE_BREADCRUMB_DATA = ['method', 'url', 'status_code', 'from', 'to'];

/**
 * Keeps which page or address was called and how it answered. Returns null for console output,
 * which can hold anything.
 */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null;
  const { data, ...rest } = breadcrumb;
  const safeData = Object.entries(data ?? {}).filter(([name]) => SAFE_BREADCRUMB_DATA.includes(name));
  return {
    ...(scrubValue(rest) as Breadcrumb),
    ...(safeData.length > 0 && {
      data: scrubValue(Object.fromEntries(safeData)) as Breadcrumb['data'],
    }),
  };
}

/** Removes personal data and secrets from every part of an error report. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const { request, breadcrumbs, ...rest } = event;
  return {
    ...(scrubValue(rest) as ErrorEvent),
    ...(request && { request: scrubRequest(request) }),
    ...(breadcrumbs && {
      breadcrumbs: breadcrumbs
        .map(scrubBreadcrumb)
        .filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null),
    }),
  };
}
