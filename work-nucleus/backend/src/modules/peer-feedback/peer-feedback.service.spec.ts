const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { PeerFeedbackService } from './peer-feedback.service';

describe('PeerFeedbackService.aggregatedForManagerReview', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const aggregate = (responses: string[]) =>
    new PeerFeedbackService(
      {
        appraisalCycle: {
          findFirst: jest.fn().mockResolvedValue({ id: 'c-1' }),
        },
        peerFeedbackRequest: {
          findMany: jest.fn().mockResolvedValue(
            responses.map((text) => ({
              formData: { text },
              relationship: 'PEER',
            })),
          ),
        },
      } as any,
      ai.config,
      ai.aiCost,
    ).aggregatedForManagerReview('org-1', 'c-1', 'user-1');
  const responses = ['Asha mentors juniors', 'Asha mentors well', 'Helpful'];

  it('asks no AI below three responses', async () => {
    await expect(aggregate(responses.slice(1))).resolves.toMatchObject({
      thresholdMet: false,
    });
    expect(ai.geminiModels()).toEqual([]);
  });

  it("returns Gemini's themes, with no quotes if it left them out", async () => {
    ai.geminiReplies({ themes: ['Mentoring'] });

    await expect(aggregate(responses)).resolves.toMatchObject({
      responseCount: 3,
      themes: { themes: ['Mentoring'], quotes: [] },
      relationships: { PEER: 3 },
    });
    expect(ai.geminiPrompt()).toContain('Asha mentors juniors');
    expect(ai.costRows()[0]).toMatchObject({
      orgId: 'org-1',
      agentName: 'peer_feedback.summarise_themes',
    });
  });

  it.each([
    ['Gemini is down', () => undefined],
    [
      'the answer has no themes',
      () => ai.geminiReplies({ quotes: ['SECRET-ANSWER'] }),
    ],
  ])(
    'counts repeated words when %s, without asking Groq or logging the feedback',
    async (_name, arrange) => {
      arrange();
      ai.groqReplies({ themes: ['From Groq'] });

      const { themes } = await aggregate(responses);
      expect(themes).toEqual({ themes: ['asha', 'mentors'], quotes: [] });
      expect(ai.groqCalls()).toBe(0);
      expect(ai.logged()).toContain('Peer feedback theme AI failed');
      expect(ai.logged()).not.toMatch(/SECRET-ANSWER|asha|mentors/i);
    },
  );

  it('shortens very long responses', async () => {
    ai.geminiReplies({ themes: [] });
    await aggregate(['a'.repeat(200_000), 'b', 'c']);
    expect(ai.geminiPrompt().length).toBeLessThan(61_000);
  });
});
