import { prismaClient, prismaTable } from '../../../test/mocks/prisma-rows';
import { AiCostService } from './ai-cost.service';

describe('AiCostService.logGeminiCall', () => {
  const mockPrisma = {
    aiCallLog: {
      create: jest.fn(),
    },
  };

  let service: AiCostService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AiCostService(mockPrisma as any);
  });

  it('logs token counts, cost in paise, and SUCCESS status from Gemini usageMetadata', async () => {
    mockPrisma.aiCallLog.create.mockResolvedValue({ id: 'log-1' });

    await service.logGeminiCall({
      orgId: 'org-1',
      agentName: 'reports.nl_draft',
      modelUsed: 'gemini-flash-latest',
      startedAtMs: Date.now() - 25,
      response: {
        usageMetadata: {
          promptTokenCount: 2000,
          candidatesTokenCount: 500,
        },
      },
    });

    expect(mockPrisma.aiCallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: 'org-1',
        agentName: 'reports.nl_draft',
        modelUsed: 'gemini-flash-latest',
        tokensInput: 2000,
        tokensOutput: 500,
        costInPaise: 62,
        cacheHit: false,
        status: 'SUCCESS',
      }),
    });
  });

  it.each([
    // USD for 1M tokens in and 1M out, at 9,200 paise per dollar
    ['gemini-3.8-flash', 82_800], // 1.50 + 7.50
    ['gemini-3-flash-preview', 32_200], // 0.50 + 3.00
    ['gemini-3.5-flash-lite', 25_760], // 0.30 + 2.50
    ['gemini-flash-lite-latest', 25_760],
    ['gemini-3.1-flash-lite', 16_100], // 0.25 + 1.50
    ['groq:openai/gpt-oss-120b', 9_568], // 0.33 + 0.71
    ['groq:openai/gpt-oss-20b', 4_876], // 0.17 + 0.36
    ['some-future-model', 82_800],
  ])('prices %s from its own list price', async (modelUsed, paise) => {
    await service.logGeminiCall({
      agentName: 'test',
      modelUsed,
      startedAtMs: Date.now(),
      response: {
        usageMetadata: {
          promptTokenCount: 1_000_000,
          candidatesTokenCount: 1_000_000,
        },
      },
    });

    expect(mockPrisma.aiCallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ modelUsed, costInPaise: paise }),
    });
  });

  it('counts thinking tokens as output', async () => {
    await service.logGeminiCall({
      agentName: 'test',
      modelUsed: 'gemini-3.8-flash',
      startedAtMs: Date.now(),
      response: {
        usageMetadata: {
          promptTokenCount: 1000,
          candidatesTokenCount: 200,
          thoughtsTokenCount: 800,
        },
      },
    });

    expect(mockPrisma.aiCallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tokensOutput: 1000, costInPaise: 83 }),
    });
  });

  it('keeps the cost of a failed attempt that still used tokens', async () => {
    await service.logGeminiCall({
      agentName: 'test',
      modelUsed: 'gemini-3.5-flash-lite',
      startedAtMs: Date.now(),
      response: {
        usageMetadata: { promptTokenCount: 3000, candidatesTokenCount: 1000 },
      },
      error: new Error('invalid JSON'),
    });

    expect(mockPrisma.aiCallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'ERROR', costInPaise: 31 }),
    });
  });

  it('records zero costInPaise on cache hits', async () => {
    mockPrisma.aiCallLog.create.mockResolvedValue({ id: 'log-2' });

    await service.logGeminiCall({
      orgId: 'org-1',
      agentName: 'ai_matching.evaluate',
      modelUsed: 'gemini-flash-lite-latest',
      startedAtMs: Date.now(),
      cacheHit: true,
    });

    expect(mockPrisma.aiCallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        cacheHit: true,
        costInPaise: 0,
        status: 'SUCCESS',
      }),
    });
  });

  it('records ERROR status with zero cost when Gemini fails without usage', async () => {
    mockPrisma.aiCallLog.create.mockResolvedValue({ id: 'log-3' });

    await service.logGeminiCall({
      orgId: 'org-1',
      agentName: 'jd.generate',
      modelUsed: 'gemini-flash-latest',
      startedAtMs: Date.now(),
      error: new Error('Rate limited'),
    });

    expect(mockPrisma.aiCallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        costInPaise: 0,
        status: 'ERROR',
      }),
    });
  });

  it('never throws when telemetry persistence fails', async () => {
    mockPrisma.aiCallLog.create.mockRejectedValue(new Error('DB down'));

    await expect(
      service.logGeminiCall({
        orgId: 'org-1',
        agentName: 'bgv.summarise',
        modelUsed: 'gemini-flash-latest',
        startedAtMs: Date.now(),
      }),
    ).resolves.toBeUndefined();
  });
});

describe('AiCostService.countCallsToday', () => {
  afterEach(() => jest.useRealTimers());

  it("counts a company's answers since midnight UTC, with candidate matching apart", async () => {
    jest.useFakeTimers({ now: new Date('2026-12-31T10:00:00Z') });
    const call = (over: Record<string, any> = {}) => ({
      orgId: 'org-1',
      agentName: 'offers.draft',
      status: 'SUCCESS',
      cacheHit: false,
      createdAt: new Date('2026-12-31T00:00:00Z'),
      ...over,
    });
    const service = new AiCostService(
      prismaClient({
        aiCallLog: prismaTable([
          call(),
          call({ agentName: 'resume.rank' }),
          call({ agentName: 'ai_matching.evaluate' }),
          call({ createdAt: new Date('2026-12-30T23:59:59Z') }),
          call({ orgId: 'org-2' }),
          call({ status: 'ERROR' }),
          call({ cacheHit: true }),
        ]),
      }),
    );
    expect(await service.countCallsToday('org-1', 'offers.draft')).toBe(2);
    expect(await service.countCallsToday('org-1', 'ai_matching.evaluate')).toBe(1);
  });
});
