/** The API sends some totals as text, and leaves out ones that don't exist yet. */
export type Amount = number | string | null | undefined;

const wholeRupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

/** Full amount in whole rupees: ₹1,70,765. */
export function formatInr(amount: Amount): string {
  return wholeRupees.format(Number(amount) || 0);
}

/** Short amount for cards and chart axes: ₹85K, ₹1.7L, ₹2.4Cr. */
export function formatCompactInr(amount: Amount): string {
  const value = Number(amount) || 0;
  const size = Math.abs(value);
  if (size >= 1e7) return `₹${+(value / 1e7).toFixed(1)}Cr`;
  if (size >= 1e5) return `₹${+(value / 1e5).toFixed(1)}L`;
  if (size >= 1e3) return `₹${+(value / 1e3).toFixed(1)}K`;
  return formatInr(value);
}
