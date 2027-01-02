import { BadRequestException, NotFoundException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { AppraisalCyclesService } from './appraisal-cycles.service';

const ORG = 'org-1';

function setup(status = 'DRAFT', more: Record<string, any[]> = {}) {
  const data: Record<string, any[]> = {
    appraisalCycle: [
      { id: 'cycle-1', orgId: ORG, status },
      { id: 'cycle-other', orgId: 'org-2', status },
    ],
    goal: [],
    appraisalAssessment: [],
    ...more,
  };
  const service = new AppraisalCyclesService(savingClient(data));
  return { data, service, status: () => data.appraisalCycle[0].status };
}

describe('AppraisalCyclesService', () => {
  it.each<[string, (service: AppraisalCyclesService) => Promise<unknown>]>([
    ['read', (s) => s.findOne(ORG, 'cycle-other')],
    ['advance', (s) => s.advanceStage(ORG, 'cycle-other')],
    ['move', (s) => s.setStage(ORG, 'cycle-other', 'CLOSED')],
    ['reopen reviews in', (s) => s.reopenAssessment(ORG, 'cycle-other', 'emp-1', 'a mistake')],
  ])("cannot %s another organisation's cycle", async (_what, act) => {
    const { data, service } = setup('DRAFT', {
      appraisalAssessment: [
        { id: 'a-1', cycleId: 'cycle-other', employeeId: 'emp-1', status: 'SUBMITTED' },
      ],
    });
    const before = JSON.stringify(data);
    await expect(act(service)).rejects.toThrow(NotFoundException);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('creates a cycle only when it ends after it starts', async () => {
    const { data, service } = setup();
    const dto: any = { name: 'FY27', startDate: new Date('2027-04-01'), ratingScale: [] };
    for (const endDate of [new Date('2027-04-01'), new Date('2027-03-31')]) {
      await expect(service.create(ORG, { ...dto, endDate })).rejects.toThrow(BadRequestException);
    }
    await service.create(ORG, { ...dto, endDate: new Date('2028-03-31') });
    expect(data.appraisalCycle).toHaveLength(3);
    expect(data.appraisalCycle[2]).toMatchObject({ orgId: ORG, weights: {}, eligibilityRules: {} });
  });

  it('advances one stage at a time until it is closed', async () => {
    const { service, status } = setup('DRAFT', { goal: [{ id: 'g-1', cycleId: 'cycle-1' }] });
    const seen: string[] = [];
    for (let i = 0; i < 7; i++) {
      await service.advanceStage(ORG, 'cycle-1');
      seen.push(status());
    }
    expect(seen).toEqual([
      'GOAL_SETTING',
      'SELF_ASSESSMENT',
      'MANAGER_REVIEW',
      'PEER_FEEDBACK',
      'CALIBRATION',
      'COMMUNICATED',
      'CLOSED',
    ]);
    await expect(service.advanceStage(ORG, 'cycle-1')).rejects.toThrow('cannot advance further');
  });

  describe('checks before a stage', () => {
    const review = (type: string, status: string, cycleId = 'cycle-1') => ({
      id: `${type}-${status}-${cycleId}`,
      cycleId,
      type,
      status,
    });

    it('needs goals before self-assessment', async () => {
      const { service, status } = setup('GOAL_SETTING', {
        goal: [{ id: 'g-1', cycleId: 'cycle-other' }],
      });
      await expect(service.advanceStage(ORG, 'cycle-1')).rejects.toThrow('No goals exist');
      expect(status()).toBe('GOAL_SETTING');
    });

    it('needs every self-assessment sent before manager review', async () => {
      const { service } = setup('SELF_ASSESSMENT', {
        appraisalAssessment: [review('SELF', 'DRAFT'), review('SELF', 'SUBMITTED')],
      });
      await expect(service.advanceStage(ORG, 'cycle-1')).rejects.toThrow(
        '1 self-assessments are still in DRAFT',
      );
    });

    it('needs every manager review finished before calibration', async () => {
      const { service } = setup('PEER_FEEDBACK', {
        appraisalAssessment: [
          review('MANAGER', 'DRAFT'),
          review('MANAGER', 'SUBMITTED'),
          review('MANAGER', 'REVIEWED'),
        ],
      });
      await expect(service.advanceStage(ORG, 'cycle-1')).rejects.toThrow(
        '2 manager reviews not yet',
      );
    });

    it('applies the same checks when a stage is set by hand', async () => {
      const { service } = setup('DRAFT');
      await expect(service.setStage(ORG, 'cycle-1', 'SELF_ASSESSMENT')).rejects.toThrow(
        'No goals exist',
      );
      await expect(service.setStage(ORG, 'cycle-1', 'FINISHED' as any)).rejects.toThrow(
        'Invalid stage',
      );
    });

    it('is not held up by reviews from another cycle', async () => {
      const { service, status } = setup('SELF_ASSESSMENT', {
        appraisalAssessment: [review('SELF', 'DRAFT', 'cycle-other')],
      });
      await service.advanceStage(ORG, 'cycle-1');
      expect(status()).toBe('MANAGER_REVIEW');
    });
  });

  it("reopens only that employee's reviews, and asks for a reason", async () => {
    const review = (employeeId: string, cycleId = 'cycle-1') => ({
      id: `${employeeId}-${cycleId}`,
      cycleId,
      employeeId,
      status: 'FINALISED',
    });
    const { data, service } = setup('CALIBRATION', {
      appraisalAssessment: [review('emp-1'), review('emp-2'), review('emp-1', 'cycle-old')],
    });
    await expect(service.reopenAssessment(ORG, 'cycle-1', 'emp-1', 'oops')).rejects.toThrow(
      'Reopen reason required',
    );
    await expect(service.reopenAssessment(ORG, 'cycle-1', 'emp-1', 'wrong form')).resolves.toEqual({
      reopened: 1,
      reason: 'wrong form',
    });
    expect(data.appraisalAssessment.map((a) => a.status)).toEqual([
      'REOPENED',
      'FINALISED',
      'FINALISED',
    ]);
  });
});
