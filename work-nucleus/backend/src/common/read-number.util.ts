/** The highest page. Times the page size it still fits in the number the database accepts. */
export const MAX_PAGE = 1_000_000;

/** Reads a number from the address. Missing or invalid text gives the default. */
export function readNumber(
  text: string | undefined,
  fallback: number,
  max: number,
  min = 1,
): number {
  const value = parseInt(text || '', 10);
  return Number.isNaN(value) ? fallback : Math.min(Math.max(value, min), max);
}

export const readPage = (text?: string) => readNumber(text, 1, MAX_PAGE);

/** How many rows to skip. Unlike a page, it starts at 0. */
export const readOffset = (text?: string) => readNumber(text, 0, MAX_PAGE, 0);
