import type { ErrorEvent } from '@sentry/node';

/**
 * The free Sentry plan takes 5,000 errors a month, for the API and the website together. While the
 * database is down, every request and every background worker fails, which would use that up in hours.
 */
const REPEAT_AFTER_MS = 10 * 60 * 1000;
const MAX_PER_DAY = 100;

/** The same for every copy of an error, even if the record IDs and numbers in its message differ. */
function errorKey({ exception, message = '' }: ErrorEvent): string {
  const error = exception?.values?.at(-1);
  // Prisma puts the reason on the last line, below the name of the query
  const reason = (error?.value ?? message).trim().split('\n').at(-1) ?? '';
  return `${error?.type}: ${reason.replace(/[0-9a-f-]{8,}|\d+/gi, '#')}`;
}

/** Returns a check that lets the same error through once every 10 minutes, and 100 errors a day. */
export function createEventLimit(now: () => number = Date.now) {
  let day = 0;
  let sentToday = 0;
  let lastSent = new Map<string, number>();

  return (event: ErrorEvent): boolean => {
    const time = now();
    const today = Math.floor(time / 86_400_000);
    if (today !== day) {
      day = today;
      sentToday = 0;
      lastSent = new Map();
    }
    const key = errorKey(event);
    const isRepeat = time - (lastSent.get(key) ?? -Infinity) < REPEAT_AFTER_MS;
    if (isRepeat || sentToday >= MAX_PER_DAY) return false;
    lastSent.set(key, time);
    sentToday += 1;
    return true;
  };
}
