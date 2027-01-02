import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { GoalsService } from './goals.service';

const ORG = 'org-1';

function setup() {
  const cycle = { id: 'cycle-1', orgId: ORG };
  const goal = (id: string, overrides = {}) => ({
    id,
    cycleId: 'cycle-1',
    cycle,
    employeeId: 'emp-1',
    managerId: 'manager-1',
    type: 'OKR',
    title: id,
    weight: 40,
    status: 'DRAFT',
    ...overrides,
  });
  const user = (id: string, orgId = ORG, isActive = true) => ({ id, orgId, isActive });
  const data: Record<string, any[]> = {
    appraisalCycle: [cycle, { id: 'cycle-2', orgId: ORG }, { id: 'cycle-other', orgId: 'org-2' }],
    user: [
      user('emp-1'),
      user('emp-2'),
      user('manager-1'),
      user('hr-1'),
      user('left', ORG, false),
      user('outsider', 'org-2'),
    ],
    goal: [
      goal('goal-1'),
      goal('goal-2', { weight: 30 }),
      goal('goal-other', { cycleId: 'cycle-other', cycle: { id: 'cycle-other', orgId: 'org-2' } }),
    ],
    orgGoal: [
      { id: 'org-goal-1', orgId: ORG, cycleId: 'cycle-1', title: 'Grow', ownerId: 'manager-1' },
      { id: 'org-goal-other', orgId: 'org-2', cycleId: 'cycle-other', title: 'Theirs' },
    ],
  };
  const prisma = savingClient(data);
  return { data, prisma, service: new GoalsService(prisma) };
}

const dto = (overrides = {}): any => ({
  cycleId: 'cycle-1',
  employeeId: 'emp-2',
  managerId: 'manager-1',
  type: 'OKR',
  title: 'Ship it',
  weight: 20,
  ...overrides,
});

