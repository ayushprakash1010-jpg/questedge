const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { FeedbackService } from './feedback.service';

describe('FeedbackService AI scorecard', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const update = jest.fn();
  const review = (interviewer: string, notes: string, rating = 4) => ({
    interviewer: { name: interviewer },
    stage: { name: 'Technical Round', stageType: 'TECHNICAL' },
    overallRating: rating,
    recommendation: 'HIRE',
    strengths: 'Clear thinker',
    concerns: null,
    qualitativeNotes: notes,
    skillRatings: [
      {
        skill: { name: 'Node.js', category: 'TECHNICAL' },
        rating: 5,
        notes: 'Deep',
      },
    ],
  });
  const reviews = [
    review('Ishaan Interviewer', 'Strong APIs'),
    review('Kiran Interviewer', 'Good tests', 3),
  ];

  const createService = (feedbacks = reviews) =>
    new FeedbackService(
      {
        candidateApplication: {
          findFirst: jest.fn().mockResolvedValue({
            candidate: { name: 'Asha Rao' },
            hiringPlan: {
              orgId: 'org-1',
              title: 'Platform',
              department: 'Engineering',
              designation: 'Backend Engineer',
            },
          }),
          update,
        },
        interviewFeedback: { findMany: jest.fn().mockResolvedValue(feedbacks) },
        orgSettings: { findUnique: jest.fn().mockResolvedValue(null) },
      } as any,
      ai.config,
      ai.aiCost,
    );
  const groqContext = () =>
    JSON.parse(ai.groqPrompt().split(/Context: (?=\{)/)[1]);

  beforeEach(() => update.mockReset());

  it('saves the scorecard Gemini wrote', async () => {
    ai.geminiReplies({
      overallAssessment: 'Strong hire.',
      recommendation: 'HIRE',
      confidence: 'high',
      keyStrengths: ['APIs', 7],
      areasOfConcern: [],
    });
    const summary = await createService().triggerAiSummary('app-1', 'org-1');

    expect(summary).toEqual({
      overallAssessment: 'Strong hire.',
      recommendation: 'hire',
      confidence: 'HIGH',
      keyStrengths: ['APIs'],
      areasOfConcern: [],
      riskFactors: [],
      skillAnalysis: [],
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'app-1' },
      data: { aiSummary: JSON.stringify(summary) },
    });
    expect(ai.geminiPrompt()).toContain('Ishaan Interviewer');
    expect(ai.groqCalls()).toBe(0);
  });

  it.each(['triggerAiSummary', 'triggerAiScoring'] as const)(
    '%s sends Groq the ratings and notes but not who wrote them',
    async (method) => {
      ai.groqReplies({ overallAssessment: 'Fine.', score: 71.4 });
      const result = await createService()[method]('app-1', 'org-1');

      expect(result).toMatchObject(
        method === 'triggerAiScoring'
          ? { score: 71 }
          : { overallAssessment: 'Fine.' },
      );
      expect(ai.groqPrompt()).not.toContain('Interviewer');
      expect(groqContext().feedbacks).toEqual([
        expect.objectContaining({
          overallRating: 4,
          qualitativeNotes: 'Strong APIs',
        }),
        expect.objectContaining({
          overallRating: 3,
          qualitativeNotes: 'Good tests',
        }),
      ]);
    },
  );

  it('shortens only the long notes, and keeps every rating and the weights', async () => {
    ai.groqReplies({ score: 80 });
    await createService([
      review('A', 'x'.repeat(100_000)),
      review('B', 'Good tests'),
      review('C', 'y'.repeat(100_000), 2),
    ]).triggerAiScoring('app-1', 'org-1');

    const { feedbacks, scoringWeights } = groqContext();
    expect(feedbacks.map((fb: any) => fb.overallRating)).toEqual([4, 4, 2]);
    const [long, short, alsoLong] = feedbacks.map(
      (fb: any) => fb.qualitativeNotes,
    );
    expect(short).toBe('Good tests');
    expect(long.length).toBeGreaterThan(2_000);
    expect(alsoLong).toHaveLength(long.length);
    expect(scoringWeights.technical).toBe(40);
    expect(ai.geminiPrompt().length).toBeLessThan(62_000);
  });

  it.each([undefined, null, '', 'high'])(
    'uses the ratings, not 0, when the AI score is %p',
    async (score) => {
      ai.geminiReplies({ score, reasoning: 'x' });
      ai.groqReplies({ score, reasoning: 'x' });
      await expect(
        createService().triggerAiScoring('app-1', 'org-1'),
      ).resolves.toMatchObject({ score: 70, confidence: 'MEDIUM' });
    },
  );

  it('keeps a score inside 0 to 100', async () => {
    ai.geminiReplies({ score: 104.6 });
    await expect(
      createService().triggerAiScoring('app-1', 'org-1'),
    ).resolves.toMatchObject({ score: 100 });
  });

  it('works from the ratings when no AI answers, and logs nothing personal', async () => {
    const service = createService();
    await expect(
      service.triggerAiSummary('app-1', 'org-1'),
    ).resolves.toMatchObject({
      overallAssessment: expect.stringContaining('Asha Rao averaged 3.5/5'),
      recommendation: 'hire',
      keyStrengths: ['Clear thinker', 'Clear thinker'],
    });
    await expect(
      service.triggerAiScoring('app-1', 'org-1'),
    ).resolves.toMatchObject({ score: 70 });

    expect(ai.logged()).toContain('AI unavailable for feedback.score');
    expect(ai.logged()).not.toMatch(/Asha|Interviewer|Clear thinker|Strong/);
  });
});
