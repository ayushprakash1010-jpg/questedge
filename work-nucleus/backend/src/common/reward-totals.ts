import { RewardStatus } from '@prisma/client';

export const RUPEES = 'INR';

export interface MoneyTotal {
  currency: string;
  amount: number;
}

/** Reward money in one currency, by how far along it is. */
export interface RewardTotals {
  currency: string;
  potential: number;
  eligible: number;
  pendingApproval: number;
  approved: number;
  paid: number;
  /** Approved and paid. */
  earned: number;
  /** Average of the rewards approved or paid in this currency. */
  avgPerHire: number;
}

const codeOf = (currency?: string | null) => currency?.trim().toUpperCase() || RUPEES;

/** Rupees first, because most roles use them, then the other currencies by code. */
const byCurrencyCode = (a: { currency: string }, b: { currency: string }) =>
  Number(b.currency === RUPEES) - Number(a.currency === RUPEES) ||
  a.currency.localeCompare(b.currency);

/**
 * One total for each currency. We hold no exchange rates, so amounts in different currencies can't
 * be added into one number. Currencies with nothing in them are left out.
 */
export function totalsByCurrency(
  rows: Iterable<{ amount: unknown; currency?: string | null }>,
): MoneyTotal[] {
  const totals = new Map<string, number>();
  for (const { amount, currency } of rows) {
    const value = Number(amount) || 0;
    if (value) totals.set(codeOf(currency), (totals.get(codeOf(currency)) ?? 0) + value);
  }
  return Array.from(totals, ([currency, amount]) => ({ currency, amount })).sort(byCurrencyCode);
}

/** The rupee part of the totals. Older screens show it with a rupee sign. */
export function rupeesIn(totals: MoneyTotal[]): number {
  return totals.find((total) => total.currency === RUPEES)?.amount ?? 0;
}

/** Turns rewards grouped by status and currency into one summary for each currency. */
export function rewardTotalsByCurrency(
  groups: {
    status: RewardStatus;
    currency?: string | null;
    _sum: { rewardAmount?: unknown };
    _count: { id: number };
  }[],
): RewardTotals[] {
  const currencies = new Set(groups.map((group) => codeOf(group.currency)));
  return Array.from(currencies, (currency) => {
    const own = groups.filter((group) => codeOf(group.currency) === currency);
    const sum = (status: RewardStatus) =>
      own
        .filter((group) => group.status === status)
        .reduce((total, group) => total + (Number(group._sum.rewardAmount) || 0), 0);
    const earned = sum('APPROVED') + sum('PAID');
    const earnedCount = own
      .filter((group) => group.status === 'APPROVED' || group.status === 'PAID')
      .reduce((total, group) => total + group._count.id, 0);
    return {
      currency,
      potential: sum('POTENTIAL'),
      eligible: sum('ELIGIBLE'),
      pendingApproval: sum('PENDING_APPROVAL'),
      approved: sum('APPROVED'),
      paid: sum('PAID'),
      earned,
      avgPerHire: earnedCount > 0 ? Math.round(earned / earnedCount) : 0,
    };
  }).sort(byCurrencyCode);
}

/** The rupee summary, or zeros when there are no rupee rewards. */
export function rupeeRewards(totals: RewardTotals[]): RewardTotals {
  return (
    totals.find((total) => total.currency === RUPEES) ?? {
      currency: RUPEES,
      potential: 0,
      eligible: 0,
      pendingApproval: 0,
      approved: 0,
      paid: 0,
      earned: 0,
      avgPerHire: 0,
    }
  );
}
