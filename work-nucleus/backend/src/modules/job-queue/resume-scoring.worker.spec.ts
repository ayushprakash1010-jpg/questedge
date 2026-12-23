const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: {
      generateContent: mockGenerateContent,
    },
  })),
}));

import * as zlib from 'zlib';
import { sharedGeminiLimiter } from '../../common/ai/gemini-rate-limiter';
import { resetLlmTransportForTests } from '../../common/ai/llm-transport.util';
import { ResumeScoringWorker } from './resume-scoring.worker';

describe('ResumeScoringWorker org scoping & no-mock guarantee', () => {
  beforeEach(() => {
    resetLlmTransportForTests();
    sharedGeminiLimiter.resetForTests();
  });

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

  it('extracts text and scores DOCX resumes without sending binary DOCX to Gemini inlineData', async () => {
    mockGenerateContent.mockClear();
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        matchScore: 81,
        summary: 'Strong backend TypeScript and AWS track record extracted from DOCX.',
        candidateProfile: {
          currentRole: 'Senior Backend Engineer',
          currentCompany: 'FinFlow',
          experienceYears: 5,
          education: 'B.Tech CSE',
        },
      }),
    });

    const xml = Buffer.from(
      '<w:document><w:body><w:p><w:r><w:t>Rohan Verma TypeScript AWS PostgreSQL</w:t></w:r></w:p></w:body></w:document>',
      'utf8',
    );
    const compressed = zlib.deflateRawSync(xml);
    const nameBuf = Buffer.from('word/document.xml', 'utf8');
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(xml.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(xml.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(0, 42);
    const cdOffset = lfh.length + nameBuf.length + compressed.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cd.length + nameBuf.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    const docxBuffer = Buffer.concat([lfh, nameBuf, compressed, cd, nameBuf, eocd]);

    const prisma: any = {
      candidateApplication: {
        findUnique: jest.fn().mockResolvedValue({
          aiMatchScore: null,
          candidateId: 'cand-docx',
          candidate: { id: 'cand-docx' },
          mandate: { id: 'm-1', title: 'Backend Engineer', mandatorySkills: ['TypeScript'] },
        }),
        update: jest.fn().mockResolvedValue({ id: 'app-docx' }),
      },
      hiringPlan: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'plan-1',
          orgId: 'org-1',
          skills: [],
          jobDescriptions: [],
        }),
      },
      candidate: { update: jest.fn().mockResolvedValue({ id: 'cand-docx' }) },
    };
    const fileUpload: any = {
      getFileBuffer: jest.fn().mockResolvedValue(docxBuffer),
    };
    const config: any = {
      get: jest.fn((key: string, def?: string) =>
        key === 'GEMINI_API_KEY' ? 'test-gemini-key' : def,
      ),
    };

    const worker = new ResumeScoringWorker({} as any, prisma, fileUpload, config);
    await (worker as any).handleScoreOne({
      applicationId: 'app-docx',
      candidateId: 'cand-docx',
      hiringPlanId: 'plan-1',
      candidateName: 'Rohan Verma',
      resumeKey: 'resumes/cand-docx/Rohan_CV.docx',
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    const reqArgs = mockGenerateContent.mock.calls[0][0];
    expect(reqArgs.contents[0].parts).toHaveLength(1);
    expect(reqArgs.contents[0].parts[0].text).toContain('Rohan Verma TypeScript AWS PostgreSQL');
    expect(prisma.candidateApplication.update).toHaveBeenCalledWith({
      where: { id: 'app-docx' },
      data: {
        aiMatchScore: 81,
        aiMatchSummary: 'Strong backend TypeScript and AWS track record extracted from DOCX.',
      },
    });
  });

  it('fails over cleanly to fallback Gemini models on transient 503 outage using calibrated rubric', async () => {
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockRejectedValueOnce(new Error('503 Service Unavailable'))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          matchScore: 79,
          summary: 'Solid TypeScript backend fit.',
          candidateProfile: {
            currentRole: 'Backend Engineer',
            currentCompany: 'Acme',
            experienceYears: 4,
            education: 'B.Tech',
          },
        }),
      });

    const prisma: any = {
      candidateApplication: {
        findUnique: jest.fn().mockResolvedValue({
          aiMatchScore: null,
          candidateId: 'cand-pdf-failover',
          candidate: { id: 'cand-pdf-failover' },
          mandate: {
            id: 'm-1',
            title: 'Backend Engineer',
            mandatorySkills: ['TypeScript'],
            preferredSkills: ['Redis'],
          },
        }),
        update: jest.fn().mockResolvedValue({ id: 'app-pdf-failover' }),
      },
      hiringPlan: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'plan-1',
          orgId: 'org-1',
          skills: [],
          jobDescriptions: [],
        }),
      },
      candidate: { update: jest.fn().mockResolvedValue({ id: 'cand-pdf-failover' }) },
    };
    const fileUpload: any = {
      getFileBuffer: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4\n...mock...')),
    };
    const config: any = {
      get: jest.fn((key: string, def?: string) =>
        key === 'GEMINI_API_KEY' ? 'test-gemini-key' : def,
      ),
    };

    const worker = new ResumeScoringWorker({} as any, prisma, fileUpload, config);
    await (worker as any).handleScoreOne({
      applicationId: 'app-pdf-failover',
      candidateId: 'cand-pdf-failover',
      hiringPlanId: 'plan-1',
      candidateName: 'Maya Singh',
      resumeKey: 'resumes/cand-pdf-failover/Maya_CV.pdf',
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(mockGenerateContent.mock.calls.map(([args]) => args.model)).toEqual([
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
    ]);
    expect(mockGenerateContent.mock.calls[1][0].contents[0].parts[1].text).toContain(
      'Skills Match (35%)',
    );
    expect(prisma.candidateApplication.update).toHaveBeenCalledWith({
      where: { id: 'app-pdf-failover' },
      data: {
        aiMatchScore: 79,
        aiMatchSummary: 'Solid TypeScript backend fit.',
      },
    });
  });

  it.each([
    ['is missing', { summary: 'Looks fine.' }],
    ['is null', { matchScore: null, summary: 'Looks fine.' }],
    ['is not a number', { matchScore: 'high', summary: 'Looks fine.' }],
  ])(
    'leaves the application unscored, and off Groq, when matchScore %s',
    async (_name, answer) => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      mockGenerateContent.mockReset().mockResolvedValue({
        text: JSON.stringify(answer),
      });
      const prisma: any = {
        candidateApplication: {
          findUnique: jest.fn().mockResolvedValue({
            aiMatchScore: null,
            candidateId: 'cand-1',
            candidate: { id: 'cand-1' },
            mandate: { id: 'm-1', title: 'Backend Engineer' },
          }),
          update: jest.fn(),
        },
        hiringPlan: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'plan-1',
            orgId: 'org-1',
            skills: [],
            jobDescriptions: [],
          }),
        },
        candidate: { update: jest.fn() },
      };
      const keys: Record<string, string> = {
        GEMINI_API_KEY: 'test-gemini-key',
        GROQ_API_KEY: 'test-groq-key',
        GEMINI_MODEL: 'my-model',
      };
      const worker = new ResumeScoringWorker(
        {} as any,
        prisma,
        {
          getFileBuffer: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
        } as any,
        { get: (key: string, def?: string) => keys[key] ?? def } as any,
      );
      await (worker as any).handleScoreOne({
        applicationId: 'app-1',
        candidateId: 'cand-1',
        hiringPlanId: 'plan-1',
        candidateName: 'Test Candidate',
        resumeKey: 'resumes/cand-1/cv.pdf',
      });

      expect(
        mockGenerateContent.mock.calls.map(([args]) => args.model),
      ).toEqual(['my-model', 'gemini-3.8-flash']);
      expect(prisma.candidateApplication.update).not.toHaveBeenCalled();
      expect(prisma.candidate.update).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();
    },
  );
});

