const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { JobDescriptionsService } from './job-descriptions.service';

describe('JobDescriptionsService.generate', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const answer = {
    content: {
      title: 'Senior Backend Engineer',
      summary: 'Own the platform.',
      responsibilities: ['Build APIs'],
    },
    fitmentMapping: { designation: 'Guessed', reportingTo: 'Someone' },
    evaluationParameters: { technicalSkills: [{ name: 'Node.js' }] },
  };

  /** Returns the job description that was saved. */
  const generate = async (additionalContext?: string) => {
    const create = jest.fn();
    const plan = {
      title: 'Platform team',
      designation: 'Backend Engineer',
      department: 'Engineering',
      totalRoles: 2,
      budgetMin: 1234567,
      budgetMax: 7654321,
      currency: 'INR',
      reportingManagerName: 'Meera Manager',
      hodName: 'Hari Head',
      teamSize: 8,
      teamLevels: 'L3-L5',
      organization: { name: 'Neon Tech', industry: 'SaaS' },
      skills: [
        {
          skill: { name: 'Node.js', category: 'TECHNICAL' },
          priority: 'MUST_HAVE',
          minProficiency: 4,
        },
      ],
    };
    const service = new JobDescriptionsService(
      {
        hiringPlan: { findFirst: jest.fn().mockResolvedValue(plan) },
        jobDescription: {
          findFirst: jest.fn().mockResolvedValue({ version: 2 }),
          create,
        },
      } as any,
      ai.config,
      ai.aiCost,
    );
    await service.generate('org-1', 'plan-1', 'user-1', { additionalContext });
    return create.mock.calls[0][0].data;
  };

  it("saves Gemini's draft, filling gaps from the template", async () => {
    ai.geminiReplies(answer);

    const saved = await generate('Remote friendly');
    expect(saved).toMatchObject({
      version: 3,
      content: { ...answer.content, workMode: 'Hybrid' },
      fitmentMapping: answer.fitmentMapping,
      evaluationParameters: answer.evaluationParameters,
      aiPromptUsed: 'Remote friendly',
    });
    expect(ai.geminiPrompt()).toMatch(/Meera Manager[\s\S]*Remote friendly/);
    expect(ai.groqCalls()).toBe(0);
  });

  it("asks Groq without the managers' names or the budget, and takes those from the plan", async () => {
    ai.groqReplies(answer);

    const saved = await generate('Remote friendly');
    expect(ai.groqPrompt()).toMatch(/Backend Engineer[\s\S]*Remote friendly/);
    expect(ai.groqPrompt()).not.toMatch(/Meera|Hari|1234567|7654321|INR/);
    expect(saved.content.title).toBe('Senior Backend Engineer');
    expect(saved.fitmentMapping).toMatchObject({
      designation: 'Backend Engineer',
      reportingTo: 'Meera Manager',
      hod: 'Hari Head',
      ctcRange: { min: 1234567, max: 7654321, currency: 'INR' },
    });
  });

  it('shortens long notes but keeps the instructions after them', async () => {
    ai.groqReplies(answer);
    await generate('n'.repeat(100_000));

    expect(ai.geminiPrompt().length).toBeLessThan(62_000);
    expect(ai.groqPrompt().length).toBeLessThan(20_000);
    for (const prompt of [ai.geminiPrompt(), ai.groqPrompt()]) {
      expect(prompt).toMatch(/nnn"\}\. Output JSON with keys: "content"/);
    }
  });

  it.each([
    ['no key is set', () => ai.removeKeys()],
    ['both providers are down', () => undefined],
    [
      'the answers have no job description',
      () => {
        ai.geminiReplies({ SECRET: 'ANSWER' });
        ai.groqReplies({ content: { title: 'SECRET' } });
      },
    ],
  ])('saves the template when %s', async (_name, arrange) => {
    arrange();

    const saved = await generate('PRIVATE NOTES');
    expect(saved.content.summary).toContain('We are seeking a Backend');
    expect(saved.content.responsibilities[1]).toContain('Meera Manager');
    expect(saved.fitmentMapping.hod).toBe('Hari Head');
    expect(ai.logged()).toContain('AI generation failed');
    expect(ai.logged()).not.toMatch(/SECRET|PRIVATE|Meera|Hari/);
  });
});
