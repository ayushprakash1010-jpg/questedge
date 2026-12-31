import { savingClient } from '../../test/mocks/prisma-rows';
import { countFilledRole } from './filled-roles';
import { saveApplication } from './save-application';

describe('saveApplication', () => {
  const at = new Date('2026-12-01T09:00:00Z');
  const withdrawn = {
    id: 'app-1',
    candidateId: 'cand-1',
    hiringPlanId: 'plan-1',
    status: 'WITHDRAWN',
    appliedAt: at,
    currentStageId: 'stage-3',
    coverLetter: 'First letter',
    rejectionReason: 'Withdrawn by candidate',
    totalScore: 40,
    referralId: 'ref-old',
    guestResumeUrl: 'resumes/cand-1/old.pdf',
  };
  const setup = (applications: any[]) => {
    const data: Record<string, any[]> = {
      candidateApplication: applications,
      candidateStageHistory: [
        { id: 'h-1', applicationId: 'app-1', stageId: 'stage-1', exitedAt: at },
        { id: 'h-2', applicationId: 'app-1', stageId: 'stage-3', exitedAt: null },
      ],
    };
    const prisma = savingClient(data);
    const apply = (over = {}) =>
      saveApplication(prisma, {
        candidateId: 'cand-1',
        hiringPlanId: 'plan-1',
        currentStageId: 'stage-1',
        coverLetter: 'Second letter',
        ...over,
      } as any);
    return { data, apply };
  };

  it('starts a withdrawn application again, without the old reasons and scores', async () => {
    const { data, apply } = setup([{ ...withdrawn }]);
    expect(await apply()).toEqual({ id: 'app-1' });

    expect(data.candidateApplication).toEqual([
      expect.objectContaining({
        id: 'app-1',
        status: 'ACTIVE',
        currentStageId: 'stage-1',
        coverLetter: 'Second letter',
        rejectionReason: null,
        totalScore: null,
        referralId: null,
        guestResumeUrl: null,
      }),
    ]);
    expect(data.candidateApplication[0].appliedAt.getTime()).toBeGreaterThan(at.getTime());
    // The earlier attempt stays in the history, and only the new stage is open
    expect(data.candidateStageHistory).toHaveLength(3);
    expect(data.candidateStageHistory.filter(({ exitedAt }) => !exitedAt)).toEqual([
      expect.objectContaining({ applicationId: 'app-1', stageId: 'stage-1' }),
    ]);
  });

  it('adds a new application for someone else, or for another role', async () => {
    const { data, apply } = setup([{ ...withdrawn }]);
    await apply({ hiringPlanId: 'plan-2' });
    await apply({ candidateId: 'cand-2' });
    expect(data.candidateApplication.map(({ status }) => status)).toEqual([
      'WITHDRAWN',
      undefined, // the database fills in ACTIVE
      undefined,
    ]);
  });

  it.each(['ACTIVE', 'REJECTED', 'SELECTED', 'ON_HOLD'])(
    'never reopens an application that is %s',
    async (status) => {
      const { data, apply } = setup([{ ...withdrawn, status }]);
      await apply(); // the database refuses this one, because there is one row per person and role
      expect(data.candidateApplication[0]).toEqual({ ...withdrawn, status });
    },
  );
});

describe('countFilledRole', () => {
  const setup = (filledRoles: number) => {
    const data = { hiringPlan: [{ id: 'plan-1', filledRoles }, { id: 'plan-2', filledRoles: 5 }] };
    return { data, prisma: savingClient(data) };
  };

  it.each([
    ['counts a hire', 'ACTIVE', 'SELECTED', 1, 2],
    ['takes back a hire that is undone', 'SELECTED', 'REJECTED', 2, 1],
    ['never goes below zero', 'SELECTED', 'ACTIVE', 0, 0],
    ['ignores a hire that was already counted', 'SELECTED', 'SELECTED', 1, 1],
    ['ignores changes that are not hires', 'ACTIVE', 'REJECTED', 1, 1],
  ])('%s', async (_name, from, to, before, after) => {
    const { data, prisma } = setup(before);
    await countFilledRole(prisma, 'plan-1', { from, to });
    expect(data.hiringPlan.map(({ filledRoles }) => filledRoles)).toEqual([after, 5]);
  });
});
