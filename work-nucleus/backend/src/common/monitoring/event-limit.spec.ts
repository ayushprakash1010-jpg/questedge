import type { ErrorEvent } from '@sentry/node';
import { createEventLimit } from './event-limit';

const MINUTE = 60_000;
const event = (value: string, type = 'Error') =>
  ({ exception: { values: [{ type, value }] } }) as ErrorEvent;

describe('createEventLimit', () => {
  let time: number;
  let isAllowed: ReturnType<typeof createEventLimit>;

  beforeEach(() => {
    time = Date.UTC(2027, 0, 2);
    isAllowed = createEventLimit(() => time);
  });

  it('lets a repeated error through once every 10 minutes', () => {
    expect(isAllowed(event('Connection lost'))).toBe(true);
    time += 9 * MINUTE;
    expect(isAllowed(event('Connection lost'))).toBe(false);
    expect(isAllowed(event('Something else'))).toBe(true);
    time += MINUTE;
    expect(isAllowed(event('Connection lost'))).toBe(true);
  });

  it('sees the same error behind other IDs, numbers and query names', () => {
    expect(isAllowed(event('Job 12 failed for 3f2b8c1e-5d4a-4b6f-9c7e-1a2b3c4d5e6f'))).toBe(true);
    expect(isAllowed(event('Job 7 failed for 9c7e3f2b-4b6f-5d4a-9c7e-5e6f1a2b3c4d'))).toBe(false);
    const reason = "Can't reach database server";
    expect(isAllowed(event(`Invalid user.findUnique()\n\n${reason}`))).toBe(true);
    expect(isAllowed(event(`Invalid offer.findMany()\n\n${reason}`))).toBe(false);
  });

  it('stops at 100 a day and starts again the next day', () => {
    const letters = [...'abcdefghijklmnopqrstuvwxyz'];
    const names = letters.flatMap((a) => letters.map((b) => `Error ${a}${b}z`));
    expect(names.filter((name) => isAllowed(event(name)))).toHaveLength(100);
    time += 24 * 60 * MINUTE;
    expect(isAllowed(event('Error aaz'))).toBe(true);
  });
});
