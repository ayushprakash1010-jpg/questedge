const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../test/mocks/llm-providers';
import { MAX_SOURCE_CHARS } from '../../common/ai/llm-transport.util';
import { ReportsService } from './reports.service';

describe('ReportsService.naturalLanguageDraft', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const question = 'Show appraisal ratings by department';
  const plan = {
    name: 'Ratings by department',
    dataSource: 'APPRAISAL',
    filters: [],
    groupBy: ['department'],
    metrics: [{ field: 'rating', agg: 'avg' }],
    visualization: 'BAR',
  };
  const draft = (prompt = question) =>
    new ReportsService({} as any, ai.config, ai.aiCost).naturalLanguageDraft(
      prompt,
      'org-1',
    );

  it('asks GEMINI_MODEL first and returns the cleaned plan', async () => {
    ai.configure({ GEMINI_MODEL: 'my-model' });
    ai.geminiReplies({ ...plan, visualization: 'PIE', groupBy: ['x', 1] });

    await expect(draft()).resolves.toEqual({ ...plan, groupBy: ['x'] });
    expect(ai.geminiModels()).toEqual(['my-model']);
    expect(ai.groqCalls()).toBe(0);
    expect(ai.costRows()).toEqual([
      expect.objectContaining({ orgId: 'org-1', modelUsed: 'my-model' }),
    ]);
  });

  it('gets the plan from Groq when Gemini is down', async () => {
    ai.groqReplies(plan);

    await expect(draft()).resolves.toEqual(plan);
    expect(ai.groqPrompt()).toMatch(/Valid Data Sources[\s\S]*department$/);
  });

  it('shortens a huge question for both providers', async () => {
    ai.groqReplies(plan);
    await draft('x'.repeat(200_000));

    expect(ai.geminiPrompt()).toHaveLength(MAX_SOURCE_CHARS);
    expect(ai.groqPrompt().length).toBeLessThan(28_000);
  });

  it.each([
    ['no key is set', () => ai.removeKeys()],
    ['both providers are down', () => undefined],
    [
      'the data source is made up',
      () => {
        ai.geminiReplies({ dataSource: 'SECRET-ANSWER' });
        ai.groqReplies({ dataSource: 'SECRET-ANSWER' });
      },
    ],
  ])('falls back to keywords when %s', async (_name, arrange) => {
    arrange();

    await expect(draft()).resolves.toMatchObject({
      name: question,
      dataSource: 'APPRAISAL',
      metrics: [{ field: 'count', agg: 'count' }],
    });
    expect(ai.logged()).toContain('NL→Report fallback');
    expect(ai.logged()).not.toMatch(/SECRET-ANSWER|Show appraisal/);
  });

  it('never asks Groq when AI_PROVIDER_ORDER is gemini', async () => {
    ai.configure({ AI_PROVIDER_ORDER: 'gemini' });
    await draft();
    expect(ai.groqCalls()).toBe(0);
  });
});
