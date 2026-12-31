import { savingClient } from '../../../test/mocks/prisma-rows';
import { CandidatePortalService } from './candidate-portal.service';

const PLACEHOLDER = 'auth0|1@placeholder.com';
const TYPED = 'asha@example.com';
const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

/**
 * Anyone can sign up with someone else's address. Until Auth0 confirms it, the account must not
 * receive that person's referrals, links or company records, but can still be used to apply.
 */
function setup(profileChanges: object = {}) {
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
  const profile: any = {
    id: 'profile-1',
    auth0Sub: 'auth0|1',
    name: 'Asha Rao',
    email: PLACEHOLDER,
    unverifiedEmail: TYPED,
    phone: null,
    resumeUrl: null,
    ...profileChanges,
  };
  const referral = {
    id: 'ref-1',
    candidateProfileId: 'profile-1',
    status: 'ACTIVATED',
    mandate,
    recruiter: { name: 'Meera' },
  };
  const data: Record<string, any[]> = {
    mandate: [mandate],
    candidateProfile: [profile],
    referral: [referral],
    candidateConsent: [
      {
        id: 'consent-1',
        candidateProfileId: 'profile-1',
        status: 'PENDING',
        consentToken: 'private-consent-link',
        expiresAt: nextWeek,
        referral,
      },
    ],
    candidateApplication: [
      { id: 'app-own', candidateProfileId: 'profile-1', referralId: null, guestConfirmedAt: null, status: 'ACTIVE', mandateId: 'job-9', mandate },
      { id: 'app-guest', candidateProfileId: 'profile-1', referralId: null, guestConfirmedAt: new Date(), status: 'ACTIVE', mandateId: 'job-8', mandate },
    ],
    offer: [
      {
        id: 'offer-1',
        status: 'SENT',
        candidateToken: 'private-offer-link',
        application: { id: 'app-own', candidateProfileId: 'profile-1', referralId: null },
      },
    ],
    bgvProfile: [],
    candidate: [],
    claimScope: [],
    candidateStageHistory: [],
    hiringPlan: [{ id: 'plan-1', orgId: 'org-1', notes: '[MANDATE_PIPELINE:job-1]' }],
    pipelineStage: [{ id: 'stage-1', mandateId: 'job-1', stageOrder: 1 }],
  };
  const prisma = savingClient(data);
  const email = { sendApplicationConfirmation: jest.fn(async () => true) };
  const service = new CandidatePortalService(
    prisma,
    {} as any,
    { create: jest.fn() } as any,
    email as any,
  );
  const apply = (emailVerified: boolean) =>
    service.applyDirectly('profile-1', 'job-1', {} as any, false, emailVerified);
  return { data, prisma, profile, email, service, apply };
}

describe('an account whose email is not confirmed', () => {
  it('sees what it applied for, without referrals, offers or private links', async () => {
    const { service } = setup();
    const result = await service.getMyApplications('profile-1', false);

    expect(result).toMatchObject({ referrals: [], bgvRequests: [], emailVerificationRequired: true });
    expect(result.applications).toEqual([expect.objectContaining({ id: 'app-own', offer: null })]);
    await expect(service.getPendingConsents('profile-1')).resolves.toEqual([]);
    expect(JSON.stringify(result)).not.toContain('private-');
  });

  it('sees everything after the email is confirmed', async () => {
    const { service } = setup({ email: TYPED, unverifiedEmail: null });
    const result = await service.getMyApplications('profile-1', true);

    expect(result.emailVerificationRequired).toBe(false);
    expect(result.applications.map(({ id }) => id)).toEqual(['app-own', 'app-guest']);
    expect(result.referrals).toHaveLength(1);
    expect(JSON.stringify(result)).toContain('private-offer-link');
    const [consent] = await service.getPendingConsents('profile-1', true);
    expect(consent.consentToken).toBe('private-consent-link');
  });

  it('can apply, and the company can reach them at the address they typed', async () => {
    const { data, email, apply } = setup();
    await apply(false);

    expect(data.candidate).toEqual([expect.objectContaining({ orgId: 'org-1', email: TYPED })]);
    expect(data.candidateApplication.at(-1)).toMatchObject({
      candidateProfileId: 'profile-1',
      candidateId: data.candidate[0].id,
      currentStageId: 'stage-1',
    });
    expect(data.claimScope).toEqual([
      expect.objectContaining({ candidateProfileId: 'profile-1', mandateId: 'job-1', status: 'ACTIVE' }),
    ]);
    expect(email.sendApplicationConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({ toEmail: TYPED }),
    );
  });

  it("does not take over the company's record of whoever owns the address", async () => {
    const record = { id: 'cand-owner', orgId: 'org-1', name: 'Asha', email: 'Asha@example.com', phone: '1' };
    const { data, apply } = setup();
    data.candidate.push({ ...record });
    await apply(false);

    expect(data.candidate[0]).toEqual(record);
    expect(data.candidate[1]).toMatchObject({ email: PLACEHOLDER, notes: expect.stringContaining(TYPED) });
    expect(data.candidateApplication.at(-1)!.candidateId).toBe(data.candidate[1].id);
  });

  it('uses the record once the address is confirmed', async () => {
    const { data, apply } = setup({ email: TYPED, unverifiedEmail: null });
    data.candidate.push({ id: 'cand-owner', orgId: 'org-1', name: 'Asha', email: TYPED });
    await apply(true);

    expect(data.candidate).toHaveLength(1);
    expect(data.candidateApplication.at(-1)!.candidateId).toBe('cand-owner');
  });

  it('keeps the typed address apart when the profile is saved', async () => {
    const { profile, service } = setup({ unverifiedEmail: null });
    await service.upsertProfile('auth0|1', TYPED, { name: 'Asha Rao' } as any, false);
    expect(profile).toMatchObject({ email: PLACEHOLDER, unverifiedEmail: TYPED });

    await service.upsertProfile('auth0|1', TYPED, { name: 'Asha Rao' } as any, true);
    expect(profile).toMatchObject({ email: TYPED, unverifiedEmail: null });
  });

  it('gets a placeholder as its account email when it is new', async () => {
    const { data, service } = setup();
    data.candidateProfile.length = 0;
    await service.upsertProfile('auth0|2', 'new@example.com', { name: 'New' } as any, false);
    expect(data.candidateProfile).toEqual([
      expect.objectContaining({ email: 'auth0|2@placeholder.com', unverifiedEmail: 'new@example.com' }),
    ]);
  });
});

it('saves nothing if part of a direct application fails', async () => {
  const { data, prisma, email, apply } = setup({ email: TYPED, unverifiedEmail: null });
  const applications = data.candidateApplication.length;
  prisma.claimScope.upsert.mockRejectedValue(new Error('database went away'));

  await expect(apply(true)).rejects.toThrow('database went away');

  expect(data.candidate).toEqual([]);
  expect(data.candidateApplication).toHaveLength(applications);
  expect(data.candidateStageHistory).toEqual([]);
  expect(email.sendApplicationConfirmation).not.toHaveBeenCalled();
});
