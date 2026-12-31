/** The API sends some totals as text, and leaves out ones that don't exist yet. */
export type Amount = number | string | null | undefined;

const wholeRupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export interface MoneyTotal {
  currency: string;
  amount: number;
}

/** Reward money in one currency, as the dashboards receive it. */
export interface RewardTotals {
  currency: string;
  potential: number;
  eligible: number;
  pendingApproval: number;
  approved: number;
  paid: number;
  earned: number;
  avgPerHire: number;
}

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

const codeOf = (currency?: string | null) => currency?.trim().toUpperCase() || "INR";

/** Full amount in its own currency: ₹1,70,765 or $2,500. */
export function formatMoney(amount: Amount, currency?: string | null): string {
  const code = codeOf(currency);
  const value = Number(amount) || 0;
  if (code === "INR") return formatInr(value);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    // Not a currency code the browser knows
    return `${code} ${Math.round(value).toLocaleString("en-US")}`;
  }
}

/** Short amount for cards, in its own currency: ₹1.7L or $2.5K. */
export function formatCompactMoney(amount: Amount, currency?: string | null): string {
  const code = codeOf(currency);
  if (code === "INR") return formatCompactInr(amount);
  const value = Number(amount) || 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      notation: "compact",
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return formatMoney(value, code);
  }
}

/**
 * One total for each currency, rupees first. There are no exchange rates here, so different
 * currencies are never added into one number.
 */
export function totalsByCurrency(
  rows: { amount: Amount; currency?: string | null }[],
): MoneyTotal[] {
  const totals = new Map<string, number>();
  for (const { amount, currency } of rows) {
    const value = Number(amount) || 0;
    const code = codeOf(currency);
    if (value) totals.set(code, (totals.get(code) ?? 0) + value);
  }
  return Array.from(totals, ([currency, amount]) => ({ currency, amount })).sort(
    (a, b) =>
      Number(b.currency === "INR") - Number(a.currency === "INR") ||
      a.currency.localeCompare(b.currency),
  );
}

/** The rewards in some statuses, added up for each currency. */
export function rewardTotals(
  rewards: { status: string; rewardAmount?: Amount; currency?: string | null }[] | undefined,
  ...statuses: string[]
): MoneyTotal[] {
  return totalsByCurrency(
    (rewards ?? [])
      .filter((reward) => statuses.includes(reward.status))
      .map((reward) => ({ amount: reward.rewardAmount, currency: reward.currency })),
  );
}

/** "₹1,70,765 + $2,500", or ₹0 when there is nothing. */
export function formatTotals(totals: MoneyTotal[], format = formatMoney): string {
  if (totals.length === 0) return format(0);
  return totals.map(({ amount, currency }) => format(amount, currency)).join(" + ");
}
