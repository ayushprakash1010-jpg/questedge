/** Words that mean the one after them has not happened, such as "not signed" or "to be signed". */
const NOT_REACHED = [
  'not',
  'non',
  'un',
  'to',
  'be',
  'partial',
  'partially',
  'pending',
  'awaiting',
  'failed',
];

/**
 * Whether a provider's status text says one of `wanted`, as a whole word. Looking for part of the
 * text would read "undelivered" as "delivered" and "unsigned" as "signed".
 */
export function statusSays(status: unknown, ...wanted: string[]): boolean {
  const words =
    String(status ?? '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z]+/g) ?? [];
  const found = words.findIndex((word) => wanted.includes(word));
  return (
    found >= 0 &&
    !words.slice(0, found).some((word) => NOT_REACHED.includes(word))
  );
}
