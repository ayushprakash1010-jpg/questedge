import { BadRequestException, NotFoundException } from '@nestjs/common';
import { HiringPlanStatus } from '@prisma/client';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { HiringPlansService } from './hiring-plans.service';

const ORG = 'org-1';

const plan = (overrides: Record<string, unknown> = {}) => ({
  id: 'plan-1',
  orgId: ORG,
  title: 'Backend hiring',
  department: 'Engineering',
  status: 'DRAFT',
  quarter: 2,
  year: 2027,
  totalRoles: 4,
  filledRoles: 3,
  notes: null,
  benefits: [],
  skills: [],
  ...overrides,
});

function setup(hiringPlan: any[] = [plan()], hiringPlanSkill: any[] = []) {
  const data: Record<string, any[]> = {
    hiringPlan: [...hiringPlan, plan({ id: 'plan-other', orgId: 'org-2' })],
    hiringPlanSkill,
    user: [
      { id: 'manager-1', orgId: ORG },
      { id: 'outsider', orgId: 'org-2' },
    ],
  };
  const prisma = savingClient(data);
  return { data, prisma, service: new HiringPlansService(prisma) };
}

describe('HiringPlansService', () => {
  describe("another organisation's plan", () => {
    it.each<[string, (service: HiringPlansService) => Promise<unknown>]>([
      ['read it', (s) => s.findOne(ORG, 'plan-other')],
      ['change it', (s) => s.update(ORG, 'plan-other', { title: 'X' })],
      ['cancel it', (s) => s.remove(ORG, 'plan-other')],
      ['clone it', (s) => s.clone(ORG, 'plan-other', 'user-1')],
      ['change its status', (s) => s.updateStatus(ORG, 'plan-other', 'ACTIVE')],
    ])('cannot %s', async (_what, act) => {
      const { data, service } = setup();
      const before = JSON.stringify(data);
      await expect(act(service)).rejects.toThrow(NotFoundException);
      expect(JSON.stringify(data)).toBe(before);
    });
  });

  describe('create', () => {
    const dto: any = {
      title: 'Data hiring',
      hiringManagerId: 'manager-1',
      budgetMin: 1000000,
      budgetMax: 1500000.5,
      skills: [{ skillId: 'skill-1', priority: 'MUST_HAVE', minProficiency: 3 }],
    };

    it('takes the organisation and author from the signed-in user', async () => {
      const { data, service } = setup();
      await service.create(ORG, 'user-1', dto);
      const saved = data.hiringPlan.at(-1);
      expect(saved).toMatchObject({ orgId: ORG, createdById: 'user-1', benefits: [] });
      expect(saved.budgetMax.toString()).toBe('1500000.5');
      expect(saved).not.toHaveProperty('skills');
    });

    it('saves the skills against the new plan', async () => {
      const { data, prisma, service } = setup();
      await service.create(ORG, 'user-1', dto);
      expect(prisma.hiringPlanSkill.createMany).toHaveBeenCalledWith({
        data: [
          {
            hiringPlanId: data.hiringPlan.at(-1).id,
            skillId: 'skill-1',
            priority: 'MUST_HAVE',
            minProficiency: 3,
          },
        ],
      });
    });
  });

  describe('findAll', () => {
    it("lists only the organisation's own plans and hides the ones behind mandates", async () => {
      const { service } = setup([
        plan(),
        plan({ id: 'plan-noted', notes: 'Urgent' }),
        plan({ id: 'plan-internal', notes: '[MANDATE_PIPELINE:mandate-1]' }),
      ]);
      const { data, meta } = await service.findAll(ORG, {});
      expect(data.map((p) => p.id)).toEqual(['plan-1', 'plan-noted']);
      expect(meta).toEqual({ total: 2, page: 1, limit: 20, totalPages: 1 });
    });

    it('applies filters on top of the organisation', async () => {
      const { service } = setup([
        plan(),
        plan({ id: 'plan-2', status: 'ACTIVE', department: 'Sales' }),
        plan({ id: 'plan-3', status: 'ACTIVE', year: 2026 }),
      ]);
      const ids = async (query: any) => (await service.findAll(ORG, query)).data.map((p) => p.id);
      await expect(ids({ status: 'ACTIVE' })).resolves.toEqual(['plan-2', 'plan-3']);
      await expect(ids({ status: 'ACTIVE', year: 2026 })).resolves.toEqual(['plan-3']);
      await expect(ids({ department: 'sale' })).resolves.toEqual(['plan-2']);
    });

    it('works out the page to read', async () => {
      const { prisma, service } = setup([plan(), plan({ id: 'plan-2' }), plan({ id: 'plan-3' })]);
      const { meta } = await service.findAll(ORG, { page: 2, limit: 2 });
      expect(prisma.hiringPlan.findMany.mock.calls[0][0]).toMatchObject({
        skip: 2,
        take: 2,
        orderBy: { createdAt: 'desc' },
      });
      expect(meta.totalPages).toBe(2);
    });
  });

  describe('update', () => {
    const skill = { id: 's-1', hiringPlanId: 'plan-1', skillId: 'skill-1' };

    it('writes only the fields that were sent, including empty ones', async () => {
      const { prisma, service } = setup();
      await service.update(ORG, 'plan-1', { title: 'New title', notes: '', budgetMin: 0 });
      const { data } = prisma.hiringPlan.update.mock.calls[0][0];
      expect(Object.keys(data).sort()).toEqual(['budgetMin', 'notes', 'title']);
      expect(data.budgetMin.toString()).toBe('0');
    });

    it('keeps skills when they are not sent and clears them for an empty list', async () => {
      const { data, service } = setup([plan()], [skill]);
      await service.update(ORG, 'plan-1', { title: 'X' });
      expect(data.hiringPlanSkill).toHaveLength(1);
      await service.update(ORG, 'plan-1', { skills: [] });
      expect(data.hiringPlanSkill).toHaveLength(0);
    });
  });

  it('only accepts a hiring manager from the organisation', async () => {
    const { data, service } = setup();
    const before = JSON.stringify(data);
    const dto: any = { title: 'X', budgetMin: 1, budgetMax: 2, hiringManagerId: 'outsider' };
    await expect(service.create(ORG, 'user-1', dto)).rejects.toThrow('Hiring manager not found');
    await expect(
      service.update(ORG, 'plan-1', { hiringManagerId: 'outsider' }),
    ).rejects.toThrow('Hiring manager not found');
    expect(JSON.stringify(data)).toBe(before);

    await service.update(ORG, 'plan-1', { hiringManagerId: 'manager-1' });
    expect(data.hiringPlan[0].hiringManager).toEqual({ connect: { id: 'manager-1' } });
  });

  it('cancels a plan instead of deleting it', async () => {
    const { data, service } = setup();
    await service.remove(ORG, 'plan-1');
    expect(data.hiringPlan[0].status).toBe('CANCELLED');
  });

  describe('updateStatus', () => {
    const allowed = ['DRAFT>ACTIVE', 'DRAFT>CANCELLED', 'ACTIVE>COMPLETED', 'ACTIVE>CANCELLED',
      'COMPLETED>ACTIVE', 'CANCELLED>DRAFT'];
    const statuses = Object.values(HiringPlanStatus);
    const moves = statuses.flatMap((from) => statuses.map((to) => [from, to] as const));

    it.each(moves)('%s to %s', async (from, to) => {
      const { data, service } = setup([plan({ status: from })]);
      const move = service.updateStatus(ORG, 'plan-1', to);
      if (allowed.includes(`${from}>${to}`)) {
        await expect(move).resolves.toMatchObject({ status: to });
      } else {
        await expect(move).rejects.toThrow(BadRequestException);
        expect(data.hiringPlan[0].status).toBe(from);
      }
    });

    it('rejects a status that does not exist', async () => {
      const { service } = setup();
      await expect(service.updateStatus(ORG, 'plan-1', 'DONE' as any)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  it('clones a plan as a fresh draft owned by the person who cloned it', async () => {
    const skills = [{ skillId: 'skill-1', priority: 'MUST_HAVE', minProficiency: 4 }];
    const { data, prisma, service } = setup([plan({ status: 'ACTIVE', skills })]);
    await service.clone(ORG, 'plan-1', 'user-2');
    const copy = data.hiringPlan.at(-1);
    expect(copy).toMatchObject({
      orgId: ORG,
      title: 'Backend hiring (Copy)',
      status: 'DRAFT',
      totalRoles: 4,
      filledRoles: 0,
      createdById: 'user-2',
    });
    expect(prisma.hiringPlanSkill.createMany.mock.calls[0][0].data).toEqual([
      { hiringPlanId: copy.id, ...skills[0] },
    ]);
  });

  describe('getStats', () => {
    beforeEach(() => jest.useFakeTimers().setSystemTime(new Date(2027, 4, 15)));
    afterEach(() => jest.useRealTimers());

    it('counts open roles on active plans and roles filled this quarter', async () => {
      const { prisma, service } = setup([plan({ status: 'ACTIVE' }), plan({ id: 'plan-2' })]);
      prisma.hiringPlan.aggregate.mockImplementation(async ({ where, _avg }: any) => {
        expect(where).toMatchObject({ orgId: ORG, status: 'ACTIVE' });
        if (_avg) return { _avg: { budgetMin: 10, budgetMax: 20 } };
        return where.quarter
          ? { _sum: { filledRoles: where.quarter === 2 && where.year === 2027 ? 1 : 99 } }
          : { _sum: { totalRoles: 9, filledRoles: 4 } };
      });
      await expect(service.getStats(ORG)).resolves.toEqual({
        totalActivePlans: 1,
        totalOpenRoles: 5,
        filledThisQuarter: 1,
        avgBudgetMin: 10,
        avgBudgetMax: 20,
      });
    });

    it('returns zeros when there is nothing to add up', async () => {
      const { prisma, service } = setup([]);
      const none = { totalRoles: null, filledRoles: null, budgetMin: null, budgetMax: null };
      prisma.hiringPlan.aggregate.mockResolvedValue({ _sum: none, _avg: none });
      expect(Object.values(await service.getStats(ORG))).toEqual([0, 0, 0, 0, 0]);
    });
  });
});
