import { BadRequestException, NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { CompBudgetService } from './comp-budget.service';

const ORG = 'org-1';

const valid = {
  cycleId: 'cycle-1',
  hikePoolINR: 1000000,
  bonusPoolINR: 200000,
  matrix: { '1': 0, '3': 8, '5': 15 },
  bonusMatrix: { '3': 5, '5': 10 },
};

function setup(status = 'DRAFT') {
  const budget = { id: 'budget-1', orgId: ORG, ...valid, splits: [], hikeCapPct: 50, status };
  const data: Record<string, any[]> = {
    appraisalCycle: [
      { id: 'cycle-1', orgId: ORG },
      { id: 'cycle-other', orgId: 'org-2' },
    ],
    appraisalBudget: [
      budget,
      { ...budget, id: 'budget-other', orgId: 'org-2', cycleId: 'cycle-other' },
    ],
  };
  return { data, service: new CompBudgetService(savingClient(data)) };
}

describe('CompBudgetService', () => {
  it.each<[string, (service: CompBudgetService) => Promise<unknown>]>([
    ['create a budget for its cycle', (s) => s.create(ORG, { ...valid, cycleId: 'cycle-other' })],
    ['read its budget', (s) => s.findOne(ORG, 'budget-other')],
    ['find its budget by cycle', (s) => s.findByCycle(ORG, 'cycle-other')],
    ['change its budget', (s) => s.update(ORG, 'budget-other', { hikeCapPct: 1 })],
    ['approve its budget', (s) => s.approve(ORG, 'budget-other', 'user-1')],
    ['lock its budget', (s) => s.lock(ORG, 'budget-other')],
  ])('another organisation: cannot %s', async (_what, act) => {
    const { data, service } = setup('APPROVED');
    const before = JSON.stringify(data);
    await expect(act(service)).rejects.toThrow(NotFoundException);
    expect(JSON.stringify(data)).toBe(before);
  });

  it("lists only the organisation's own budgets", async () => {
    const budgets = await setup().service.list(ORG);
    expect(budgets.map((b) => b.id)).toEqual(['budget-1']);
  });

  describe('create', () => {
    it('always starts as a draft, with a 50% cap unless one is given', async () => {
      const { data, service } = setup();
      await service.create(ORG, { ...valid, status: 'APPROVED' } as any);
      expect(data.appraisalBudget.at(-1)).toMatchObject({
        orgId: ORG,
        status: 'DRAFT',
        hikeCapPct: 50,
        splits: [],
      });
    });

    it.each<[string, Record<string, unknown>, string]>([
      ['a negative hike pool', { hikePoolINR: -1 }, 'Pools cannot be negative'],
      ['a negative bonus pool', { bonusPoolINR: -1 }, 'Pools cannot be negative'],
      ['a list instead of a matrix', { matrix: [1, 2] }, 'Matrix must be an object'],
      ['a missing matrix', { matrix: undefined }, 'Matrix must be an object'],
      ['a negative percent', { matrix: { '1': -5 } }, 'non-negative numbers'],
      ['a percent that is not a number', { matrix: { '1': 'ten' } }, 'non-negative numbers'],
      [
        'a better rating that earns less',
        { matrix: { '4': 12, '5': 10 } },
        'Matrix not monotonic at rating 5: 10 < 12',
      ],
      ['the same mistake in the bonus matrix', { bonusMatrix: { '1': 3, '2': 1 } }, 'Bonus matrix'],
      ['splits that miss the pool by more than 1%', { splits: [{ hikeINR: 989999 }] }, 'within 1%'],
    ])('rejects %s', async (_what, overrides, message) => {
      const { data, service } = setup();
      const attempt = service.create(ORG, { ...valid, ...overrides } as any);
      await expect(attempt).rejects.toThrow(BadRequestException);
      await expect(attempt).rejects.toThrow(message);
      expect(data.appraisalBudget).toHaveLength(2);
    });

    it('accepts splits within 1% of the pool', async () => {
      const { data, service } = setup();
      const splits = [{ hikeINR: 590000 }, { hikeINR: 400000 }] as any;
      await service.create(ORG, { ...valid, splits });
      expect(data.appraisalBudget).toHaveLength(3);
    });
  });

  describe('update', () => {
    it.each(['LOCKED', 'DISTRIBUTED'])('refuses once the budget is %s', async (status) => {
      const { data, service } = setup(status);
      await expect(service.update(ORG, 'budget-1', { hikePoolINR: 5 })).rejects.toThrow(
        `Budget is ${status}`,
      );
      expect(data.appraisalBudget[0].hikePoolINR).toBe(1000000);
    });

    it('checks a new pool against the splits already saved', async () => {
      const { data, service } = setup();
      data.appraisalBudget[0].splits = [{ hikeINR: 1000000 }];
      await expect(service.update(ORG, 'budget-1', { hikePoolINR: 500000 })).rejects.toThrow(
        'Splits sum to 1000000 but pool is 500000',
      );
    });

    it('checks new splits against the pool already saved', async () => {
      const { data, service } = setup();
      const split = (hikeINR: number) => ({
        splits: [{ scope: { department: 'Sales' }, hikeINR, bonusINR: 0 }],
      });
      await expect(service.update(ORG, 'budget-1', split(989999))).rejects.toThrow('within 1%');
      await expect(service.update(ORG, 'budget-1', split(1010001))).rejects.toThrow('within 1%');
      expect(data.appraisalBudget[0].splits).toEqual([]);

      await service.update(ORG, 'budget-1', split(990000));
      expect(data.appraisalBudget[0].splits).toEqual(split(990000).splits);
      // Removing the splits is fine too
      await service.update(ORG, 'budget-1', { splits: [] });
      expect(data.appraisalBudget[0].splits).toEqual([]);
    });

    it('changes only what was sent', async () => {
      const { data, service } = setup();
      const before = { ...data.appraisalBudget[0] };
      await service.update(ORG, 'budget-1', { hikeCapPct: 0 });
      expect(data.appraisalBudget[0]).toEqual({ ...before, hikeCapPct: 0 });
    });
  });

  it.each([
    ['approve', 'DRAFT', 'APPROVED'],
    ['approve', 'IN_REVIEW', 'APPROVED'],
    ['approve', 'APPROVED', null],
    ['approve', 'LOCKED', null],
    ['lock', 'APPROVED', 'LOCKED'],
    ['lock', 'DISTRIBUTED', 'LOCKED'],
    ['lock', 'DRAFT', null],
    ['lock', 'LOCKED', null],
  ] as const)('%s on a %s budget gives %s', async (action, from, to) => {
    const { data, service } = setup(from);
    const attempt = service[action](ORG, 'budget-1', 'user-1');
    if (to) await attempt;
    else await expect(attempt).rejects.toThrow(BadRequestException);
    expect(data.appraisalBudget[0].status).toBe(to ?? from);
  });

  it('records who approved the budget', async () => {
    const { data, service } = setup();
    await service.approve(ORG, 'budget-1', 'user-1');
    expect(data.appraisalBudget[0]).toMatchObject({
      approvedById: 'user-1',
      approvedAt: expect.any(Date),
    });
  });
});