describe('GoalsService', () => {
  it.each<[string, (service: GoalsService) => Promise<unknown>]>([
    ['add a goal to its cycle', (s) => s.create(ORG, 'hr-1', Role.HR, dto({ cycleId: 'cycle-other' }))],
    ['list its goals', (s) => s.listForCycle(ORG, 'cycle-other')],
    ["list its employees' goals", (s) => s.listForEmployee(ORG, 'cycle-other', 'emp-1')],
    ["list its managers' goals", (s) => s.listForManager(ORG, 'cycle-other', 'manager-1')],
    ['change its goal', (s) => s.update(ORG, 'goal-other', 'hr-1', Role.ADMIN, { title: 'X' })],
    ['agree its goal', (s) => s.agree(ORG, 'goal-other', 'hr-1', Role.ADMIN)],
    ['copy goals from it', (s) => s.copyFromPreviousCycle(ORG, 'cycle-other', 'cycle-1', 'emp-1')],
    ['copy goals into it', (s) => s.copyFromPreviousCycle(ORG, 'cycle-1', 'cycle-other', 'emp-1')],
    ['share out its org goal', (s) => s.cascadeOrgGoal(ORG, 'org-goal-other', ['emp-1'])],
    ['add an org goal to it', (s) => s.createOrgGoal(ORG, { cycleId: 'cycle-other', title: 'X' })],
  ])('another organisation: cannot %s', async (_what, act) => {
    const { data, prisma, service } = setup();
    const before = JSON.stringify(data);
    await expect(act(service)).rejects.toThrow(NotFoundException);
    expect(JSON.stringify(data)).toBe(before);
    expect(prisma.goal.createMany).not.toHaveBeenCalled();
  });

  it("lists only the organisation's own active people and org goals", async () => {
    const { service } = setup();
    const people = await service.listOrgUsers(ORG);
    expect(people.map((u) => u.id)).toEqual(['emp-1', 'emp-2', 'manager-1', 'hr-1']);
    await expect(service.listOrgGoals(ORG, 'cycle-other')).resolves.toEqual([]);
  });

  describe('create', () => {
    it('lets people add their own goals, but not goals for someone else', async () => {
      const { data, service } = setup();
      await service.create(ORG, 'emp-2', Role.VIEWER, dto());
      expect(data.goal.at(-1)).toMatchObject({ employeeId: 'emp-2', title: 'Ship it' });
      await expect(service.create(ORG, 'emp-1', Role.VIEWER, dto())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('does not let someone be their own reviewer, unless HR sets it', async () => {
      const own = dto({ managerId: 'emp-2' });
      const { service } = setup();
      await expect(service.create(ORG, 'emp-2', Role.VIEWER, own)).rejects.toThrow(
        'your own goal reviewer',
      );
      await expect(service.create(ORG, 'hr-1', Role.HR, own)).resolves.toBeDefined();
    });

    it.each([
      ['someone from another organisation', { employeeId: 'outsider' }],
      ['a manager from another organisation', { managerId: 'outsider' }],
      ['someone who has left', { employeeId: 'left' }],
      ['an org goal from another organisation', { alignedToOrgGoalId: 'org-goal-other' }],
    ])('rejects %s', async (_who, overrides) => {
      const { data, service } = setup();
      await expect(service.create(ORG, 'hr-1', Role.HR, dto(overrides))).rejects.toThrow(
        NotFoundException,
      );
      expect(data.goal).toHaveLength(3);
    });

    it('keeps the total weight at 100 or less', async () => {
      const { service } = setup();
      // emp-1 already has 40 + 30
      const add = (weight: number) =>
        service.create(ORG, 'hr-1', Role.HR, dto({ employeeId: 'emp-1', weight }));
      await expect(add(31)).rejects.toThrow('Total goal weight would be 101');
      await expect(add(30)).resolves.toBeDefined();
      await expect(add(1)).rejects.toThrow(BadRequestException);
    });
  });

  describe('update', () => {
    const update = (userId: string, role: Role, change: any) =>
      setup().service.update(ORG, 'goal-1', userId, role, change);

    it('lets an employee rate themselves but not fill in the manager part', async () => {
      await expect(update('emp-1', Role.VIEWER, { selfRating: 4 })).resolves.toMatchObject({
        selfRating: 4,
      });
      for (const change of [
        { managerRating: 5 },
        { managerComment: 'Great' },
        { managerId: 'emp-2' },
        { employeeId: 'emp-2' },
      ]) {
        await expect(update('emp-1', Role.VIEWER, change)).rejects.toThrow(ForbiddenException);
      }
    });

    it('lets the manager and HR rate, and nobody else', async () => {
      const change = { managerRating: 5 };
      await expect(update('manager-1', Role.HIRING_MANAGER, change)).resolves.toMatchObject(change);
      await expect(update('hr-1', Role.HR, change)).resolves.toMatchObject(change);
      await expect(update('emp-2', Role.HIRING_MANAGER, change)).rejects.toThrow(
        'not authorized to update this goal',
      );
    });

    it('does not count the old weight of the same goal', async () => {
      await expect(update('hr-1', Role.HR, { weight: 70 })).resolves.toMatchObject({ weight: 70 });
      await expect(update('hr-1', Role.HR, { weight: 71 })).rejects.toThrow(
        'Total goal weight would be 101',
      );
    });
  });

  describe('people and links from another organisation', () => {
    it.each([
      ['employee', { employeeId: 'outsider' }],
      ['manager', { managerId: 'outsider' }],
      ['someone who has left', { managerId: 'left' }],
      ['cycle', { cycleId: 'cycle-other' }],
      ['org goal', { alignedToOrgGoalId: 'org-goal-other' }],
    ])('cannot be put on an existing goal: %s', async (_what, change) => {
      const { data, service } = setup();
      const before = JSON.stringify(data);
      await expect(service.update(ORG, 'goal-1', 'hr-1', Role.HR, change)).rejects.toThrow(
        NotFoundException,
      );
      expect(JSON.stringify(data)).toBe(before);
    });

    it('cannot be given a shared goal', async () => {
      const { prisma, service } = setup();
      await expect(
        service.cascadeOrgGoal(ORG, 'org-goal-1', ['emp-1', 'outsider']),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.goal.createMany).not.toHaveBeenCalled();
    });

    it('cannot own an org goal or be its parent', async () => {
      const { data, service } = setup();
      const add = (more: object) =>
        service.createOrgGoal(ORG, { cycleId: 'cycle-1', title: 'Grow more', ...more });
      await expect(add({ ownerId: 'outsider' })).rejects.toThrow(NotFoundException);
      await expect(add({ parentId: 'org-goal-other' })).rejects.toThrow(NotFoundException);
      expect(data.orgGoal).toHaveLength(2);
      await add({ ownerId: 'manager-1', parentId: 'org-goal-1' });
      expect(data.orgGoal).toHaveLength(3);
    });
  });

  it('still lets HR edit a goal whose manager has left', async () => {
    const { data, service } = setup();
    data.goal[0].managerId = 'left';
    const change = { title: 'Updated', managerId: 'left', employeeId: 'emp-1' };
    await expect(
      service.update(ORG, 'goal-1', 'hr-1', Role.HR, change),
    ).resolves.toMatchObject({ title: 'Updated' });
  });

  describe('agree', () => {
    it('is for the assigned manager or HR', async () => {
      for (const [userId, role] of [
        ['manager-1', Role.HIRING_MANAGER],
        ['hr-1', Role.HR],
      ] as const) {
        const { data, service } = setup();
        await service.agree(ORG, 'goal-1', userId, role);
        expect(data.goal[0].status).toBe('AGREED');
      }
    });

    it('is not for the employee or another manager', async () => {
      const { data, service } = setup();
      await expect(service.agree(ORG, 'goal-1', 'emp-1', Role.VIEWER)).rejects.toThrow(
        'cannot self-approve',
      );
      await expect(service.agree(ORG, 'goal-1', 'emp-2', Role.HIRING_MANAGER)).rejects.toThrow(
        ForbiddenException,
      );
      expect(data.goal[0].status).toBe('DRAFT');
    });

    it('changes nothing the second time', async () => {
      const { data, prisma, service } = setup();
      data.goal[0].status = 'AGREED';
      await service.agree(ORG, 'goal-1', 'hr-1', Role.HR);
      expect(prisma.goal.update).not.toHaveBeenCalled();
    });
  });

  it('copies goals into the next cycle as drafts, without old ratings', async () => {
    const { data, prisma, service } = setup();
    Object.assign(data.goal[0], { status: 'AGREED', selfRating: 5, managerRating: 4 });
    await expect(
      service.copyFromPreviousCycle(ORG, 'cycle-1', 'cycle-2', 'emp-1'),
    ).resolves.toEqual({ copied: 2 });
    const [copy] = prisma.goal.createMany.mock.calls[0][0].data;
    expect(copy).toMatchObject({ cycleId: 'cycle-2', title: 'goal-1', weight: 40, status: 'DRAFT' });
    expect(copy).not.toHaveProperty('managerRating');
    expect(copy).not.toHaveProperty('selfRating');
  });

  it('shares an org goal out to each report as a draft', async () => {
    const { prisma, service } = setup();
    await expect(service.cascadeOrgGoal(ORG, 'org-goal-1', [])).resolves.toEqual({ created: 0 });
    expect(prisma.goal.createMany).not.toHaveBeenCalled();

    await expect(
      service.cascadeOrgGoal(ORG, 'org-goal-1', ['emp-1', 'emp-2'], { weight: 10 }),
    ).resolves.toEqual({ created: 2 });
    const goals = prisma.goal.createMany.mock.calls[0][0].data;
    expect(goals.map((g: any) => g.employeeId)).toEqual(['emp-1', 'emp-2']);
    expect(goals[0]).toMatchObject({
      cycleId: 'cycle-1',
      managerId: 'manager-1',
      title: 'Grow',
      weight: 10,
      alignedToOrgGoalId: 'org-goal-1',
      status: 'DRAFT',
    });
  });
});
