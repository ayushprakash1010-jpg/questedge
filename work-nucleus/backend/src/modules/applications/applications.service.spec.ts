const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { ApplicationsService } from './applications.service';

describe('ApplicationsService.getDetail background backfill', () => {
  it('backfills missing candidate background fields and education from CandidateProfile', async () => {
    const prisma: any = {
      candidateApplication: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'app-1',
          candidate: {
            id: 'cand-1',
            name: 'Deepak Shaw',
            email: 'deepak@example.com',
            resumeUrl: null,
            currentRole: null,
            currentCompany: null,
            experienceYears: null,
            education: null,
            expectedCtc: null,
            noticePeriodDays: null,
          },
          candidateProfile: {
            id: 'cp-1',
            resumeUrl: 'resumes/cp-1/deepak.pdf',
            currentDesignation: 'Assistant HR Manager',
            currentCompany: 'Work India',
            experienceYears: '4.0',
            education: ['MBA — Sister Nivedita University', 'B.A. — Calcutta University'],
            currentCtc: '800000',
            expectedCtc: '1200000',
            noticePeriodDays: 30,
          },
          mandate: { id: 'm-1', title: 'Core HR' },
          hiringPlan: { id: 'hp-1', title: 'Core HR', department: 'HR', designation: 'Core HR' },
          currentStage: { id: 'st-1', name: 'Sourced', stageType: 'SCREENING' },
          stageHistory: [],
          offer: null,
          decision: null,
        }),
      },
    };

    const service = new ApplicationsService(prisma, {} as any, {} as any);
    const detail = await service.getDetail('app-1', 'org-1');

    expect((detail.candidate as any).resumeUrl).toBe('resumes/cp-1/deepak.pdf');
    expect((detail.candidate as any).currentRole).toBe('Assistant HR Manager');
    expect((detail.candidate as any).currentCompany).toBe('Work India');
    expect((detail.candidate as any).experienceYears).toBe('4.0');
    expect((detail.candidate as any).education).toBe(
      'MBA — Sister Nivedita University · B.A. — Calcutta University',
    );
    expect((detail.candidate as any).expectedCtc).toBe('1200000');
    expect((detail.candidate as any).currentCtc).toBe('800000');
    expect((detail.candidate as any).noticePeriodDays).toBe(30);
  });
});

describe('ApplicationsService.getDetail job title', () => {
  // The decision form starts with this title and saves it as the offered designation
  const hiringPlan = {
    id: 'hp-1',
    title: 'CLT-0004 Area Manager',
    designation: 'CLT-0004 Area Manager',
    department: 'Sales',
  };
  const planShown = async (mandate: object | null) => {
    const row = { id: 'app-1', candidate: {}, candidateProfile: null, mandate, hiringPlan };
    const prisma: any = { candidateApplication: { findFirst: jest.fn().mockResolvedValue(row) } };
    return (await new ApplicationsService(prisma, {} as any, {} as any).getDetail('app-1', 'org-1'))
      .hiringPlan;
  };

  it('is the current one if the job was renamed, or the plan title without a mandate', async () => {
    expect(await planShown({ id: 'm-1', title: 'Area Manager' })).toEqual({
      ...hiringPlan,
      title: 'Area Manager',
      designation: 'Area Manager',
    });
    expect(await planShown(null)).toEqual(hiringPlan);
  });
});

describe('ApplicationsService.generateInterviewQuestions', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const questions = [
    { id: 1, category: 'APIs', question: 'How do you version an API?' },
  ];
  const generate = (aiMatchSummary = 'Strong in Node.js') =>
    new ApplicationsService(
      {
        candidateApplication: {
          findFirst: jest.fn().mockResolvedValue({
            aiMatchSummary,
            candidate: { name: 'Asha Rao', currentCompany: 'Work India' },
            mandate: {
              title: 'Backend Engineer',
              mandatorySkills: ['Node.js'],
            },
            hiringPlan: { orgId: 'org-1', department: 'Engineering' },
            currentStage: { name: 'Round 1', stageType: 'TECHNICAL' },
          }),
        },
      } as any,
      {} as any,
      ai.config,
      ai.aiCost,
    ).generateInterviewQuestions('app-1', 'org-1');

  it("returns Gemini's questions", async () => {
    ai.geminiReplies(questions);

    await expect(generate()).resolves.toEqual({
      source: 'gemini-ai',
      candidateName: 'Asha Rao',
      roleTitle: 'Backend Engineer',
      stageName: 'Round 1',
      questions,
    });
    expect(ai.groqCalls()).toBe(0);
    expect(ai.costRows()[0]).toMatchObject({ orgId: 'org-1' });
  });

  it('asks Groq when the questions from Gemini are unusable', async () => {
    ai.geminiReplies([null]);
    ai.groqReplies({ items: questions });

    await expect(generate()).resolves.toMatchObject({
      source: 'gemini-ai',
      questions,
    });
  });

  it('shortens a long match summary but keeps the instructions after it', async () => {
    ai.groqReplies({ items: questions });
    await generate('s'.repeat(100_000));

    expect(ai.geminiPrompt().length).toBeLessThan(62_000);
    expect(ai.groqPrompt().length).toBeLessThan(20_000);
    for (const prompt of [ai.geminiPrompt(), ai.groqPrompt()]) {
      expect(prompt).toMatch(/sss\n\nGenerate exactly 5 highly relevant/);
    }
  });

  it('falls back to the standard questions and logs nothing personal', async () => {
    const result = await generate();

    expect(result.source).toBe('curated-evaluator');
    expect(result.questions).toHaveLength(5);
    expect(ai.logged()).toContain('applications.interview_questions');
    expect(ai.logged()).not.toMatch(/Asha|Work India|Strong in/);
  });
});
