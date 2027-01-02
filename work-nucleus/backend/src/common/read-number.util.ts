/** Reads a number from the address. Missing or invalid text gives the default. */
export function readNumber(text: string | undefined, fallback: number, max: number): number {
  const value = parseInt(text || '', 10);
  return Number.isNaN(value) ? fallback : Math.min(Math.max(value, 1), max);
}
