const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../../test/mocks/llm-providers';
import { Test, TestingModule } from '@nestjs/testing';
import { BgvAiService } from './bgv-ai.service';
import { ConfigService } from '@nestjs/config';

describe('BgvAiService', () => {
  let service: BgvAiService;
  let config: any;

  beforeEach(async () => {
    config = {
      get: jest.fn((key: string, defaultValue?: any) => {
        if (key === 'GEMINI_API_KEY') return null; // Default to null for fallback tests
        if (key === 'NODE_ENV') return 'test';
        if (key === 'GEMINI_MODEL') return 'gemini-flash-latest';
        return defaultValue;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BgvAiService,
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    service = module.get<BgvAiService>(BgvAiService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('fallback', () => {
    it('should recommend PROCEED when there are 0 discrepancies', () => {
      const result = service.fallback([
        { finding: 'CLEAR' },
        { finding: 'VERIFIED' },
      ]);
      expect(result.overall_recommendation).toBe('PROCEED');
      expect(result.discrepancies).toEqual([]);
    });

    it('should recommend PROCEED_WITH_CAUTION when there are 1 or 2 discrepancies', () => {
      const result = service.fallback([
        { finding: 'DISCREPANCY' },
        { finding: 'VERIFIED' },
      ]);
      expect(result.overall_recommendation).toBe('PROCEED_WITH_CAUTION');

      const result2 = service.fallback([
        { finding: 'DISCREPANCY' },
        { finding: 'DISCREPANCY' },
      ]);
      expect(result2.overall_recommendation).toBe('PROCEED_WITH_CAUTION');
    });

    it('should recommend BLOCK when there are more than 2 discrepancies', () => {
      const result = service.fallback([
        { finding: 'DISCREPANCY' },
        { finding: 'DISCREPANCY' },
        { finding: 'DISCREPANCY' },
      ]);
      expect(result.overall_recommendation).toBe('BLOCK');
    });

    it('should handle empty checks array without error', () => {
      const result = service.fallback([]);
      expect(result.overall_recommendation).toBe('PROCEED');
      expect(result.key_findings).toBeDefined();
    });
  });

  describe('summarise without GEMINI_API_KEY', () => {
    it('should immediately use fallback logic when api key is missing', async () => {
      const payload = {
        candidate: { name: 'Alice Smith', email: 'alice@example.com' },
        profile: { riskScore: 'GREEN', vendor: 'AUTHBRIDGE' },
        checks: [
          {
            type: 'IDENTITY',
            status: 'COMPLETED',
            finding: 'CLEAR',
          },
        ],
      };

      const result = await service.summarise(payload);
      expect(result).toBeDefined();
      expect(result.overall_recommendation).toBe('PROCEED');
      expect(result.executive_summary).toContain('AI summariser unavailable');
    });
  });
});

describe('BgvAiService with AI', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const summarise = () =>
    new BgvAiService(ai.config, ai.aiCost).summarise({
      orgId: 'org-1',
      candidate: { name: 'Asha Rao', email: 'asha@example.com' },
      profile: { riskScore: 'AMBER', vendor: 'AUTHBRIDGE' },
      checks: [
        { type: 'CRIMINAL', status: 'COMPLETED', finding: 'DISCREPANCY' },
      ],
    });

  it("returns Gemini's summary with the unusable parts replaced", async () => {
    ai.configure({ BGV_GEMINI_MODEL: 'old-model' });
    ai.geminiReplies({
      overall_recommendation: 'BLOCK',
      key_findings: ['Record found', 5],
      discrepancies: 'none',
      executive_summary: ' ',
    });

    await expect(summarise()).resolves.toEqual({
      overall_recommendation: 'BLOCK',
      key_findings: ['Record found'],
      discrepancies: [],
      executive_summary: 'BGV evaluation complete. Overall outcome: BLOCK.',
    });
    expect(ai.geminiModels()).toEqual(['gemini-3.5-flash-lite']);
    expect(ai.costRows()[0]).toMatchObject({
      orgId: 'org-1',
      agentName: 'bgv.summarise',
    });
  });

  it('never sends a background check to Groq, and logs nothing personal', async () => {
    ai.groqReplies({ overall_recommendation: 'PROCEED' });

    await expect(summarise()).resolves.toMatchObject({
      overall_recommendation: 'PROCEED_WITH_CAUTION',
      executive_summary: expect.stringContaining('AI summariser unavailable'),
    });
    expect(ai.geminiModels().length).toBeGreaterThan(1);
    expect(ai.groqCalls()).toBe(0);
    expect(ai.logged()).toContain('BGV AI service call failed');
    expect(ai.logged()).not.toMatch(/asha|CRIMINAL|AUTHBRIDGE|DISCREPANCY/i);
  });

  it('uses the rules when the recommendation is not one we know', async () => {
    ai.geminiReplies({ overall_recommendation: 'SECRET-ANSWER' });

    await expect(summarise()).resolves.toMatchObject({
      overall_recommendation: 'PROCEED_WITH_CAUTION',
    });
    expect(ai.logged()).not.toContain('SECRET-ANSWER');
  });

  it('gives up after 10 seconds, because vendor webhooks wait for it', async () => {
    jest.useFakeTimers();
    try {
      mockGenerateContent.mockImplementation(
        () => new Promise(() => undefined),
      );
      const done = jest.fn();
      const summary = summarise().then(done);
      await jest.advanceTimersByTimeAsync(9_900);
      expect(done).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(200);
      await summary;
      expect(done).toHaveBeenCalledWith(
        expect.objectContaining({
          overall_recommendation: 'PROCEED_WITH_CAUTION',
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});
