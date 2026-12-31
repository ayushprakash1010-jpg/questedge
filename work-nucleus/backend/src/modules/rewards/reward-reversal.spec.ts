import { ConflictException } from '@nestjs/common';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { ApplicationsService } from '../applications/applications.service';
import { DecisionsService } from '../decisions/decisions.service';
import { MandatesService } from '../mandates/mandates.service';
import { reverseRewardForDeselection } from './reward-reversal';
import { RewardsService } from './rewards.service';

const at = new Date('2026-12-01T09:00:00Z');
const STAGES = [
  { id: 'stage-1', name: 'Sourced', stageOrder: 1, stageType: 'SCREENING' },
  { id: 'stage-4', name: 'Interview', stageOrder: 4, stageType: 'HR' },
  { id: 'stage-5', name: 'Offer / Hired', stageOrder: 5, stageType: 'OFFER' },
].map((stage) => ({ ...stage, mandateId: 'job-1', hiringPlanId: 'plan-1' }));

/** A referred candidate the company has already selected. */
function selected(rewardChanges: object = {}, flags: object[] = []) {
  const mandate = {
    id: 'job-1',
    orgId: 'org-1',
    title: 'Area Manager',
    status: 'ACTIVE',
    numberOfOpenings: 5,
    referralRewardAmount: 50000,
    referralRewardType: 'FIXED',
    currency: 'INR',
    organization: { id: 'org-1', name: 'Acme' },
  };
  const hiringPlan = { id: 'plan-1', orgId: 'org-1', title: 'Area Manager', filledRoles: 1 };
  const referral: any = {
    id: 'ref-1',
    mandateId: 'job-1',
    recruiterId: 'scout-1',
    candidateProfileId: 'profile-1',
    status: 'SELECTED',
    mandate,
    recruiter: { id: 'scout-1', name: 'Meera', email: 'meera@example.com', auth0Sub: null },
    candidateProfile: { id: 'profile-1', name: 'Asha Rao', email: 'asha@example.com', applications: [] },
  };
  const application: any = {
    id: 'app-1',
    status: 'SELECTED',
    referralId: 'ref-1',
    mandateId: 'job-1',
    hiringPlanId: 'plan-1',
    candidateId: 'cand-1',
    currentStageId: 'stage-5',
    completedAt: at,
    candidate: { id: 'cand-1', name: 'Asha Rao', email: 'asha@example.com' },
    candidateProfile: null,
    mandate,
    hiringPlan,
    currentStage: STAGES[2],
    stageHistory: [],
    decision: null,
    offer: null,
  };
  const reward: any = {
    id: 'reward-1',
    referralId: 'ref-1',
    status: 'PENDING_APPROVAL',
    rewardAmount: 50000,
    eligibleAt: at,
    hiredAt: at,
    joinedAt: null,
    ...rewardChanges,
  };
  const data = {
    mandate: [mandate],
    hiringPlan: [hiringPlan],
    referral: [referral],
    candidateApplication: [application],
    rewardTracking: [reward],
    hireBypassFlag: flags,
    pipelineStage: STAGES,
  };
  const prisma = savingClient(data);
  const notifications = { create: jest.fn(async () => ({})) } as any;
  const mandates = new MandatesService(
    prisma,
    { sendReferralStatusUpdate: jest.fn(async () => true) } as any,
    notifications,
    {} as any,
    {} as any,
  );
  jest
    .spyOn(mandates, 'ensureMandatePipelineSetup')
    .mockResolvedValue({ mandate, backingPlanId: 'plan-1', stages: STAGES } as any);
  const rewards = new RewardsService(prisma);
  const applications = new ApplicationsService(
    prisma,
    rewards,
    { get: () => undefined } as any,
    undefined,
    notifications,
  );
  const decisions = new DecisionsService(
    prisma,
    { get: () => undefined } as any,
    undefined,
    undefined,
    rewards,
    notifications,
  );
  jest.spyOn(decisions, 'getDecision').mockResolvedValue({} as any);
  return { prisma, referral, application, reward, hiringPlan, mandates, applications, decisions };
}

type Setup = ReturnType<typeof selected>;

/** Every place where a company can move a selected candidate back out. */
const ways: [string, (setup: Setup) => Promise<unknown>, string, string][] = [
  [
    'changing the referral status',
    ({ mandates }) => mandates.updateReferralStatus('org-1', 'job-1', 'ref-1', 'INTERVIEW'),
    'INTERVIEW',
    'ACTIVE',
  ],
  [
    'rejecting the referral',
    ({ mandates }) => mandates.updateReferralStatus('org-1', 'job-1', 'ref-1', 'REJECTED'),
    'REJECTED',
    'REJECTED',
  ],
  [
    'reopening the application',
    ({ applications }) => applications.updateStatus('app-1', { status: 'ACTIVE' } as any, 'org-1'),
    'INTERVIEW',
    'ACTIVE',
  ],
  [
    'rejecting the application',
    ({ applications }) => applications.updateStatus('app-1', { status: 'REJECTED' } as any, 'org-1'),
    'REJECTED',
    'REJECTED',
  ],
  [
    'moving the application to an earlier stage',
    ({ applications, application }) => {
      // Selected by its stage: the referral is selected while the application is still active
      application.status = 'ACTIVE';
      return applications.moveCandidate('app-1', { targetStageId: 'stage-1' } as any, 'org-1');
    },
    'ACTIVATED',
    'ACTIVE',
  ],
  [
    'recording a rejection decision',
    ({ decisions }) => decisions.makeDecision('app-1', 'user-1', { decision: 'REJECTED' } as any, 'org-1'),
    'REJECTED',
    'REJECTED',
  ],
];

