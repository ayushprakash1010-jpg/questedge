const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { Role } from '@prisma/client';
import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { AssessmentsService } from './assessments.service';

describe('AssessmentsService.start', () => {
  function setup(appraisalAssessment: any[] = []) {
    const user = (id: string) => ({ id, orgId: 'org-1', isActive: true });
    const data: Record<string, any[]> = {
      appraisalCycle: [{ id: 'c-1', orgId: 'org-1' }],
      user: ['emp-1', 'manager-1', 'manager-2', 'hr-1'].map(user),
      appraisalAssessment,
    };
    const service = new AssessmentsService(savingClient(data), {} as any);
    const start = (userId: string, role: Role, type: any, managerId = 'manager-1') =>
      service.start('org-1', userId, role, { cycleId: 'c-1', employeeId: 'emp-1', managerId, type });
    return { data, start };
  }
  const review = { id: 'a-1', cycleId: 'c-1', employeeId: 'emp-1', managerId: 'manager-1' };

  it.each(['MANAGER', 'SKIP_LEVEL'])('lets only HR or an admin choose the %s reviewer', async (type) => {
    const { data, start } = setup();
    await expect(start('manager-1', Role.HIRING_MANAGER, type)).rejects.toThrow(
      'ADMIN or HR must assign you',
    );
    expect(data.appraisalAssessment).toHaveLength(0);

    await start('hr-1', Role.HR, type);
    expect(data.appraisalAssessment).toMatchObject([{ managerId: 'manager-1', type }]);
  });

  it('opens the review for the assigned manager, and for no other manager', async () => {
    const { data, start } = setup([{ ...review, type: 'MANAGER' }]);
    await expect(start('manager-1', Role.HIRING_MANAGER, 'MANAGER')).resolves.toMatchObject(review);
    await expect(
      start('manager-2', Role.HIRING_MANAGER, 'MANAGER', 'manager-2'),
    ).rejects.toThrow('ADMIN or HR must assign you');
    expect(data.appraisalAssessment).toHaveLength(1);
  });

  it('still lets people start their own self-assessment', async () => {
    const { data, start } = setup();
    await start('emp-1', Role.VIEWER, 'SELF');
    expect(data.appraisalAssessment).toMatchObject([{ type: 'SELF', status: 'DRAFT' }]);
  });
});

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