describe('ResumeScoringWorker nightly run', () => {
  const start = async (cap?: string) => {
    const handlers = new Map<string, (jobs: any[]) => Promise<void>>();
    const queue = {
      ensureQueue: jest.fn(),
      scheduleCron: jest.fn(),
      registerWorker: jest.fn(async (name, handler) => {
        handlers.set(name, handler);
      }),
      enqueue: jest.fn(),
    };
    const findMany = jest.fn().mockResolvedValue([]);
    const worker = new ResumeScoringWorker(
      queue as any,
      { candidateApplication: { findMany } } as any,
      {} as any,
      {
        get: (key: string) =>
          key === 'RESUME_SCORING_NIGHTLY_CAP' ? cap : undefined,
      } as any,
    );
    await worker.onModuleInit();
    await handlers.get('resume-scoring-nightly')!([{ data: {} }]);
    return { queue, query: findMany.mock.calls[0][0] };
  };

  it('starts at 06:30 UTC, just before the Gemini quota resets', async () => {
    const { queue } = await start();
    expect(queue.scheduleCron.mock.calls).toEqual([
      ['resume-scoring-nightly', '30 6 * * *'],
    ]);
  });

  it.each([
    [undefined, 100],
    ['', 100],
    ['250', 250],
    ['0', 100],
    ['-5', 100],
    ['2.5', 100],
    ['lots', 100],
  ])(
    'with RESUME_SCORING_NIGHTLY_CAP=%p picks up at most %p resumes',
    async (cap, expected) => {
      const { query } = await start(cap);
      expect(query.take).toBe(expected);
    },
  );
});
