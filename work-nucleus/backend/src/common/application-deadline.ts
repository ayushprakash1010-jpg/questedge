/**
 * A deadline is saved as the end of its last day in India (see `parseApplicationDeadline`). That day
 * ends last at UTC-12, which is 17.5 hours later.
 */
const LAST_DAY_ENDS_LATER_MS = 17.5 * 60 * 60 * 1000;

/** Deadlines before this moment are over everywhere in the world. */
export function endedDeadlineCutoff(): Date {
  return new Date(Date.now() - LAST_DAY_ENDS_LATER_MS);
}

/**
 * Whether the last day is over everywhere. The server doesn't know where a visitor is, so it
 * accepts applications until then; pages close the role when the visitor's own last day ends
 * (see `getMandateDeadlineState` in frontend/src/lib/mandate-utils.ts).
 */
export function isDeadlineOver(deadline?: Date | string | null): boolean {
  return Boolean(deadline) && new Date(deadline!) < endedDeadlineCutoff();
}
