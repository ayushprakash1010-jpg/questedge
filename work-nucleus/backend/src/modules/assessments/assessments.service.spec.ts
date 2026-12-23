const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { Role } from '@prisma/client';
import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { AssessmentsService } from './assessments.service';

describe('AssessmentsService.aiSuggest', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const answer = {
    strengths: ['Reliable'],
    growth_areas: ['Delegation'],
    suggested_rating_range: [3, 4],
    suggested_comment: 'Solid year.',
  };
  const suggest = (review = 'Asha missed two deadlines') =>
    new AssessmentsService(
      {
        appraisalCycle: {
          findFirst: jest.fn().mockResolvedValue({ id: 'c-1' }),
        },
        appraisalAssessment: {
          findUnique: jest.fn().mockResolvedValue({ comments: review }),
        },
        goal: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ managerRating: 4 }, { selfRating: 3 }]),
        },
        peerFeedbackRequest: { findMany: jest.fn().mockResolvedValue([]) },
      } as any,
      ai.config,
      ai.aiCost,
    ).aiSuggest('org-1', 'c-1', 'emp-1', 'user-1', Role.HR);

  it("returns Gemini's suggestion, asking GEMINI_MODEL first", async () => {
    ai.configure({ GEMINI_MODEL: 'my-model' });
    ai.geminiReplies(answer);

    await expect(suggest()).resolves.toEqual(answer);
    expect(ai.geminiModels()).toEqual(['my-model']);
    expect(ai.geminiPrompt()).toContain('Asha missed two deadlines');
    expect(ai.costRows()[0]).toMatchObject({
      orgId: 'org-1',
      agentName: 'appraisal.ai_suggest',
    });
  });

  it.each([
    ['Gemini is down', () => undefined],
    [
      'the answer has no growth areas',
      () => ai.geminiReplies({ strengths: ['SECRET-ANSWER'] }),
    ],
  ])(
    'uses the ratings when %s, without asking Groq or logging the review',
    async (_name, arrange) => {
      arrange();
      ai.groqReplies(answer);

      await expect(suggest()).resolves.toMatchObject({
        suggested_rating_range: [3, 4],
        _fallback: true,
      });
      expect(ai.groqCalls()).toBe(0);
      expect(ai.logged()).toContain('Appraisal AI suggest failed');
      expect(ai.logged()).not.toMatch(/SECRET-ANSWER|Asha|deadlines/);
    },
  );

  it('shortens very long reviews', async () => {
    ai.geminiReplies(answer);
    await suggest('r'.repeat(200_000));
    expect(ai.geminiPrompt().length).toBeLessThan(61_000);
  });
});
