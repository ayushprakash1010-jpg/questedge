import { savingClient } from '../../../test/mocks/prisma-rows';
import { hashGuestConfirmToken } from '../../common/guest-application';
import { GuestApplicationService } from './guest-application.service';
import { MandatesService } from './mandates.service';

const DAY = 24 * 60 * 60 * 1000;
const file: any = {
  originalname: 'cv.pdf',
  mimetype: 'application/pdf',
  size: 1024,
  buffer: Buffer.from('%PDF'),
};

function setup() {
  const mandate = {
    id: 'job-1',
    orgId: 'org-1',
    publicSlug: 'area-manager',
    title: 'Area Manager',
    status: 'ACTIVE',
    acceptsDirectApply: true,
    participationType: 'OPEN',
    applicationDeadline: null,
    ownershipPeriodDays: 90,
    organization: { id: 'org-1', name: 'Acme', users: [] },
  };
  const profile: any = { id: 'profile-1', name: 'Asha Rao', email: 'asha@example.com', isActive: true };
  const data: Record<string, any[]> = {
    mandate: [mandate],
    candidateProfile: [profile],
    candidate: [],
    candidateApplication: [],
    claimScope: [],
    candidateStageHistory: [],
  };
  const prisma = savingClient(data);
  const email = { sendApplicationConfirmation: jest.fn().mockResolvedValue(true) };
  const files = {
    uploadResume: jest.fn(async (_file: any, id: string) => `resumes/${id}/new-cv.pdf`),
    deleteFile: jest.fn(async () => undefined),
  };
  const mandates = new MandatesService(
    prisma,
    email as any,
    { create: jest.fn() } as any,
    {} as any,
    { onMandateStatusChange: jest.fn(async () => undefined) } as any,
    files as any,
  );
  jest.spyOn(mandates, 'ensureMandatePipelineSetup').mockResolvedValue({
    mandate,
    backingPlanId: 'plan-1',
    stages: [{ id: 'stage-1', name: 'Sourced' }],
  } as any);
  const apply = async (address = 'Asha@Example.com') => {
    const reply = await mandates.applyToPublicMandate(
      'area-manager',
      { name: 'Asha Rao', email: address } as any,
      file,
    );
    const application = data.candidateApplication.at(-1)!;
    application.mandate = mandate;
    const { confirmToken } = email.sendApplicationConfirmation.mock.calls.at(-1)[0];
    return { reply, application, token: confirmToken as string };
  };
  return { data, mandate, prisma, profile, email, files, apply, guest: new GuestApplicationService(prisma, email as any) };
}

describe('applying around the deadline', () => {
  // The form saves a deadline as the end of that day in India
  const deadline = '2027-01-10T23:59:59.999+05:30';
  const applyAt = async (now: string) => {
    const world = setup();
    Object.assign(world.mandate, { applicationDeadline: new Date(deadline) });
    jest.useFakeTimers({ now: new Date(now), doNotFake: ['nextTick', 'setImmediate'] });
    try {
      await world.apply();
    } finally {
      jest.useRealTimers();
    }
    return world;
  };

  it('works until the last day is over where the candidate is', async () => {
    const { data, mandate } = await applyAt('2027-01-10T22:00:00-08:00');
    expect(data.candidateApplication).toHaveLength(1);
    expect(mandate.status).toBe('ACTIVE');
  });

  it('is refused once the day is over everywhere', async () => {
    await expect(applyAt('2027-01-11T12:00:01Z')).rejects.toThrow('no longer accepting');
  });
});

