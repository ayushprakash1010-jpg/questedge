import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const ANOMALY_MULTIPLIER = 2;

/** Runs when candidates browse a company's jobs, not when the company does something. */
const CANDIDATE_MATCHING = 'ai_matching.evaluate';

const PAISE_PER_USD = 9_200;
// List prices in USD per 1M tokens, input then output. The first match wins; unknown models cost as full Flash.
const MODEL_PRICES: Array<[RegExp, number, number]> = [
  [/gpt-oss-20b/, 0.17, 0.36],
  [/^groq:/, 0.33, 0.71],
  [/3\.1-flash-lite/, 0.25, 1.5],
  [/flash-lite/, 0.3, 2.5],
  [/^gemini-3-flash/, 0.5, 3],
  [/./, 1.5, 7.5],
];

function estimatePaise(
  model: string,
  tokensInput: number,
  tokensOutput: number,
): number {
  const [, inputPrice, outputPrice] =
    MODEL_PRICES.find(([pattern]) => pattern.test(model)) ??
    MODEL_PRICES[MODEL_PRICES.length - 1];
  const usd =
    (tokensInput * inputPrice + tokensOutput * outputPrice) / 1_000_000;
  return Math.max(1, Math.round(usd * PAISE_PER_USD));
}

function readTokenCount(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

@Injectable()
export class AiCostService {
  constructor(private readonly prisma: PrismaService) {}

  async logCall(input: {
    orgId?: string;
    agentName: string;
    modelUsed: string;
    tokensInput?: number;
    tokensOutput?: number;
    costInPaise?: number;
    cacheHit?: boolean;
    status: string;
    latencyMs?: number;
  }) {
    return this.prisma.aiCallLog.create({ data: input });
  }

  /**
   * Non-throwing telemetry helper for Gemini and Groq responses (Groq models are named "groq:<model>").
   * Estimates cost in paise at list price, even when a free tier covers the call.
   */
  async logGeminiCall(params: {
    orgId?: string;
    agentName: string;
    modelUsed: string;
    startedAtMs: number;
    response?: any;
    error?: unknown;
    cacheHit?: boolean;
  }) {
    try {
      const usage = params.response?.usageMetadata;
      const tokensInput = readTokenCount(usage?.promptTokenCount);
      const answerTokens = readTokenCount(usage?.candidatesTokenCount);
      const thinkingTokens = readTokenCount(usage?.thoughtsTokenCount);
      // Thinking is billed at the output price.
      const tokensOutput =
        answerTokens !== undefined || thinkingTokens !== undefined
          ? (answerTokens ?? 0) + (thinkingTokens ?? 0)
          : undefined;
      const estimatedPaise =
        tokensInput !== undefined || tokensOutput !== undefined
          ? estimatePaise(params.modelUsed, tokensInput ?? 0, tokensOutput ?? 0)
          : params.error
            ? 0
            : 2;

      await this.prisma.aiCallLog.create({
        data: {
          orgId: params.orgId,
          agentName: params.agentName,
          modelUsed: params.modelUsed,
          tokensInput,
          tokensOutput,
          costInPaise: params.cacheHit ? 0 : estimatedPaise,
          cacheHit: params.cacheHit ?? false,
          status: params.error ? 'ERROR' : 'SUCCESS',
          latencyMs: Math.max(0, Date.now() - params.startedAtMs),
        },
      });
    } catch {
      // Telemetry must never break primary workflows
    }
  }

  /**
   * AI answers this company got since midnight UTC, the same day the dashboard below uses. Failed
   * calls and cached answers don't count. Candidate matching is counted apart from everything else,
   * so a busy job can't use up the AI its own company needs.
   */
  async countCallsToday(orgId: string, agentName: string): Promise<number> {
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    return this.prisma.aiCallLog.count({
      where: {
        orgId,
        createdAt: { gte: midnight },
        status: 'SUCCESS',
        cacheHit: false,
        agentName:
          agentName === CANDIDATE_MATCHING ? CANDIDATE_MATCHING : { not: CANDIDATE_MATCHING },
      },
    });
  }

  /**
   * Daily AI cost dashboard for an org with anomaly flag (today > 2× rolling avg).
   */
  async dashboard(orgId: string, days = 30) {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const calls = await this.prisma.aiCallLog.findMany({
      where: { orgId, createdAt: { gte: since } },
      select: {
        agentName: true,
        costInPaise: true,
        tokensInput: true,
        tokensOutput: true,
        createdAt: true,
        status: true,
        cacheHit: true,
      },
    });

    const byDay: Record<
      string,
      { paise: number; calls: number; cacheHits: number }
    > = {};
    const byAgent: Record<string, { paise: number; calls: number }> = {};
    let totalPaise = 0;
    const totalCalls = calls.length;
    let cacheHits = 0;

    for (const c of calls) {
      const day = c.createdAt.toISOString().slice(0, 10);
      byDay[day] = byDay[day] ?? { paise: 0, calls: 0, cacheHits: 0 };
      byDay[day].paise += c.costInPaise ?? 0;
      byDay[day].calls += 1;
      if (c.cacheHit) byDay[day].cacheHits += 1;

      byAgent[c.agentName] = byAgent[c.agentName] ?? { paise: 0, calls: 0 };
      byAgent[c.agentName].paise += c.costInPaise ?? 0;
      byAgent[c.agentName].calls += 1;

      totalPaise += c.costInPaise ?? 0;
      if (c.cacheHit) cacheHits += 1;
    }

    const dayKeys = Object.keys(byDay).sort();
    const todayKey = new Date().toISOString().slice(0, 10);
    const todayPaise = byDay[todayKey]?.paise ?? 0;
    const rollingAvg =
      dayKeys.length > 1
        ? dayKeys
            .filter((k) => k !== todayKey)
            .reduce((s, k) => s + byDay[k].paise, 0) /
          Math.max(1, dayKeys.length - 1)
        : 0;
    const anomaly =
      rollingAvg > 0 && todayPaise > rollingAvg * ANOMALY_MULTIPLIER;

    return {
      totalCalls,
      totalPaise,
      totalRupees: totalPaise / 100,
      cacheHitRate: totalCalls === 0 ? 0 : cacheHits / totalCalls,
      anomaly,
      todayPaise,
      rollingAvgPaise: Math.round(rollingAvg),
      byDay,
      byAgent,
    };
  }
}
