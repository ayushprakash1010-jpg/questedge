import { savingClient } from '../../../test/mocks/prisma-rows';
import { CandidatePortalService } from './candidate-portal.service';

const at = new Date('2026-12-01T09:00:00Z');

function setup() {
  const mandate = {
    id: 'job-1',
    orgId: 'org-1',
    title: 'Area Manager',
    status: 'ACTIVE',
    acceptsDirectApply: true,
    participationType: 'OPEN',
    applicationDeadline: null,
    ownershipPeriodDays: 90,
    organization: { id: 'org-1', name: 'Acme' },
  };
  const profile = { id: 'profile-1', name: 'Asha Rao', email: 'asha@example.com', resumeUrl: null };
  const application: any = {
    id: 'app-1',
    candidateId: 'cand-1',
    candidateProfileId: 'profile-1',
    hiringPlanId: 'plan-1',
    mandateId: 'job-1',
    status: 'ACTIVE',
    appliedAt: at,
    currentStageId: 'stage-3',
    coverLetter: 'First letter',
    totalScore: 40,
    referralId: null,
    guestConfirmedAt: null,
  };
  const data: Record<string, any[]> = {
    mandate: [mandate],
    candidateProfile: [profile],
    candidate: [
      { id: 'cand-1', orgId: 'org-1', email: 'asha@example.com', applications: [{ candidateProfileId: 'profile-1' }] },
    ],
    candidateApplication: [application],
    candidateStageHistory: [{ id: 'h-1', applicationId: 'app-1', application, stageId: 'stage-3', exitedAt: null }],
    hiringPlan: [{ id: 'plan-1', orgId: 'org-1', notes: '[MANDATE_PIPELINE:job-1]' }],
    pipelineStage: [{ id: 'stage-1', mandateId: 'job-1', stageOrder: 1 }],
    candidateConsent: [],
    referral: [],
  };
  const prisma = savingClient(data);
  const service = new CandidatePortalService(
    prisma,
    { evaluateReferralFit: jest.fn(async () => undefined) } as any,
    { create: jest.fn(async () => null) } as any,
  );
  const apply = (coverLetter = 'Second letter') =>
    service.applyDirectly('profile-1', 'job-1', { coverLetter }, false, true);
  return { data, application, service, mandate, profile, apply };
}

describe('applying again after withdrawing', () => {
  it('works from the portal and starts the same application over', async () => {
    const { data, application, service, apply } = setup();
    await expect(apply()).rejects.toThrow('already applied');

    await service.withdrawDirectApplication('profile-1', 'app-1', true);
    expect(application.status).toBe('WITHDRAWN');
    await expect(apply()).resolves.toMatchObject({ id: 'app-1', status: 'ACTIVE', coverLetter: 'Second letter' });

    expect(data.candidateApplication).toHaveLength(1);
    expect(application).toMatchObject({
      currentStageId: 'stage-1',
      candidateProfileId: 'profile-1',
      totalScore: null,
    });
    await expect(apply()).rejects.toThrow('already applied');
  });

  it("works by accepting a scout's referral, which then owns the application", async () => {
    const { data, application, service, mandate, profile } = setup();
    application.status = 'WITHDRAWN';
    const referral = {
      id: 'ref-1',
      recruiterId: 'scout-1',
      mandateId: 'job-1',
      candidateProfileId: 'profile-1',
      status: 'PENDING_CONSENT',
      mandate,
      recruiter: { id: 'scout-1', name: 'Meera' },
      candidateProfile: profile,
    };
    data.referral.push(referral);
    data.candidateConsent.push({
      id: 'consent-1',
      consentToken: 'token',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 86_400_000),
      candidateProfileId: 'profile-1',
      referralId: 'ref-1',
      referral,
    });
    await service.respondToConsent('token', true, '203.0.113.7');

    expect(application).toMatchObject({
      status: 'ACTIVE',
      referralId: 'ref-1',
      sourceType: 'RECRUITER_REFERRAL',
      currentStageId: null,
    });
    expect(data.candidateStageHistory[0].exitedAt).toEqual(expect.any(Date));
  });

  it('is not triggered by declining a referral', async () => {
    const { data, application, service, mandate, profile } = setup();
    application.status = 'WITHDRAWN';
    const referral = { id: 'ref-1', recruiterId: 'scout-1', mandateId: 'job-1', status: 'PENDING_CONSENT', mandate, recruiter: { id: 'scout-1' }, candidateProfile: profile };
    data.referral.push(referral);
    data.candidateConsent.push({
      id: 'consent-1',
      consentToken: 'token',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 86_400_000),
      candidateProfileId: 'profile-1',
      referralId: 'ref-1',
      referral,
    });
    await service.respondToConsent('token', false, '203.0.113.7');
    expect(application.status).toBe('WITHDRAWN');
  });
});