describe('a guest application with the email of an existing account', () => {
  it('stays off the account until its owner opens the emailed link', async () => {
    const { data, email, apply, guest } = setup();
    const { reply, application, token } = await apply();

    expect(application).toMatchObject({ candidateProfileId: null, sourceType: 'DIRECT_APPLICATION' });
    expect(data.claimScope).toEqual([]);
    // Only the inbox gets the link: not the reply, and not the database
    expect(email.sendApplicationConfirmation.mock.calls[0][0].toEmail).toBe('asha@example.com');
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([reply, data])).not.toContain(token);
    expect(application.guestConfirmTokenHash).toBe(hashGuestConfirmToken(token));

    await expect(guest.preview(token)).resolves.toMatchObject({
      status: 'PENDING',
      roleTitle: 'Area Manager',
      companyName: 'Acme',
    });
    expect(application.candidateProfileId).toBeNull();

    await expect(guest.confirm(token)).resolves.toMatchObject({ status: 'CONFIRMED' });
    expect(application).toMatchObject({
      candidateProfileId: 'profile-1',
      guestConfirmedAt: expect.any(Date),
    });
    expect(data.claimScope).toEqual([
      expect.objectContaining({
        candidateProfileId: 'profile-1',
        mandateId: 'job-1',
        orgId: 'org-1',
        sourceType: 'DIRECT_APPLICATION',
        status: 'ACTIVE',
      }),
    ]);
  });

  it('gets the same reply as one with an unknown email', async () => {
    const known = setup();
    const unknown = setup();
    unknown.data.candidateProfile.length = 0;
    const [first, second] = [await known.apply(), await unknown.apply()];

    expect(second.token).toBeUndefined();
    expect(second.application.guestConfirmTokenHash).toBeUndefined();
    expect(first.reply).toEqual({ ...second.reply, applicationId: expect.any(String) });
  });

  it('is confirmed once, however often the link is opened', async () => {
    const { data, apply, guest } = setup();
    const { application, token } = await apply();
    const clicks = await Promise.all([guest.confirm(token), guest.confirm(token)]);
    const confirmedAt = application.guestConfirmedAt;
    clicks.push(await guest.confirm(token), await guest.preview(token));

    expect(clicks.map(({ status }) => status)).toEqual(Array(4).fill('CONFIRMED'));
    expect(application.guestConfirmedAt).toBe(confirmedAt);
    expect(data.claimScope).toHaveLength(1);
  });

  it('refuses unknown links', async () => {
    const { apply, guest } = setup();
    const { token } = await apply();
    for (const link of ['', 'abc', 'f'.repeat(64), hashGuestConfirmToken(token), `${token}0`]) {
      await expect(guest.preview(link)).rejects.toThrow('not valid');
      await expect(guest.confirm(link)).rejects.toThrow('not valid');
      await expect(guest.resend(link)).rejects.toThrow('not valid');
    }
  });

  it('refuses an expired link, and emails a new one only to the account', async () => {
    const { profile, email, apply, guest } = setup();
    const { application, token } = await apply();
    await guest.resend(token);
    expect(email.sendApplicationConfirmation).toHaveBeenCalledTimes(1);

    application.guestConfirmExpiresAt = new Date(Date.now() - 1);
    await expect(guest.preview(token)).rejects.toMatchObject({ status: 410 });
    await expect(guest.confirm(token)).rejects.toMatchObject({ status: 410 });
    expect(application.candidateProfileId).toBeNull();

    // Company staff can edit their own record of the candidate, but not the account
    profile.email = 'asha.account@example.com';
    email.sendApplicationConfirmation.mockResolvedValueOnce(false);
    await expect(guest.resend(token)).rejects.toMatchObject({ status: 503 });
    const reply = await guest.resend(token);

    const { toEmail, confirmToken } = email.sendApplicationConfirmation.mock.calls.at(-1)![0];
    expect(toEmail).toBe('asha.account@example.com');
    expect(JSON.stringify(reply)).not.toContain(confirmToken);
    expect(application.guestConfirmExpiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * DAY);
    await expect(guest.confirm(token)).rejects.toThrow('not valid');
    await expect(guest.confirm(confirmToken)).resolves.toMatchObject({ status: 'CONFIRMED' });
  });

  it("does not take over a scout's referral, unless the candidate declined it", async () => {
    const { data, apply, guest } = setup();
    const { application, token } = await apply();
    const claim: any = {
      id: 'claim-1',
      candidateProfileId: 'profile-1',
      mandateId: 'job-1',
      status: 'ACTIVE',
      sourceType: 'RECRUITER_REFERRAL',
      ownedByRecruiterId: 'scout-1',
      referralId: 'ref-1',
      ownershipExpiresAt: new Date(Date.now() + DAY),
      referral: { id: 'ref-1', status: 'ACTIVATED', consent: null },
    };
    data.claimScope.push(claim);

    await expect(guest.confirm(token)).rejects.toThrow('talent scout has already referred you');
    expect(application).toMatchObject({ candidateProfileId: null });
    expect(application.guestConfirmedAt).toBeUndefined();
    expect(claim.ownedByRecruiterId).toBe('scout-1');

    claim.referral.status = 'CANDIDATE_DECLINED';
    await guest.confirm(token);
    expect(application.candidateProfileId).toBe('profile-1');
    expect(claim).toMatchObject({ ownedByRecruiterId: null, referralId: null, sourceType: 'DIRECT_APPLICATION' });
  });

  it('has nothing to confirm once it is withdrawn, and works without a deleted account', async () => {
    const withdrawn = setup();
    const first = await withdrawn.apply();
    first.application.status = 'WITHDRAWN';
    await expect(withdrawn.guest.confirm(first.token)).resolves.toMatchObject({ status: 'NOT_NEEDED' });
    expect(first.application.candidateProfileId).toBeNull();

    const deleted = setup();
    const second = await deleted.apply();
    deleted.profile.isActive = false;
    await expect(deleted.guest.confirm(second.token)).resolves.toMatchObject({ status: 'CONFIRMED' });
    expect(second.application.candidateProfileId).toBeNull();
    expect(deleted.data.claimScope).toEqual([]);
  });

  it("replaces the company's resume of the person only after they confirm", async () => {
    const { data, apply, guest } = setup();
    data.candidate.push({
      id: 'cand-1',
      orgId: 'org-1',
      email: 'asha@example.com',
      resumeUrl: 'resumes/cand-1/old-cv.pdf',
      notes: null,
    });
    const { application, token } = await apply();
    expect(data.candidate[0].resumeUrl).toBe('resumes/cand-1/old-cv.pdf');

    await guest.confirm(token);
    expect(data.candidate[0].resumeUrl).toBe('resumes/cand-1/new-cv.pdf');
    expect(application.guestResumeUrl).toBeNull();
  });

  it('can apply again after withdrawing, which keeps one application', async () => {
    const { data, apply } = setup();
    const { application, reply } = await apply();
    await expect(apply()).rejects.toThrow('already applied');
    application.status = 'WITHDRAWN';

    const again = await apply();
    expect(again.reply).toEqual(reply);
    expect(data.candidateApplication).toHaveLength(1);
    expect(application.status).toBe('ACTIVE');
  });

  it('leaves nothing behind when saving fails', async () => {
    const { data, prisma, email, files, apply } = setup();
    prisma.candidateStageHistory.create.mockRejectedValue(new Error('database went away'));

    await expect(apply()).rejects.toThrow('database went away');

    expect(data.candidate).toEqual([]);
    expect(data.candidateApplication).toEqual([]);
    expect(files.deleteFile).toHaveBeenCalledWith(await files.uploadResume.mock.results[0].value);
    expect(email.sendApplicationConfirmation).not.toHaveBeenCalled();
  });
});
