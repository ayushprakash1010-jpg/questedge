import { unstable_cache } from "next/cache";

export interface CopyLimits {
  /** A copy this young is used without asking the server. */
  freshMs: number;
  /** An older copy is used only when the server does not answer, and never past this age. */
  usableMs: number;
  /** How long to wait for the server when there is a usable copy. */
  waitMs: number;
}

interface StoredCopy<T> {
  value: T;
  loadedAt: number;
}

/**
 * Loads something public, and keeps a copy that all visitors share for when the server is waking
 * up. The key must name everything the value depends on.
 */
export function loadWithCopy<T>(
  key: string[],
  load: () => Promise<T>,
  limits: CopyLimits,
): Promise<T> {
  let request: Promise<T> | undefined;
  // Next may refresh its copy while we ask as well. Both use one request.
  const loadNow = () => (request ??= load());
  const readCopy = unstable_cache(
    async () => ({ value: await loadNow(), loadedAt: Date.now() }),
    key,
    { revalidate: limits.freshMs / 1_000 },
  );
  return preferServer(readCopy, loadNow, limits);
}

/**
 * Next's cache hands out an expired copy once, however old it is, while it loads a new one. This
 * asks the server first in that case.
 */
export async function preferServer<T>(
  readCopy: () => Promise<StoredCopy<T>>,
  loadNow: () => Promise<T>,
  limits: CopyLimits,
): Promise<T> {
  const copy = await readCopy();
  const age = Date.now() - copy.loadedAt;
  if (age <= limits.freshMs) return copy.value;
  if (age > limits.usableMs) return loadNow();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const waitedLongEnough = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(copy.value), limits.waitMs);
  });
  const answer = loadNow().catch(() => copy.value);
  return Promise.race([answer, waitedLongEnough]).finally(() => clearTimeout(timer));
}
