const SECOND_MS = 1_000;

export const READ_TIMEOUT_MS = 30 * SECOND_MS;
export const WRITE_TIMEOUT_MS = 120 * SECOND_MS;
export const DOWNLOAD_TIMEOUT_MS = 120 * SECOND_MS;
export const UPLOAD_TIMEOUT_MS = 300 * SECOND_MS;

/** How long to wait before the second and third tries of a read. */
const RETRY_DELAYS_MS = [800, 2_500];
/** No new try starts after this long, so a page never waits much more than a minute. */
const RETRY_WINDOW_MS = 45 * SECOND_MS;

/** Statuses a host sends itself while the server behind it restarts or wakes up. */
const GATEWAY_STATUSES = [502, 503, 504];

export const SERVER_WAKING_MESSAGE =
  "The server is starting up or busy. Please try again in a moment.";

/** The server never answered. The message can be shown to the user. */
export class ConnectionError extends Error {
  constructor(
    readonly reason: "timeout" | "network",
    isRead: boolean,
  ) {
    super(connectionMessage(reason, isRead));
    this.name = "ConnectionError";
  }
}

function connectionMessage(reason: "timeout" | "network", isRead: boolean): string {
  if (!isRead) {
    return "The connection dropped before the server replied. Your change may have been saved, so check before you try again.";
  }
  return reason === "timeout"
    ? "The server is taking longer than usual. It may be starting up, so please try again in a moment."
    : "We could not reach the server. Check your internet connection and try again.";
}

export function isReadMethod(method?: string): boolean {
  return ["GET", "HEAD"].includes((method ?? "GET").toUpperCase());
}

export function isGatewayStatus(status: number): boolean {
  return GATEWAY_STATUSES.includes(status);
}

/** True for a 502, 503 or 504 from the host. Our own server explains its errors in JSON. */
export function isHostUnavailable(res: Response): boolean {
  const isJson = res.headers.get("content-type")?.includes("json") ?? false;
  return isGatewayStatus(res.status) && !isJson;
}

interface RequestOptions {
  timeoutMs?: number;
  /** For reads. */
  maxTries?: number;
  /** Which answers to a read are worth another try. */
  shouldRetry?: (res: Response) => boolean;
}

/**
 * Sends a request with a time limit and hands the answer to `read`. The limit covers reading the
 * body too.
 *
 * Only reads (GET and HEAD) are tried again. A write is sent once, because the server may have
 * acted on it even when no answer arrived.
 */
export async function sendRequest<T>(
  url: string,
  init: RequestInit,
  read: (res: Response) => Promise<T>,
  options: RequestOptions = {},
): Promise<T> {
  const isRead = isReadMethod(init.method);
  const timeoutMs = options.timeoutMs ?? (isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  const maxTries = isRead ? options.maxTries ?? RETRY_DELAYS_MS.length + 1 : 1;
  const shouldRetry = options.shouldRetry ?? isHostUnavailable;
  const startedAt = Date.now();

  for (let tries = 1; ; tries += 1) {
    const delayMs = RETRY_DELAYS_MS[tries - 1];
    const canRetry = () =>
      tries < maxTries && Date.now() - startedAt + delayMs < RETRY_WINDOW_MS;

    try {
      return await withTimeout(timeoutMs, init.signal, async (signal) => {
        const res = await fetch(url, { ...init, signal });
        if (shouldRetry(res) && canRetry()) throw new RetryableAnswer();
        return read(res);
      });
    } catch (err) {
      // The caller cancelled it, for example because the user left the page.
      if (init.signal?.aborted) throw err;
      const reason = failureReason(err);
      if (!reason) throw err;
      if (!canRetry()) throw new ConnectionError(reason, isRead);
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

class RetryableAnswer extends Error {}
class TimeLimitReached extends Error {}

/** Why no usable answer arrived, or null when the error is about something else. */
function failureReason(err: unknown): ConnectionError["reason"] | null {
  if (err instanceof TimeLimitReached) return "timeout";
  // Browsers and Node report a dropped connection as a TypeError.
  if (err instanceof RetryableAnswer || err instanceof TypeError) return "network";
  return null;
}

async function withTimeout<T>(
  timeoutMs: number,
  callerSignal: AbortSignal | null | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let isTimeUp = false;
  const timer = setTimeout(() => {
    isTimeUp = true;
    controller.abort();
  }, timeoutMs);
  const cancel = () => controller.abort();
  if (callerSignal?.aborted) cancel();
  callerSignal?.addEventListener("abort", cancel);

  try {
    return await run(controller.signal);
  } catch (err) {
    throw isTimeUp ? new TimeLimitReached() : err;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", cancel);
  }
}
