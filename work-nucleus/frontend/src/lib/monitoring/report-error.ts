/*
 * Error reports to Sentry. Everything here does nothing while NEXT_PUBLIC_SENTRY_DSN is empty.
 */

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

type SentryClient = typeof import("./sentry-client");
let client: Promise<SentryClient> | null = null;

/** Sentry is a download of its own, so pages do not wait for it. Without a DSN it is never loaded. */
function loadClient(): Promise<SentryClient> | null {
  if (typeof window !== "undefined" && DSN) {
    client ??= import("./sentry-client").then((loaded) => {
      loaded.startSentry(DSN);
      return loaded;
    });
  }
  return client;
}

/** From here on, errors that nothing handles are reported. Safe to call more than once. */
export function startMonitoring(): void {
  loadClient()?.catch(() => {
    client = null; // the download failed: try again with the next error
  });
}

/** Reports an error that an error page caught, because Sentry does not see those by itself. */
export function reportPageError(error: Error & { digest?: string }): void {
  loadClient()
    ?.then(({ capturePageError }) => capturePageError(error))
    .catch(() => {
      client = null;
    });
}
