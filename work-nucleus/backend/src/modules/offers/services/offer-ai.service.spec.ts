const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

import { mockLlmProviders } from '../../../../test/mocks/llm-providers';
import { Test, TestingModule } from '@nestjs/testing';
import { OfferAiService, stripTrailingOfferSignOff } from './offer-ai.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';

describe('OfferAiService', () => {
  let service: OfferAiService;
  let prisma: any;
  let config: any;

  const mockOffer = {
    id: 'offer-1',
    organization: { name: 'Acme Corp' },
    compensation: {
      currency: 'INR',
      fixedAnnual: 1800000,
      variableAnnual: 200000,
      joiningBonus: 100000,
    },
    application: {
      candidate: { name: 'Jane Doe', email: 'jane@example.com' },
      hiringPlan: { designation: 'Senior Frontend Engineer', department: 'Engineering' },
    },
  };

  beforeEach(async () => {
    prisma = {
      offer: {
        findUnique: jest.fn(),
      },
    };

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
        OfferAiService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    service = module.get<OfferAiService>(OfferAiService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should throw NotFoundException if offer is not found', async () => {
    prisma.offer.findUnique.mockResolvedValue(null);
    await expect(service.draftOfferBody('non-existent')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should return deterministic fallback when GEMINI_API_KEY is not configured', async () => {
    prisma.offer.findUnique.mockResolvedValue(mockOffer);

    const result = await service.draftOfferBody('offer-1', 'warm');
    expect(result).toBeDefined();
    expect(result.body).toContain('Dear Jane Doe');
    expect(result.body).toContain('Senior Frontend Engineer');
  });

  it('should provide a standard fallback method', () => {
    const fallback = service.fallback('John Smith', 'Product Manager', 'Neon Tech');
    expect(fallback.body).toContain('Dear John Smith');
    expect(fallback.body).toContain('Product Manager');
    expect(fallback.body).toContain('Neon Tech');
  });

  it('strips trailing AI sign-off blocks so formal signatory block stays at the bottom', () => {
    const raw =
      'Dear Kavita Patel,\n\nWe are delighted to extend an offer at Neon Tech.\n\nSincerely,\n\nHuman Resources Team\nNeon Tech';
    expect(stripTrailingOfferSignOff(raw)).toBe(
      'Dear Kavita Patel,\n\nWe are delighted to extend an offer at Neon Tech.',
    );
  });
});

describe('OfferAiService with AI', () => {
  const ai = mockLlmProviders(mockGenerateContent);
  const draft = () =>
    new OfferAiService(
      {
        offer: {
          findUnique: jest.fn().mockResolvedValue({
            orgId: 'org-1',
            organization: { name: 'Neon Tech' },
            compensation: { currency: 'INR', fixedAnnual: 1800000 },
            application: {
              candidate: { name: 'Asha Rao' },
              hiringPlan: { designation: 'Engineer', department: 'Platform' },
            },
          }),
        },
      } as any,
      ai.config,
      ai.aiCost,
    ).draftOfferBody('offer-1');

  it("returns Gemini's letter without its sign-off", async () => {
    ai.geminiReplies({ body: 'Dear Asha Rao,\n\nWelcome.\n\nSincerely,\nHR' });

    await expect(draft()).resolves.toEqual({
      body: 'Dear Asha Rao,\n\nWelcome.',
    });
    expect(ai.geminiPrompt()).toContain('INR 18,00,000 fixed annual');
    expect(ai.costRows()[0]).toMatchObject({
      orgId: 'org-1',
      agentName: 'offers.draft_body',
    });
  });

  it('tries the next Gemini model when the letter is blank', async () => {
    mockGenerateContent
      .mockResolvedValueOnce({ text: '{"body":" "}' })
      .mockResolvedValueOnce({ text: '{"body":"Dear Asha Rao, welcome."}' });

    await expect(draft()).resolves.toEqual({ body: 'Dear Asha Rao, welcome.' });
    expect(ai.geminiModels()).toHaveLength(2);
  });

  it('never sends an offer to Groq, and logs nothing personal', async () => {
    ai.groqReplies({ body: 'From Groq' });
    const { body } = await draft();

    expect(body).toContain('Dear Asha Rao');
    expect(body).toContain('Engineer at Neon Tech');
    expect(ai.groqCalls()).toBe(0);
    expect(ai.logged()).toContain('Offer AI generation failed');
    expect(ai.logged()).not.toMatch(/Asha|18,00,000|1800000|Neon/);
  });
});
