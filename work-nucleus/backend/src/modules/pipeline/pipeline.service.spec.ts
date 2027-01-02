import { BadRequestException, NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { PipelineService } from './pipeline.service';

const ORG = 'org-1';

function setup(settings: Record<string, unknown> = {}) {
  const ownPlan = { id: 'plan-1', orgId: ORG };
  const otherPlan = { id: 'plan-other', orgId: 'org-2' };
  const stage = (id: string, hiringPlan: any, stageOrder: number) => ({
    id,
    hiringPlanId: hiringPlan.id,
    hiringPlan,
    name: id,
    stageOrder,
  });
  const data: Record<string, any[]> = {
    hiringPlan: [ownPlan, otherPlan, { id: 'plan-empty', orgId: ORG }],
    pipelineStage: [
      // The query sorts by stageOrder, so the last stage comes first here
      stage('technical', ownPlan, 2),
      stage('screening', ownPlan, 1),
      stage('other-stage', otherPlan, 1),
    ],
    pipelineStageInterviewer: [{ id: 'i-1', stageId: 'screening', userId: 'user-1' }],
    candidateApplication: [],
    user: [
      { id: 'user-1', orgId: ORG },
      { id: 'user-2', orgId: ORG },
      { id: 'outsider', orgId: 'org-2' },
    ],
  };
  const prisma = savingClient(data);
  prisma.pipelineStage.delete = jest.fn(async () => ({}));
  prisma.orgSettings = {
    findUnique: jest.fn(async ({ where }: any) => (where.orgId === ORG ? { settings } : null)),
  };
  const service = new PipelineService(prisma);
  return { data, prisma, service };
}

/** As in Postgres, what a transaction saves can only be read from outside once it has ended. */
function hideUntilSaved({ data, prisma }: { data: Record<string, any[]>; prisma: any }) {
  prisma.$transaction = jest.fn(async (work: (tx: any) => Promise<unknown>) => {
    const inside = Object.fromEntries(
      Object.entries(data).map(([model, rows]) => [model, rows.map((row) => ({ ...row }))]),
    );
    const result = await work(savingClient(inside));
    for (const [model, rows] of Object.entries(inside)) data[model].splice(0, Infinity, ...rows);
    for (const stage of data.pipelineStage) {
      stage.hiringPlan = data.hiringPlan.find((plan) => plan.id === stage.hiringPlanId);
    }
    return result;
  });
}

describe('PipelineService', () => {
  describe("another organisation's pipeline", () => {
    it.each<[string, (service: PipelineService) => Promise<unknown>]>([
      ['add a stage', (s) => s.createStage('plan-other', { name: 'X' } as any, ORG)],
      ['list stages', (s) => s.getStages('plan-other', ORG)],
      ['reorder stages', (s) => s.reorderStages('plan-other', { stageIds: ['other-stage'] }, ORG)],
      ['apply the default template', (s) => s.createDefaultTemplate('plan-other', ORG)],
      ['read a stage', (s) => s.getStageById('other-stage', ORG)],
      ['change a stage', (s) => s.updateStage('other-stage', { name: 'X' }, ORG)],
      ['delete a stage', (s) => s.deleteStage('other-stage', ORG)],
    ])('cannot %s', async (_what, act) => {
      const { data, prisma, service } = setup();
      const before = JSON.stringify(data);

      await expect(act(service)).rejects.toThrow(NotFoundException);

      expect(JSON.stringify(data)).toBe(before);
      for (const write of ['create', 'createMany', 'update', 'delete']) {
        expect(prisma.pipelineStage[write]).not.toHaveBeenCalled();
      }
    });
  });

  describe('createStage', () => {
    // Only what gets saved is checked here, so the read-back is replaced
    const create = async (settings: Record<string, unknown>, dto: any) => {
      const world = setup(settings);
      jest.spyOn(world.service, 'getStageById').mockResolvedValue({} as any);
      await world.service.createStage('plan-1', dto, ORG);
      return world;
    };

    it('puts the new stage after the last one', async () => {
      const { data, prisma } = await create({}, { name: 'HR Round', stageType: 'HR' });
      expect(prisma.pipelineStage.findFirst.mock.calls[0][0]).toMatchObject({
        where: { hiringPlanId: 'plan-1' },
        orderBy: { stageOrder: 'desc' },
      });
      expect(data.pipelineStage.at(-1)).toMatchObject({
        name: 'HR Round',
        hiringPlanId: 'plan-1',
        stageOrder: 3,
        skillsToEvaluate: [],
      });
    });

    it('starts at 1 on an empty pipeline', async () => {
      const { data, service } = setup();
      jest.spyOn(service, 'getStageById').mockResolvedValue({} as any);
      await service.createStage('plan-empty', { name: 'First', stageType: 'HR' }, ORG);
      expect(data.pipelineStage.at(-1)).toMatchObject({ stageOrder: 1 });
    });

    it('saves interviewers as optional unless marked mandatory', async () => {
      const { data, prisma } = await create(
        {},
        {
          name: 'Panel',
          stageType: 'TECHNICAL',
          interviewers: [{ userId: 'user-1' }, { userId: 'user-2', isMandatory: true }],
        },
      );
      const stageId = data.pipelineStage.at(-1).id;
      expect(prisma.pipelineStageInterviewer.createMany).toHaveBeenCalledWith({
        data: [
          { stageId, userId: 'user-1', isMandatory: false },
          { stageId, userId: 'user-2', isMandatory: true },
        ],
      });
      expect(data.pipelineStage.at(-1)).not.toHaveProperty('interviewers');
    });

    it('stops at the number of rounds set by the organisation', async () => {
      const { data, service } = setup({ maxInterviewRounds: 2 });
      await expect(
        service.createStage('plan-1', { name: 'Third', stageType: 'HR' }, ORG),
      ).rejects.toThrow('Maximum interview rounds (2)');
      expect(data.pipelineStage).toHaveLength(3);
    });

    it.each([{ maxInterviewRounds: 3 }, { maxInterviewRounds: 0 }, {}])(
      'allows another round with settings %j',
      async (settings) => {
        const { data } = await create(settings, { name: 'Third', stageType: 'HR' });
        expect(data.pipelineStage).toHaveLength(4);
      },
    );
  });

  it('returns a stage as it was saved, when adding and when changing one', async () => {
    const world = setup();
    hideUntilSaved(world);
    const added = await world.service.createStage('plan-1', { name: 'Panel', stageType: 'HR' }, ORG);
    expect(added).toMatchObject({ name: 'Panel', stageOrder: 3 });
    expect(world.data.pipelineStage).toHaveLength(4);

    await expect(
      world.service.updateStage(added.id, { name: 'Final panel' }, ORG),
    ).resolves.toMatchObject({ id: added.id, name: 'Final panel' });
  });

  it('only accepts interviewers from the organisation', async () => {
    const { data, service } = setup();
    const before = JSON.stringify(data);
    const interviewers = [{ userId: 'user-1' }, { userId: 'outsider' }];
    for (const attempt of [
      service.createStage('plan-1', { name: 'Panel', stageType: 'HR', interviewers }, ORG),
      service.updateStage('screening', { interviewers }, ORG),
    ]) {
      await expect(attempt).rejects.toThrow('Interviewer not found in organization');
    }
    expect(JSON.stringify(data)).toBe(before);
  });

  describe('updateStage', () => {
    it('leaves interviewers alone when they are not sent', async () => {
      const { data, prisma, service } = setup();
      await service.updateStage('screening', { name: 'Phone screen' }, ORG);
      expect(data.pipelineStage.find((s) => s.id === 'screening')).toMatchObject({
        name: 'Phone screen',
        stageOrder: 1,
      });
      expect(data.pipelineStageInterviewer).toHaveLength(1);
      expect(prisma.pipelineStageInterviewer.createMany).not.toHaveBeenCalled();
    });

    it('clears interviewers when an empty list is sent', async () => {
      const { data, prisma, service } = setup();
      await service.updateStage('screening', { interviewers: [] }, ORG);
      expect(data.pipelineStageInterviewer).toHaveLength(0);
      expect(prisma.pipelineStageInterviewer.createMany).not.toHaveBeenCalled();
    });

    it('replaces interviewers when a new list is sent', async () => {
      const { data, prisma, service } = setup();
      await service.updateStage('screening', { interviewers: [{ userId: 'user-2' }] }, ORG);
      expect(data.pipelineStageInterviewer).toHaveLength(0);
      expect(prisma.pipelineStageInterviewer.createMany).toHaveBeenCalledWith({
        data: [{ stageId: 'screening', userId: 'user-2', isMandatory: false }],
      });
    });
  });

  describe('deleteStage', () => {
    it('refuses while active candidates are in the stage', async () => {
      const { data, prisma, service } = setup();
      data.candidateApplication.push({ id: 'a-1', currentStageId: 'screening', status: 'ACTIVE' });
      await expect(service.deleteStage('screening', ORG)).rejects.toThrow('1 active candidate(s)');
      expect(prisma.pipelineStage.delete).not.toHaveBeenCalled();
    });

    it('ignores rejected candidates and candidates in other stages', async () => {
      const { data, prisma, service } = setup();
      data.candidateApplication.push(
        { id: 'a-1', currentStageId: 'screening', status: 'REJECTED' },
        { id: 'a-2', currentStageId: 'technical', status: 'ACTIVE' },
      );
      await expect(service.deleteStage('screening', ORG)).resolves.toEqual({ deleted: true });
      expect(prisma.pipelineStage.delete).toHaveBeenCalledWith({ where: { id: 'screening' } });
    });
  });

  it('numbers stages from 1 in the order sent', async () => {
    const { data, service } = setup();
    await service.reorderStages('plan-1', { stageIds: ['technical', 'screening'] }, ORG);
    const order = Object.fromEntries(data.pipelineStage.map((s) => [s.id, s.stageOrder]));
    expect(order).toMatchObject({ technical: 1, screening: 2 });
  });

  it('does not reorder stages of another organisation or another plan', async () => {
    const { data, service } = setup();
    data.pipelineStage.push({ id: 'elsewhere', hiringPlanId: 'plan-empty', stageOrder: 1 });
    const before = JSON.stringify(data);
    for (const id of ['other-stage', 'elsewhere', 'missing']) {
      await expect(
        service.reorderStages('plan-1', { stageIds: ['technical', id] }, ORG),
      ).rejects.toThrow('Stage not found in this hiring plan');
    }
    expect(JSON.stringify(data)).toBe(before);
  });

  describe('createDefaultTemplate', () => {
    it('fills an empty pipeline, from Screening to Offer', async () => {
      const { prisma, service } = setup();
      await service.createDefaultTemplate('plan-empty', ORG);
      const stages = prisma.pipelineStage.createMany.mock.calls[0][0].data;
      expect(stages.map((s: any) => s.stageOrder)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(stages.every((s: any) => s.hiringPlanId === 'plan-empty')).toBe(true);
      expect([stages[0].stageType, stages[5].stageType]).toEqual(['SCREENING', 'OFFER']);
    });

    it('never adds to a pipeline that already has stages', async () => {
      const { prisma, service } = setup();
      await expect(service.createDefaultTemplate('plan-1', ORG)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.pipelineStage.createMany).not.toHaveBeenCalled();
    });
  });
});
