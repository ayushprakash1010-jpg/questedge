import { BadRequestException } from '@nestjs/common';
import { CandidatesService } from './candidates.service';

describe('CandidatesService', () => {
  it('exposes referralId, mandateId, and isApplicationRecord on both plan and referral candidate applications', async () => {
    const mockPrisma: any = {
      candidate: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'cand-1',
            name: 'Alice',
            email: 'alice@example.com',
            createdAt: new Date(),
            applications: [
              {
                id: 'app-1',
                hiringPlanId: 'hp-backing-1',
                mandateId: 'mandate-1',
                referralId: 'ref-1',
                candidateProfileId: 'cp-1',
                status: 'ACTIVE',
                aiMatchScore: 88,
                aiMatchSummary: 'Strong',
                appliedAt: new Date(),
                hiringPlan: { id: 'hp-backing-1', title: 'Backend Eng' },
                mandate: { id: 'mandate-1', title: 'Backend Eng' },
                offer: null,
                candidateProfile: { id: 'cp-1', resumeUrl: null },
              },
            ],
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ref-2',
            mandateId: 'mandate-2',
            status: 'ACTIVATED',
            recruiterNote: 'Great dev',
            aiMatchScore: 91,
            aiMatchSummary: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            mandate: { id: 'mandate-2', title: 'Frontend Eng' },
            candidateProfile: {
              id: 'cp-2',
              name: 'Bob',
              email: 'bob@example.com',
              phone: null,
              currentDesignation: null,
              currentCompany: null,
              city: null,
              country: null,
              resumeUrl: null,
              skills: [],
              experienceYears: null,
            },
          },
        ]),
      },
    };

    const service = new CandidatesService(mockPrisma);
    const result = await service.findAll('org-1', { page: 1, limit: 20 } as any);

    expect(result.data).toHaveLength(2);
    expect(result.data[0].applications[0]).toEqual(
      expect.objectContaining({
        id: 'app-1',
        referralId: 'ref-1',
        mandateId: 'mandate-1',
        isReferral: true,
        isApplicationRecord: true,
      }),
    );
    expect(result.data[1].applications[0]).toEqual(
      expect.objectContaining({
        id: 'ref-2',
        referralId: 'ref-2',
        mandateId: 'mandate-2',
        isReferral: true,
        isApplicationRecord: false,
      }),
    );
  });

  it('rejects private SSRF resumeUrl values and cross-org storage keys on create and update', async () => {
    const mockPrisma: any = {
      candidate: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue({
          id: 'cand-1',
          orgId: 'org-1',
          resumeUrl: 'resumes/org-1/existing.pdf',
          applications: [],
        }),
        create: jest.fn().mockResolvedValue({ id: 'cand-new' }),
        update: jest.fn().mockResolvedValue({ id: 'cand-1' }),
      },
    };
    const service = new CandidatesService(mockPrisma);

    await expect(
      service.create('org-1', {
        name: 'Bad Actor',
        email: 'bad@example.com',
        resumeUrl: 'http://127.0.0.1:8000/internal.pdf',
      } as any),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create('org-1', {
        name: 'Bad Actor',
        email: 'bad@example.com',
        resumeUrl: 'resumes/other-org/stolen.pdf',
      } as any),
    ).rejects.toThrow(BadRequestException);

    await service.create('org-1', {
      name: 'Good Candidate',
      email: 'good@example.com',
      resumeUrl: 'resumes/org-1/valid-cv.pdf',
    } as any);
    expect(mockPrisma.candidate.create).toHaveBeenCalledTimes(1);

    await expect(
      service.update('org-1', 'cand-1', {
        resumeUrl: 'http://169.254.169.254/latest/meta-data',
      } as any),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.candidate.update).not.toHaveBeenCalled();
  });
});

describe('sorting candidates by AI score', () => {
  const application = (mandateId: string, aiMatchScore: number | null) => ({
    id: `${mandateId}-${aiMatchScore}`,
    mandateId,
    hiringPlanId: `plan-of-${mandateId}`,
    aiMatchScore,
  });
  const candidate = (name: string, ...applications: any[]) => ({
    id: name,
    name,
    email: `${name}@example.com`,
    orgId: 'org-1',
    applications,
  });
  const list = async (query: Record<string, any>) => {
    const service = new CandidatesService({
      candidate: {
        findMany: jest.fn().mockResolvedValue([
          // The most applications, but the lowest score
          candidate('busy', application('job-1', 10), application('job-2', 20), application('job-3', null)),
          candidate('unscored', application('job-1', null)),
          candidate('best', application('job-1', 90)),
          candidate('other-role', application('job-1', 40), application('job-2', 95)),
        ]),
        count: jest.fn().mockResolvedValue(4),
      },
      referral: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ref-1',
            mandateId: 'job-1',
            status: 'INTERVIEW',
            aiMatchScore: 70,
            consent: { status: 'ACCEPTED' },
            mandate: { id: 'job-1', title: 'Backend' },
            candidateProfile: { id: 'cp-1', name: 'referred', email: 'referred@example.com' },
          },
        ]),
      },
    } as any);
    const { data } = await service.findAll('org-1', query as any);
    return data.map(({ name }: any) => name);
  };

  it('uses the best score, with referred candidates in between and unscored ones last', async () => {
    const byScore = { sortBy: 'aiMatchScore' };
    expect(await list(byScore)).toEqual(['other-role', 'best', 'referred', 'busy', 'unscored']);
    expect(await list({ ...byScore, sortOrder: 'asc' })).toEqual([
      'busy',
      'referred',
      'best',
      'other-role',
      'unscored',
    ]);
  });

  it('uses the score for the role the list is about', async () => {
    expect(await list({ sortBy: 'aiMatchScore', mandateId: 'job-1' })).toEqual([
      'best',
      'referred',
      'other-role',
      'busy',
      'unscored',
    ]);
  });

  it('sorts before it cuts the list into pages', async () => {
    const byScore = { sortBy: 'aiMatchScore', limit: 2 };
    expect(await list({ ...byScore, page: 1 })).toEqual(['other-role', 'best']);
    expect(await list({ ...byScore, page: 2 })).toEqual(['referred', 'busy']);
    expect(await list({ topN: 1 })).toEqual(['other-role']);
  });
});
