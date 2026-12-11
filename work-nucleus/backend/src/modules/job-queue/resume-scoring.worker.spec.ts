const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: {
      generateContent: mockGenerateContent,
    },
  })),
}));

import { ResumeScoringWorker } from './resume-scoring.worker';

describe('ResumeScoringWorker org scoping & no-mock guarantee', () => {
  it('filters nightly run by job orgId when supplied', async () => {
    const workers = new Map<string, (jobs: any[]) => Promise<void>>();
    const queue: any = {
      ensureQueue: jest.fn().mockResolvedValue(undefined),
      scheduleCron: jest.fn().mockResolvedValue(undefined),
      registerWorker: jest.fn().mockImplementation((name, fn) => {
        workers.set(name, fn);
        return Promise.resolve();
      }),
      enqueue: jest.fn().mockResolvedValue(undefined),
    };
    const prisma: any = {
      candidateApplication: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const config: any = { get: jest.fn((_: string, d?: string) => d) };

    const worker = new ResumeScoringWorker(queue, prisma, {} as any, config);
    await worker.onModuleInit();

    const nightlyHandler = workers.get('resume-scoring-nightly');
    expect(nightlyHandler).toBeDefined();

    await nightlyHandler!([{ data: { orgId: 'org-123' } }]);

    expect(prisma.candidateApplication.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          aiMatchScore: null,
          candidate: { resumeUrl: { not: null }, orgId: 'org-123' },
        },
      }),
    );
  });

  it('skips writing score 80 when GEMINI_API_KEY is missing', async () => {
    const prisma: any = {
      candidateApplication: {
        findUnique: jest.fn().mockResolvedValue({ aiMatchScore: null }),
        update: jest.fn(),
      },
      hiringPlan: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'plan-1',
          orgId: 'org-1',
          skills: [],
          jobDescriptions: [{ content: { summary: 'Backend role' } }],
        }),
      },
    };
    const fileUpload: any = {
      getFileBuffer: jest.fn().mockResolvedValue(Buffer.from('resume')),
    };
    const config: any = {
      get: jest.fn((key: string, def?: string) =>
        key === 'GEMINI_API_KEY' ? '' : def,
      ),
    };

    const worker = new ResumeScoringWorker(
      {} as any,
      prisma,
      fileUpload,
      config,
    );

    await (worker as any).handleScoreOne({
      applicationId: 'app-1',
      candidateId: 'cand-1',
      hiringPlanId: 'plan-1',
      candidateName: 'Test Candidate',
      resumeKey: 'resumes/test.pdf',
    });

    expect(prisma.candidateApplication.update).not.toHaveBeenCalled();
  });

  it('scores mandate applications without a HiringPlan JD and backfills empty candidate profile fields', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        matchScore: 86,
        summary: 'Strong match with 4+ years of HR generalist and payroll experience.',
        candidateProfile: {
          currentRole: 'Assistant HR Manager',
          currentCompany: 'Work India',
          experienceYears: 4.5,
          education: 'MBA — Sister Nivedita University',
        },
      }),
    });

    const prisma: any = {
      candidateApplication: {
        findUnique: jest.fn().mockResolvedValue({
          aiMatchScore: null,
          candidateId: 'cand-1',
          candidate: {
            id: 'cand-1',
            currentRole: null,
            currentCompany: null,
            experienceYears: null,
            education: null,
          },
          mandate: {
            id: 'mandate-1',
            title: 'Core HR Generalist',
            department: 'Human Resources',
            description: 'Manage onboarding, payroll inputs, and employee relations.',
            requiredExperience: '3-5 yrs',
            educationRequirement: 'MBA in HR',
            mandatorySkills: ['Onboarding', 'Payroll'],
            preferredSkills: ['HR Reporting'],
          },
        }),
        update: jest.fn().mockResolvedValue({ id: 'app-m1' }),
      },
      hiringPlan: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'plan-mandate-1',
          orgId: 'org-1',
          skills: [],
          jobDescriptions: [],
        }),
      },
      candidate: {
        update: jest.fn().mockResolvedValue({ id: 'cand-1' }),
      },
    };
    const fileUpload: any = {
      getFileBuffer: jest.fn().mockResolvedValue(Buffer.from('pdf-bytes')),
    };
    const config: any = {
      get: jest.fn((key: string, def?: string) =>
        key === 'GEMINI_API_KEY' ? 'test-gemini-key' : def,
      ),
    };

    const worker = new ResumeScoringWorker(
      {} as any,
      prisma,
      fileUpload,
      config,
    );

    await (worker as any).handleScoreOne({
      applicationId: 'app-m1',
      candidateId: 'cand-1',
      hiringPlanId: 'plan-mandate-1',
      candidateName: 'Deepak Shaw',
      resumeKey: 'resumes/cand-1/Deepak.PDF',
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(prisma.candidateApplication.update).toHaveBeenCalledWith({
      where: { id: 'app-m1' },
      data: {
        aiMatchScore: 86,
        aiMatchSummary: 'Strong match with 4+ years of HR generalist and payroll experience.',
      },
    });
    expect(prisma.candidate.update).toHaveBeenCalledWith({
      where: { id: 'cand-1' },
      data: {
        currentRole: 'Assistant HR Manager',
        currentCompany: 'Work India',
        experienceYears: 4.5,
        education: 'MBA — Sister Nivedita University',
      },
      select: { id: true },
    });
  });
});
