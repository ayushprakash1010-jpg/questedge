import { savingClient } from '../../../test/mocks/prisma-rows';
import { GuestApplicationService } from '../mandates/guest-application.service';
import { PublicApplyService } from './public-apply.service';

const file: any = { originalname: 'cv.pdf', buffer: Buffer.from('%PDF') };

function setup(candidate: any[] = [], candidateProfile: any[] = []) {
  const data: Record<string, any[]> = {
    jobPublishing: [
      {
        id: 'pub-1',
        publicSlug: 'area-manager',
        status: 'PUBLISHED',
        orgId: 'org-1',
        hiringPlanId: 'plan-1',
        hiringPlan: {
          title: 'Area Manager',
          status: 'ACTIVE',
          organization: { name: 'Acme' },
          pipelineStages: [{ id: 'stage-1' }],
          skills: [],
        },
        jobDescription: { id: 'jd-1', content: { summary: 'Run the area' } },
      },
    ],
    candidate,
    candidateProfile,
    candidateApplication: [],
    candidateStageHistory: [],
  };
  const prisma = savingClient(data);
  const files = {
    uploadResume: jest.fn(async (_file: any, id: string) => `resumes/${id}/cv.pdf`),
    deleteFile: jest.fn(async () => undefined),
  };
  const queue = { enqueue: jest.fn(async () => undefined) };
  const email = { sendApplicationConfirmation: jest.fn(async (_message: any) => true) };
  const service = new PublicApplyService(prisma, files as any, queue as any, email as any);
  const apply = () =>
    service.submitApplication(
      'area-manager',
      { name: ' Asha Rao ', email: 'Asha@Example.com', phone: '9876543210' } as any,
      file,
    );
  return { data, prisma, files, queue, email, service, apply };
}

describe('applying to a published hiring plan', () => {
  it('saves the candidate, resume, application and first stage together', async () => {
    const { data, queue, apply } = setup();
    const { applicationId } = await apply();

    const [candidate] = data.candidate;
    expect(candidate).toMatchObject({
      orgId: 'org-1',
      name: 'Asha Rao',
      email: 'asha@example.com',
      phone: '9876543210',
      resumeUrl: `resumes/${candidate.id}/cv.pdf`,
    });
    expect(data.candidateApplication).toEqual([
      expect.objectContaining({ id: applicationId, candidateId: candidate.id, currentStageId: 'stage-1' }),
    ]);
    expect(data.candidateStageHistory).toEqual([expect.objectContaining({ applicationId, stageId: 'stage-1' })]);
    expect(queue.enqueue).toHaveBeenCalledWith(
      'resume-score-one',
      expect.objectContaining({ applicationId, candidateId: candidate.id }),
    );
  });

  it('changes nothing and removes the uploaded resume when saving fails', async () => {
    const existing = { id: 'cand-1', orgId: 'org-1', email: 'asha@example.com', resumeUrl: 'old.pdf' };
    const { data, prisma, files, queue, apply } = setup([existing]);
    prisma.candidateStageHistory.create.mockRejectedValue(new Error('database went away'));

    await expect(apply()).rejects.toThrow('database went away');

    expect(data.candidate).toEqual([existing]);
    expect(existing.resumeUrl).toBe('old.pdf');
    expect(data.candidateApplication).toEqual([]);
    expect(files.deleteFile).toHaveBeenCalledWith('resumes/cand-1/cv.pdf');
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('says so when they have already applied, also if both arrive together', async () => {
    const { data, prisma, apply } = setup();
    await apply();
    await expect(apply()).rejects.toThrow('already applied');

    data.candidateApplication.length = 0;
    prisma.candidateApplication.create.mockRejectedValue(Object.assign(new Error(), { code: 'P2002' }));
    await expect(apply()).rejects.toThrow('already applied');
  });
});

describe('the public job page of a hiring plan', () => {
  const withStatus = (status: string) => {
    const world = setup();
    world.data.jobPublishing[0].hiringPlan.status = status;
    return world;
  };

  it.each(['ACTIVE', 'COMPLETED'])('is shown for a plan that is %s', async (status) => {
    await expect(withStatus(status).service.getJobBySlug('area-manager')).resolves.toMatchObject({
      title: 'Area Manager',
      summary: 'Run the area',
    });
  });

  it.each(['CANCELLED', 'DRAFT'])(
    'is gone, and takes no applications, when the plan is %s',
    async (status) => {
      const { data, files, service, apply } = withStatus(status);
      const gone = 'Job listing not found or no longer active';
      await expect(service.getJobBySlug('area-manager')).rejects.toThrow(gone);
      await expect(apply()).rejects.toThrow(gone);
      expect(files.uploadResume).not.toHaveBeenCalled();
      expect(data.candidateApplication).toHaveLength(0);
    },
  );
});

describe('applying to a hiring plan with the email of an existing account', () => {
  const account = { id: 'profile-1', name: 'Asha Rao', email: 'asha@example.com', isActive: true };
  const onFile = () => ({
    id: 'cand-1',
    orgId: 'org-1',
    email: 'asha@example.com',
    resumeUrl: 'resumes/cand-1/on-file.pdf',
    notes: null,
  });

  it('keeps the resume on file until the owner of the email confirms', async () => {
    const { data, prisma, email, apply } = setup([onFile()], [account]);
    const reply = await apply();

    expect(data.candidate[0].resumeUrl).toBe('resumes/cand-1/on-file.pdf');
    expect(data.candidate[0].notes).toContain('once they confirm their email');
    expect(data.candidateApplication[0]).toMatchObject({
      guestResumeUrl: 'resumes/cand-1/cv.pdf',
      guestConfirmProfileId: 'profile-1',
    });
    // The reply must not tell a stranger that this email has an account
    expect(JSON.stringify(reply)).not.toMatch(/confirm|profile/i);

    const { toEmail, confirmToken } = email.sendApplicationConfirmation.mock.calls[0][0];
    expect(toEmail).toBe('asha@example.com');
    data.candidateApplication[0].hiringPlan = data.jobPublishing[0].hiringPlan;
    const confirmed = await new GuestApplicationService(prisma, email as any).confirm(confirmToken);

    expect(confirmed).toMatchObject({ status: 'CONFIRMED', roleTitle: 'Area Manager', companyName: 'Acme' });
    expect(data.candidate[0].resumeUrl).toBe('resumes/cand-1/cv.pdf');
    expect(data.candidateApplication[0]).toMatchObject({
      candidateProfileId: 'profile-1',
      guestResumeUrl: null,
    });
  });

  it('saves the resume right away when none is on file, or the email has no account', async () => {
    const first = setup([], [account]);
    await first.apply();
    expect(first.data.candidate[0].resumeUrl).toMatch(/cv\.pdf$/);
    expect(first.email.sendApplicationConfirmation.mock.calls[0][0].confirmToken).toEqual(expect.any(String));

    const known = setup([onFile()]);
    await known.apply();
    expect(known.data.candidate[0].resumeUrl).toBe('resumes/cand-1/cv.pdf');
    expect(known.email.sendApplicationConfirmation.mock.calls[0][0].confirmToken).toBeUndefined();
  });

  it('can be done again after withdrawing', async () => {
    const { data, apply } = setup([onFile()]);
    const { applicationId } = await apply();
    data.candidateApplication[0].status = 'WITHDRAWN';

    expect((await apply()).applicationId).toBe(applicationId);
    expect(data.candidateApplication).toHaveLength(1);
    expect(data.candidateApplication[0].status).toBe('ACTIVE');
  });
});
