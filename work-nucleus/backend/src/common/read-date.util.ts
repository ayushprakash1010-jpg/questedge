import { BadRequestException } from '@nestjs/common';

/**
 * Reads the `from` or `to` of a date filter from the address. A plain date (2027-01-31) is that whole
 * day in India: `from` is when it starts and `to` is when it ends.
 */
export function readDate(text: string | undefined, name: 'from' | 'to'): Date | undefined {
  if (!text) return undefined;
  const time = name === 'from' ? '00:00:00.000' : '23:59:59.999';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T${time}+05:30` : text);
  // The database only takes years of up to four digits. An invalid date has no year at all.
  const year = date.getUTCFullYear();
  if (!(year >= 1 && year <= 9999)) {
    throw new BadRequestException(`"${name}" is not a valid date`);
  }
  return date;
}
