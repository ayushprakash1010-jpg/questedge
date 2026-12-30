/**
 * Text for a CSV cell, without quotes. A leading `'` stops Excel and Sheets from running text
 * such as `=HYPERLINK(...)` as a formula. Numbers are left alone, so `-500` stays a number.
 */
export function csvText(value: unknown): string {
  const text = String(value ?? '');
  return typeof value !== 'number' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** A quoted CSV cell that cannot run as a formula. */
export function csvCell(value: unknown): string {
  return `"${csvText(value).replace(/"/g, '""')}"`;
}
