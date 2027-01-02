import { NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { TrainingService } from './training.service';

const ORG = 'org-1';

function setup() {
  const module1 = { id: 'mod-1', orgId: ORG, title: 'Interviewing', isDefault: false };
  const module2 = { id: 'mod-2', orgId: ORG, title: 'Feedback', isDefault: false };
  const other = { id: 'mod-other', orgId: 'org-2', title: 'Theirs', isDefault: true };
  const data: Record<string, any[]> = {
    trainingModule: [module1, module2, other],
    trainingCompletion: [
      { id: 'c-1', userId: 'user-1', moduleId: 'mod-1', module: module1 },
      { id: 'c-2', userId: 'user-1', moduleId: 'mod-other', module: other },
      { id: 'c-3', userId: 'user-2', moduleId: 'mod-2', module: module2 },
    ],
  };
  const prisma = savingClient(data);
  prisma.trainingModule.delete = jest.fn(async () => ({}));
  return { data, prisma, service: new TrainingService(prisma) };
}

describe('TrainingService', () => {
  it.each<[string, (service: TrainingService) => Promise<unknown>]>([
    ['read', (s) => s.findOne(ORG, 'mod-other')],
    ['change', (s) => s.update(ORG, 'mod-other', { title: 'X' })],
    ['delete', (s) => s.remove(ORG, 'mod-other')],
    ['complete', (s) => s.markComplete(ORG, 'mod-other', 'user-2')],
  ])("cannot %s another organisation's module", async (_what, act) => {
    const { data, prisma, service } = setup();
    const before = JSON.stringify(data);
    await expect(act(service)).rejects.toThrow(NotFoundException);
    expect(JSON.stringify(data)).toBe(before);
    expect(prisma.trainingModule.delete).not.toHaveBeenCalled();
  });

  it('creates a module in the signed-in organisation, whatever was sent', async () => {
    const { data, service } = setup();
    await service.create(ORG, { title: 'New', orgId: 'org-2' } as any);
    expect(data.trainingModule.at(-1)).toMatchObject({ title: 'New', orgId: ORG });
  });

  it("shows whether the signed-in person finished each module, not their colleagues' dates", async () => {
    const { prisma, service } = setup();
    const completedAt = new Date('2027-01-02');
    prisma.trainingModule.findMany.mockResolvedValue([
      { id: 'mod-1', completions: [{ completedAt }], _count: { completions: 3 } },
      { id: 'mod-2', completions: [], _count: { completions: 1 } },
    ]);
    const modules = await service.findAll(ORG, 'user-1');
    expect(prisma.trainingModule.findMany.mock.calls[0][0]).toMatchObject({
      where: { orgId: ORG },
      include: { completions: { where: { userId: 'user-1' } } },
    });
    expect(modules).toEqual([
      expect.objectContaining({ id: 'mod-1', completed: true, completedAt, totalCompletions: 3 }),
      expect.objectContaining({ id: 'mod-2', completed: false, completedAt: null }),
    ]);
  });

  it('records a completion once, however often it is sent', async () => {
    const { data, service } = setup();
    await service.markComplete(ORG, 'mod-2', 'user-1');
    await service.markComplete(ORG, 'mod-2', 'user-1');
    const mine = data.trainingCompletion.filter(
      (c) => c.userId === 'user-1' && c.moduleId === 'mod-2',
    );
    expect(mine).toHaveLength(1);
  });

  describe('getProgress', () => {
    it('counts only modules of this organisation', async () => {
      await expect(setup().service.getProgress(ORG, 'user-1')).resolves.toEqual({
        total: 2,
        completed: 1,
        percentage: 50,
      });
    });

    it('is 0% when there are no modules', async () => {
      await expect(setup().service.getProgress('org-empty', 'user-1')).resolves.toEqual({
        total: 0,
        completed: 0,
        percentage: 0,
      });
    });
  });

  it('adds the starter modules once per organisation', async () => {
    const { data, prisma, service } = setup();
    // org-2 already has its starter modules, which must not stop org-1 getting theirs
    await expect(service.seedDefaults(ORG)).resolves.toMatchObject({ count: 4 });
    const added = prisma.trainingModule.createMany.mock.calls[0][0].data;
    expect(added.every((m: any) => m.orgId === ORG && m.isDefault && m.contentMarkdown)).toBe(true);

    data.trainingModule.push(...added);
    await expect(service.seedDefaults(ORG)).resolves.toEqual({
      message: 'Default modules already exist',
    });
    expect(prisma.trainingModule.createMany).toHaveBeenCalledTimes(1);
  });
});
