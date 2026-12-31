import { rewardTotalsByCurrency, rupeeRewards, rupeesIn, totalsByCurrency } from './reward-totals';

describe('totalsByCurrency', () => {
  it('never adds two currencies together, and lists rupees first', () => {
    const totals = totalsByCurrency([
      { amount: 500, currency: 'USD' },
      { amount: '1000.50', currency: 'INR' },
      { amount: 250, currency: 'usd ' },
      { amount: 2000, currency: null },
      { amount: 90, currency: 'AED' },
      { amount: 0, currency: 'EUR' },
    ]);
    expect(totals).toEqual([
      { currency: 'INR', amount: 3000.5 },
      { currency: 'AED', amount: 90 },
      { currency: 'USD', amount: 750 },
    ]);
    expect(rupeesIn(totals)).toBe(3000.5);
    expect(rupeesIn([{ currency: 'USD', amount: 750 }])).toBe(0);
  });
});

describe('rewardTotalsByCurrency', () => {
  const group = (status: any, currency: string, amount: number, count: number) => ({
    status,
    currency,
    _sum: { rewardAmount: amount },
    _count: { id: count },
  });

  it('sums each status, and averages only what was approved or paid', () => {
    const totals = rewardTotalsByCurrency([
      group('PAID', 'USD', 3000, 2),
      group('POTENTIAL', 'INR', 40000, 4),
      group('APPROVED', 'INR', 30000, 1),
      group('PAID', 'INR', 50000, 2),
      group('CANCELLED', 'INR', 99999, 1),
    ]);
    expect(totals).toEqual([
      expect.objectContaining({ currency: 'INR', potential: 40000, approved: 30000, paid: 50000, earned: 80000, avgPerHire: 26667 }),
      expect.objectContaining({ currency: 'USD', potential: 0, paid: 3000, earned: 3000, avgPerHire: 1500 }),
    ]);
    expect(rupeeRewards(totals).earned).toBe(80000);
  });

  it('is all zeros without rupee rewards', () => {
    expect(rewardTotalsByCurrency([])).toEqual([]);
    expect(rupeeRewards(rewardTotalsByCurrency([group('PAID', 'USD', 3000, 2)]))).toMatchObject({
      currency: 'INR',
      earned: 0,
      avgPerHire: 0,
    });
  });
});