describe.each(ways)('%s of a selected candidate', (_label, moveOut, referralStatus, applicationStatus) => {
  it('takes back a reward that nobody has approved yet', async () => {
    const setup = selected();
    await moveOut(setup);

    expect(setup.reward).toMatchObject({ status: 'POTENTIAL', eligibleAt: null, hiredAt: null });
    expect(setup.referral.status).toBe(referralStatus);
    expect(setup.application.status).toBe(applicationStatus);
  });

  it('frees the position on the plan, if the application was counted as a hire', async () => {
    const setup = selected();
    await moveOut(setup);
    // Moving stages is only possible while the application itself was never marked as selected
    const wasCounted = !moveOut.toString().includes('moveCandidate');
    expect(setup.hiringPlan.filledRoles).toBe(wasCounted ? 0 : 1);
  });

  it.each(['ELIGIBLE', 'APPROVED', 'PAID', 'DISPUTED'])(
    'is refused, with nothing changed, once the reward is %s',
    async (status) => {
      const setup = selected({ status });
      await expect(moveOut(setup)).rejects.toThrow(/contact QuestEdge support/);

      expect(setup.reward).toMatchObject({ status, eligibleAt: at, hiredAt: at });
      expect(setup.referral.status).toBe('SELECTED');
      expect(setup.application.currentStageId).toBe('stage-5');
      expect(setup.hiringPlan.filledRoles).toBe(1);
    },
  );
});

describe('taking a reward back', () => {
  it('can be repeated, and the reward can be earned again later', async () => {
    const { mandates, reward, referral, hiringPlan } = selected();
    await mandates.updateReferralStatus('org-1', 'job-1', 'ref-1', 'SHORTLISTED');
    await mandates.updateReferralStatus('org-1', 'job-1', 'ref-1', 'SHORTLISTED');
    expect(reward.status).toBe('POTENTIAL');
    expect(hiringPlan.filledRoles).toBe(0);

    await mandates.updateReferralStatus('org-1', 'job-1', 'ref-1', 'SELECTED');
    expect(reward).toMatchObject({ status: 'PENDING_APPROVAL', rewardAmount: 50000 });
    expect(referral.status).toBe('SELECTED');
    expect(hiringPlan.filledRoles).toBe(1);
  });

  it('puts the position back on the count when the reward cannot be saved', async () => {
    const { prisma, applications, application, hiringPlan } = selected();
    prisma.rewardTracking.updateMany.mockRejectedValue(new Error('database went away'));
    await expect(
      applications.updateStatus('app-1', { status: 'REJECTED' } as any, 'org-1'),
    ).rejects.toThrow('database went away');
    expect(application.status).toBe('SELECTED');
    expect(hiringPlan.filledRoles).toBe(1);
  });

  it.each(['POTENTIAL', 'CANCELLED'])('leaves a %s reward as it is', async (status) => {
    const { prisma, reward } = selected({ status });
    await expect(reverseRewardForDeselection(prisma, 'ref-1')).resolves.toBe(false);
    expect(reward.status).toBe(status);
    await expect(reverseRewardForDeselection(prisma, 'unknown')).resolves.toBe(false);
  });

  it('is refused once the joining date is confirmed or support has confirmed the hire', async () => {
    for (const { prisma, reward } of [
      selected({ joinedAt: at }),
      selected({}, [{ id: 'flag-1', referralId: 'ref-1', resolution: 'CONFIRMED_HIRE' }]),
    ]) {
      await expect(reverseRewardForDeselection(prisma, 'ref-1')).rejects.toThrow(ConflictException);
      expect(reward.status).toBe('PENDING_APPROVAL');
    }
  });

  it('is refused if support approves the reward at the same moment', async () => {
    const { prisma, reward } = selected();
    prisma.hireBypassFlag.findFirst.mockImplementation(async () => {
      reward.status = 'APPROVED';
      return null;
    });
    await expect(reverseRewardForDeselection(prisma, 'ref-1')).rejects.toThrow(ConflictException);
    expect(reward.status).toBe('APPROVED');
  });
});

describe('selecting a candidate', () => {
  const active = () => {
    const setup = selected({ status: 'POTENTIAL', eligibleAt: null, hiredAt: null });
    Object.assign(setup.application, { status: 'ACTIVE', currentStageId: 'stage-4', completedAt: null });
    setup.referral.status = 'INTERVIEW';
    setup.hiringPlan.filledRoles = 0;
    return setup;
  };

  it('saves nothing if the reward cannot be saved', async () => {
    const setup = active();
    setup.prisma.rewardTracking.updateMany.mockRejectedValue(new Error('database went away'));

    await expect(
      setup.applications.updateStatus('app-1', { status: 'SELECTED' } as any, 'org-1'),
    ).rejects.toThrow('database went away');
    await expect(
      setup.mandates.updateReferralStatus('org-1', 'job-1', 'ref-1', 'SELECTED'),
    ).rejects.toThrow('database went away');

    expect(setup.application).toMatchObject({ status: 'ACTIVE', completedAt: null });
    expect(setup.referral.status).toBe('INTERVIEW');
    expect(setup.hiringPlan.filledRoles).toBe(0);
  });

  it('counts once when two people press the button together', async () => {
    const setup = active();
    const select = () =>
      setup.applications.updateStatus('app-1', { status: 'SELECTED' } as any, 'org-1');
    const clicks = await Promise.allSettled([select(), select()]);

    expect(clicks.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(setup.hiringPlan.filledRoles).toBe(1);
    expect(setup.reward.status).toBe('PENDING_APPROVAL');
  });
});
