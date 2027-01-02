import { endedDeadlineCutoff, isDeadlineOver } from './application-deadline';

describe('the last day of an application deadline', () => {
  // 10 January, as saved by the form: the end of that day in India
  const deadline = new Date('2027-01-10T23:59:59.999+05:30');
  const at = (now: string) => jest.useFakeTimers({ now: new Date(now) });
  afterEach(() => jest.useRealTimers());

  it.each([
    ['in India', '2027-01-10T23:59:00+05:30'],
    ['in New York', '2027-01-10T23:59:00-05:00'],
    ['in Los Angeles', '2027-01-10T23:59:00-08:00'],
    ['in Honolulu', '2027-01-10T23:59:00-10:00'],
    ['at UTC-12', '2027-01-10T23:59:59-12:00'],
  ])('is not over during the last minute %s', (_where, now) => {
    at(now);
    expect(isDeadlineOver(deadline)).toBe(false);
    expect(isDeadlineOver(deadline.toISOString())).toBe(false);
    expect(deadline < endedDeadlineCutoff()).toBe(false);
  });

  it('is over once the day has ended everywhere', () => {
    at('2027-01-11T00:00:00-12:00');
    expect(isDeadlineOver(deadline)).toBe(true);
    expect(deadline < endedDeadlineCutoff()).toBe(true);
  });

  it.each([null, undefined])('is never over when there is none (%s)', (none) => {
    expect(isDeadlineOver(none)).toBe(false);
  });
});
