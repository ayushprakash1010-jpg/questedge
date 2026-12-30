import { savingClient } from '../../../test/mocks/prisma-rows';
import { PublicApplyService } from './public-apply.service';

const file: any = { originalname: 'cv.pdf', buffer: Buffer.from('%PDF') };

function setup(candidate: any[] = []) {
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
          organization: { name: 'Acme' },
          pipelineStages: [{ id: 'stage-1' }],
        },
      },
    ],
    candidate,
    candidateApplication: [],
    candidateStageHistory: [],
  };
  const prisma = savingClient(data);
  const files = {
    uploadResume: jest.fn(async (_file: any, id: string) => `resumes/${id}/cv.pdf`),
    deleteFile: jest.fn(async () => undefined),
  };
  const queue = { enqueue: jest.fn(async () => undefined) };
  const service = new PublicApplyService(prisma, files as any, queue as any);
  const apply = () =>
    service.submitApplication(
      'area-manager',
      { name: ' Asha Rao ', email: 'Asha@Example.com', phone: '9876543210' } as any,
      file,
    );
  return { data, prisma, files, queue, apply };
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
