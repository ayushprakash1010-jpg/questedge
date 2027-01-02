import type { ErrorEvent, EventHint } from "@sentry/nextjs";
import { scrubEvent } from "./scrub-event";

/** The free Sentry plan takes 5,000 errors a month, for the website and the API together. */
const MAX_PER_PAGE_LOAD = 5;

const EXTENSION_URL = /^(?:[\w-]+-extension|webkit-masked-url):/i;

/** What browsers say when a request could not be sent or was cut off. */
const CONNECTION_LOST = /failed to fetch|networkerror|load failed|network error|connection was lost/i;

/** Things that happen without a fault of ours: a refused request, a cancelled one, no internet. */
function isExpected(error: unknown): boolean {
  const { status, name, message } = (error ?? {}) as Partial<Error> & { status?: unknown };
  if (typeof status === "number" && status >= 400 && status < 500) return true;
  if (name === "AbortError" || name === "TimeoutError" || name === "ConnectionError") return true;
  return name === "TypeError" && CONNECTION_LOST.test(message ?? "");
}

function isFromExtension({ exception }: ErrorEvent): boolean {
  return (exception?.values ?? []).some(({ stacktrace }) =>
    stacktrace?.frames?.some(({ filename }) => EXTENSION_URL.test(filename ?? "")),
  );
}

/**
 * Sentry's `beforeSend`. Leaves out what is not worth a report, sends each error once per page load,
 * and removes personal data and secrets from the rest.
 */
export function createEventFilter() {
  const sent = new Set<string>();

  return (event: ErrorEvent, hint: EventHint): ErrorEvent | null => {
    try {
      if (isExpected(hint.originalException) || isFromExtension(event)) return null;
      const cleaned = scrubEvent(event);
      const error = cleaned.exception?.values?.at(-1);
      const key = `${error?.type}: ${error?.value ?? cleaned.message}`;
      if (sent.has(key) || sent.size >= MAX_PER_PAGE_LOAD) return null;
      sent.add(key);
      return cleaned;
    } catch {
      return null; // better no report than one that was not cleaned
    }
  };
}
