import type { GenerateContentResponse, ThinkingLevel } from '@google/genai';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AiCostService } from '../../modules/ai-cost/ai-cost.service';
import {
  isGeminiDailyQuotaExhausted,
  withGeminiRateLimit,
} from './gemini-rate-limiter';

export type LlmProvider = 'gemini' | 'groq';

/** GEMINI_MODEL, GEMINI_FAST_MODELS and GEMINI_HEAVY_MODELS respectively. */
export type GeminiModelSource = 'override' | 'fast' | 'heavy';

export interface LlmRequest {
  agentName: string;
  orgId?: string;
  systemInstruction?: string;
  prompt: string;
  /** Gemini only; Groq gets text. */
  file?: { mimeType: string; data: string };
  output: 'object' | 'array' | 'text';
  /** Receives the parsed JSON (or the text). Returning false counts as a bad answer. */
  accept?: (value: any) => boolean;
  temperature?: number;
  /** Leave empty to ask Groq alone. */
  models: GeminiModelSource[];
  /** Per Gemini attempt. */
  timeoutMs: number;
  /** All attempts together, including queueing. */
  deadlineMs: number;
  /** Cap on the visible answer; room for thinking tokens is added on top. */
  maxOutputTokens?: number;
  priority?: 'high' | 'normal' | 'low';
  /** Omit to keep the request on Gemini. */
  groq?: {
    /** Shortens only the source text (resume, job description), never the instructions. */
    prompt: (maxSourceChars: number) => string;
    maxOutputTokens: number;
    /** Waits for the per-minute tokens to refill, if a full attempt still fits before the deadline. */
    waitForTokens?: boolean;
  };
}

export interface LlmUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
}

export interface LlmResult {
  /** Always valid JSON of the requested type for 'object' and 'array'. */
  text: string;
  usageMetadata?: LlmUsage;
  provider: LlmProvider;
  /** Groq models are prefixed with "groq:". */
  modelUsed: string;
}

type ConfigReader = Pick<ConfigService, 'get'>;

export interface LlmDeps {
  config: ConfigReader;
  aiCost?: Pick<AiCostService, 'logGeminiCall'> &
    Partial<Pick<AiCostService, 'countCallsToday'>>;
}

export type LlmFailureKind =
  | 'rate_limited'
  | 'daily_quota'
  | 'auth'
  | 'model_unavailable'
  | 'server_error'
  | 'timeout'
  | 'network'
  | 'deadline'
  | 'queue_full'
  | 'too_large'
  | 'bad_request'
  | 'blocked'
  | 'bad_output';

export interface LlmFailure {
  kind: LlmFailureKind;
  status?: number;
  detail: string;
  retryAfterMs?: number;
}

export class LlmUnavailableError extends Error {
  constructor(agentName: string, failures: string[]) {
    super(
      `AI unavailable for ${agentName}: ${failures.join('; ') || 'no provider is configured'}`,
    );
    this.name = 'LlmUnavailableError';
  }
}

class AttemptTimeoutError extends Error {
  constructor(
    readonly kind: 'timeout' | 'deadline',
    ms: number,
  ) {
    super(`no answer within ${ms}ms`);
  }
}

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const AUTH_COOLDOWN_MS = 15 * MINUTE_MS;
export const OUTAGE_COOLDOWN_MS = MINUTE_MS;
const OUTAGE_THRESHOLD = 3;

/** Keeps one long paste from using up the per-minute tokens every AI feature shares. */
export const MAX_SOURCE_CHARS = 60_000;

const DEFAULT_FAST_MODELS = 'gemini-3.5-flash-lite,gemini-3.1-flash-lite';
// Leaves out the first fast model, so nightly scoring can't use up the daily quota live requests rely on.
const DEFAULT_HEAVY_MODELS = 'gemini-3.8-flash,gemini-3.1-flash-lite';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const DEFAULT_GROQ_TPM_LIMIT = 8_000;
// Far more than one company needs in a normal day. It only stops one from using everyone's share.
const DEFAULT_DAILY_CALLS_PER_COMPANY = 1_000;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

const MIN_ATTEMPT_MS = SECOND_MS;
const GROQ_TIMEOUT_MS = 10 * SECOND_MS;
const QUEUE_WAIT_WITH_BACKUP_MS = 3 * SECOND_MS;
const MAX_GEMINI_ATTEMPTS_WITH_BACKUP = 2;
const MAX_BAD_ANSWERS = 2;
// Thinking tokens count toward maxOutputTokens, so a tight cap cuts the JSON off.
const THINKING_HEADROOM_TOKENS = 8_192;
const BYTES_PER_TOKEN = 3.5;
const MIN_SOURCE_CHARS = 2_000;

const ARRAY_WRAPPER_NOTE =
  '\n\nReturn a JSON object of the form {"items": [...]}, where "items" is the JSON array described above.';

const logger = new Logger('LlmTransport');

const freshState = () => ({
  geminiAuthPausedUntil: 0,
  geminiOutageUntil: 0,
  geminiFailuresInARow: 0,
  geminiModelPauses: new Map<string, { until: number; kind: LlmFailureKind }>(),
  groqPausedUntil: 0,
  groqTokens: { left: Number.POSITIVE_INFINITY, at: 0 },
  /** The last day each company was reported as over its limit, so the log says it once a day. */
  overLimitLogged: new Map<string, string>(),
});
let state = freshState();

export function resetLlmTransportForTests(): void {
  state = freshState();
}

function splitList(raw?: string | null): string[] {
  return (raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function readSetting(config: ConfigReader, name: string): string {
  return config.get<string>(name)?.trim() ?? '';
}

function isProvider(name: string): name is LlmProvider {
  return name === 'gemini' || name === 'groq';
}

export function parseProviderOrder(raw?: string | null): {
  providers: LlmProvider[];
  unknown: string[];
} {
  const names = splitList(raw).map((name) => name.toLowerCase());
  if (names.length === 0) return { providers: ['gemini', 'groq'], unknown: [] };
  const providers = Array.from(new Set(names.filter(isProvider)));
  return {
    // A typo must not send candidate data to a provider nobody named.
    providers: providers.length > 0 ? providers : ['gemini'],
    unknown: names.filter((name) => !isProvider(name)),
  };
}

function providerApiKey(config: ConfigReader, provider: LlmProvider): string {
  return readSetting(
    config,
    provider === 'gemini' ? 'GEMINI_API_KEY' : 'GROQ_API_KEY',
  );
}

export function configuredLlmProviders(config: ConfigReader): LlmProvider[] {
  return parseProviderOrder(
    readSetting(config, 'AI_PROVIDER_ORDER'),
  ).providers.filter((provider) => providerApiKey(config, provider));
}

export function resolveGeminiModels(
  config: ConfigReader,
  sources: GeminiModelSource[],
): string[] {
  const lists: Record<GeminiModelSource, string> = {
    override: readSetting(config, 'GEMINI_MODEL'),
    fast: readSetting(config, 'GEMINI_FAST_MODELS') || DEFAULT_FAST_MODELS,
    heavy: readSetting(config, 'GEMINI_HEAVY_MODELS') || DEFAULT_HEAVY_MODELS,
  };
  return Array.from(
    new Set(sources.flatMap((source) => splitList(lists[source]))),
  );
}

/** AI answers one company can get in a day. 0 means no limit. */
export function dailyCallsPerCompany(config: ConfigReader): number {
  const raw = readSetting(config, 'AI_DAILY_CALLS_PER_COMPANY');
  const limit = Number(raw);
  return raw && Number.isInteger(limit) && limit >= 0
    ? limit
    : DEFAULT_DAILY_CALLS_PER_COMPANY;
}

async function isOverDailyLimit(
  { orgId, agentName }: LlmRequest,
  { config, aiCost }: LlmDeps,
): Promise<boolean> {
  const limit = dailyCallsPerCompany(config);
  if (!orgId || limit === 0 || !aiCost?.countCallsToday) return false;
  let used: number;
  try {
    used = await aiCost.countCallsToday(orgId, agentName);
  } catch (err: any) {
    logger.warn(`Could not count today's AI calls, so no limit applies: ${err?.message || err}`);
    return false;
  }
  if (!(used >= limit)) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (state.overLimitLogged.get(orgId) !== today) {
    state.overLimitLogged.set(orgId, today);
    logger.warn(
      `Company ${orgId} has used its ${limit} AI calls for today (at ${agentName}). Its AI features use their fallbacks until midnight UTC. Change AI_DAILY_CALLS_PER_COMPANY to allow more.`,
    );
  }
  return true;
}

interface Run {
  request: LlmRequest;
  deps: LlmDeps;
  deadlineAt: number;
  failures: string[];
}

/** 'next' moves on to the next provider; 'stop' means every provider would fail the same way. */
type Outcome = LlmResult | 'next' | 'stop';

/**
 * Tries Gemini models in order, then Groq once, inside one deadline.
 * Throws LlmUnavailableError when none of them can answer, so callers keep their own fallback.
 */
export async function generateWithFailover(
  request: LlmRequest,
  deps: LlmDeps,
): Promise<LlmResult> {
  if (await isOverDailyLimit(request, deps)) {
    throw new LlmUnavailableError(request.agentName, [
      'this company has reached its daily AI limit',
    ]);
  }
  const run: Run = {
    request,
    deps,
    deadlineAt: Date.now() + request.deadlineMs,
    failures: [],
  };
  const providers = configuredLlmProviders(deps.config).filter(
    (provider) => provider === 'gemini' || request.groq,
  );

  for (const [index, provider] of providers.entries()) {
    const hasBackup =
      providers[index + 1] === 'groq' && typeof planGroqCall(run) !== 'string';
    const outcome =
      provider === 'gemini'
        ? await tryGemini(run, hasBackup)
        : await tryGroq(run);
    if (outcome === 'stop') break;
    if (outcome === 'next') continue;
    if (run.failures.length > 0) {
      logger.warn(
        `${request.agentName} answered by ${outcome.modelUsed} after: ${run.failures.join('; ')}`,
      );
    }
    return outcome;
  }
  throw new LlmUnavailableError(request.agentName, run.failures);
}

function remainingMs(run: Run): number {
  return run.deadlineAt - Date.now();
}

function describeFailure(source: string, failure: LlmFailure): string {
  const status = failure.status ? ` ${failure.status}` : '';
  return `${source} ${failure.kind}${status} (${failure.detail})`;
}

async function tryGemini(run: Run, hasBackup: boolean): Promise<Outcome> {
  const { request, deps } = run;
  if (Date.now() < state.geminiAuthPausedUntil) {
    run.failures.push('gemini paused after rejecting the API key');
    return 'next';
  }
  // Without a backup, a struggling Gemini is still the best option.
  if (hasBackup && Date.now() < state.geminiOutageUntil) {
    run.failures.push('gemini paused after repeated failures');
    return 'next';
  }

  const models = resolveGeminiModels(deps.config, request.models).sort(
    (a, b) => modelPauseMs(a) - modelPauseMs(b),
  );
  let attempts = 0;
  let badAnswers = 0;
  for (const model of models) {
    if (hasBackup && attempts >= MAX_GEMINI_ATTEMPTS_WITH_BACKUP) break;
    if (!(await waitUntilModelReady(run, model, hasBackup))) continue;
    if (remainingMs(run) < MIN_ATTEMPT_MS) {
      run.failures.push('no time left for another Gemini attempt');
      break;
    }

    const result = await attemptGemini(run, model, hasBackup);
    if ('text' in result) {
      state.geminiFailuresInARow = 0;
      return result;
    }
    run.failures.push(describeFailure(model, result));
    recordGeminiFailure(model, result);

    const { kind } = result;
    if (kind === 'bad_request' || kind === 'blocked') return 'stop';
    if (kind === 'auth' || kind === 'queue_full') return 'next';
    if (
      hasBackup &&
      (kind === 'timeout' || kind === 'network' || kind === 'bad_output')
    ) {
      return 'next';
    }
    if (kind === 'bad_output' && ++badAnswers >= MAX_BAD_ANSWERS) return 'next';
    if (kind !== 'model_unavailable') attempts += 1;
  }
  return 'next';
}

function modelPauseMs(model: string): number {
  const pause = state.geminiModelPauses.get(model);
  return pause ? Math.max(0, pause.until - Date.now()) : 0;
}

/** Resolves to false when the model should be skipped. */
async function waitUntilModelReady(
  run: Run,
  model: string,
  hasBackup: boolean,
): Promise<boolean> {
  const pauseMs = modelPauseMs(model);
  if (pauseMs === 0) return true;
  const kind = state.geminiModelPauses.get(model)?.kind;
  if (
    !hasBackup &&
    kind === 'rate_limited' &&
    pauseMs + MIN_ATTEMPT_MS <= remainingMs(run)
  ) {
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
    return true;
  }
  run.failures.push(`${model} paused (${kind})`);
  return false;
}

function recordGeminiFailure(model: string, failure: LlmFailure): void {
  const now = Date.now();
  const pauseModel = (ms: number) =>
    state.geminiModelPauses.set(model, { until: now + ms, kind: failure.kind });

  switch (failure.kind) {
    case 'deadline':
    case 'queue_full':
      return;
    case 'server_error':
    case 'timeout':
    case 'network':
      state.geminiFailuresInARow += 1;
      if (state.geminiFailuresInARow < OUTAGE_THRESHOLD) return;
      if (now >= state.geminiOutageUntil) {
        logger.warn(
          `Gemini failed ${state.geminiFailuresInARow} times in a row. Using the backup provider first where there is one.`,
        );
      }
      state.geminiOutageUntil = now + OUTAGE_COOLDOWN_MS;
      return;
    case 'auth':
      state.geminiAuthPausedUntil = now + AUTH_COOLDOWN_MS;
      logger.error(
        `Gemini refused the API key or project (${failure.detail}). Skipping Gemini for ${AUTH_COOLDOWN_MS / MINUTE_MS} minutes.`,
      );
      break;
    case 'rate_limited':
      pauseModel(Math.min(failure.retryAfterMs ?? MINUTE_MS / 2, MINUTE_MS));
      break;
    case 'daily_quota':
      pauseModel(Math.min(HOUR_MS, msUntilGeminiQuotaReset()));
      logger.warn(
        `${model} has used up its daily quota. Checking again within the hour.`,
      );
      break;
    case 'model_unavailable':
      pauseModel(HOUR_MS);
      logger.error(
        `${model} is not usable (${failure.detail}). Check the GEMINI_*_MODELS and GEMINI_MODEL settings.`,
      );
      break;
  }
  state.geminiFailuresInARow = 0;
}

/** Gemini's daily quotas reset at midnight Pacific time. */
export function msUntilGeminiQuotaReset(now = new Date()): number {
  const [hours, minutes, seconds] = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })
    .format(now)
    .split(':')
    .map(Number);
  return DAY_MS - ((hours * 60 + minutes) * 60 + seconds) * SECOND_MS;
}

async function attemptGemini(
  run: Run,
  model: string,
  hasBackup: boolean,
): Promise<LlmResult | LlmFailure> {
  const { request, deps } = run;
  const queueWaitMs = Math.min(
    remainingMs(run) - MIN_ATTEMPT_MS,
    hasBackup ? QUEUE_WAIT_WITH_BACKUP_MS : Number.POSITIVE_INFINITY,
  );
  let startedAtMs = 0;
  try {
    const response: any = await withGeminiRateLimit(
      () => {
        startedAtMs = Date.now();
        return withTimeout(run, request.timeoutMs, (signal) =>
          callGemini(
            request,
            model,
            providerApiKey(deps.config, 'gemini'),
            signal,
          ),
        );
      },
      {
        tag: request.agentName,
        priority: request.priority,
        maxQueueWaitMs: Math.max(1, queueWaitMs),
        pauseAllOnRateLimit: false,
      },
    );
    const usage = response?.usageMetadata;
    return await finishAttempt(run, 'gemini', model, startedAtMs, {
      text: response?.text,
      usage: usage && {
        promptTokenCount: usage.promptTokenCount,
        candidatesTokenCount: usage.candidatesTokenCount,
        thoughtsTokenCount: usage.thoughtsTokenCount,
      },
      failure: findGeminiAnswerProblem(response),
    });
  } catch (err) {
    if (startedAtMs === 0) {
      return { kind: 'queue_full', detail: 'no free Gemini slot in time' };
    }
    const failure = classifyGeminiError(err);
    await logAttempt(run, model, startedAtMs, undefined, failure);
    return failure;
  }
}

async function callGemini(
  request: LlmRequest,
  model: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<GenerateContentResponse> {
  // Loaded at call time so specs can mock the SDK.
  const { GoogleGenAI } = await import('@google/genai');
  return new GoogleGenAI({ apiKey }).models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          ...(request.file ? [{ inlineData: request.file }] : []),
          { text: request.prompt },
        ],
      },
    ],
    config: {
      abortSignal: signal,
      ...(request.systemInstruction && {
        systemInstruction: request.systemInstruction,
      }),
      ...(request.output !== 'text' && {
        responseMimeType: 'application/json',
      }),
      ...(request.temperature !== undefined && {
        temperature: request.temperature,
      }),
      ...(request.maxOutputTokens && {
        maxOutputTokens: request.maxOutputTokens + THINKING_HEADROOM_TOKENS,
      }),
      ...(thinksByDefault(model) && {
        thinkingConfig: { thinkingLevel: 'LOW' as ThinkingLevel },
      }),
    },
  });
}

/** Flash-Lite already runs at its minimal thinking level. */
function thinksByDefault(model: string): boolean {
  return (
    /^gemini-(?:[3-9]|helium|flash-latest|pro-latest)/.test(model) &&
    !model.includes('flash-lite')
  );
}

function findGeminiAnswerProblem(response: any): LlmFailure | undefined {
  const finishReason = response?.candidates?.[0]?.finishReason;
  const blockReason = response?.promptFeedback?.blockReason;
  if (
    blockReason ||
    ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(finishReason)
  ) {
    return { kind: 'blocked', detail: blockReason || finishReason };
  }
  if (finishReason === 'MAX_TOKENS') {
    return { kind: 'bad_output', detail: 'answer was cut off' };
  }
  return undefined;
}

export function classifyGeminiError(err: unknown): LlmFailure {
  if (err instanceof AttemptTimeoutError) {
    return { kind: err.kind, detail: err.message };
  }
  const { status, text } = readError(err);
  const failure = (
    kind: LlmFailureKind,
    retryAfterMs?: number,
  ): LlmFailure => ({ kind, status, detail: safeDetail(text), retryAfterMs });

  if (status === 429 || text.includes('RESOURCE_EXHAUSTED')) {
    if (isGeminiDailyQuotaExhausted({ message: text })) {
      return failure('daily_quota');
    }
    const delay = text.match(/"retryDelay":\s*"([\d.]+)s"|retry in ([\d.]+)s/i);
    return failure(
      'rate_limited',
      delay ? Number(delay[1] ?? delay[2]) * SECOND_MS : undefined,
    );
  }
  if (status === undefined) {
    if (/UNAVAILABLE|overloaded|high demand/i.test(text)) {
      return failure('server_error');
    }
    return failure(
      /timed? ?out|timeout|abort/i.test(text) ? 'timeout' : 'network',
    );
  }
  if (status >= 500) return failure('server_error');
  if (status === 408) return failure('timeout');
  if (status === 404) return failure('model_unavailable');
  // Gemini reports a bad key, and a project it won't serve, as HTTP 400.
  if (
    [401, 402, 403].includes(status) ||
    /API_KEY_INVALID|API key (?:not valid|expired)|FAILED_PRECONDITION/i.test(
      text,
    )
  ) {
    return failure('auth');
  }
  if (
    /(?:thinking|instruction|JSON mode).{0,60}not (?:supported|enabled)/i.test(
      text,
    )
  ) {
    return failure('model_unavailable');
  }
  return failure('bad_request');
}

interface GroqCall {
  apiKey: string;
  model: string;
  prompt: string;
  tokens: number;
}

/** Returns a reason instead of a call when Groq can't take the request right now. */
function planGroqCall(
  { request, deps }: Run,
  tokensLeft = groqTokensLeft(deps.config),
): GroqCall | string {
  if (!request.groq) return 'not allowed for this request';
  if (Date.now() < state.groqPausedUntil) {
    return 'paused after an earlier failure';
  }

  const { prompt: buildPrompt, maxOutputTokens } = request.groq;
  const build = (sourceChars: number) =>
    buildPrompt(sourceChars) +
    (request.output === 'array' ? ARRAY_WRAPPER_NOTE : '');
  const countTokens = (prompt: string) =>
    estimateTokens(`${request.systemInstruction ?? ''}${prompt}`);

  // Groq doesn't document whether the output cap counts up front, so assume it does.
  const promptBudget = tokensLeft - maxOutputTokens;
  let prompt = build(Number.MAX_SAFE_INTEGER);
  let sourceChars = Math.floor(
    (promptBudget - countTokens(build(0))) * BYTES_PER_TOKEN,
  );
  while (countTokens(prompt) > promptBudget) {
    if (sourceChars < MIN_SOURCE_CHARS) {
      return "prompt doesn't fit this minute's token budget";
    }
    prompt = build(sourceChars);
    sourceChars = Math.floor(sourceChars * 0.7);
  }
  return {
    apiKey: providerApiKey(deps.config, 'groq'),
    model: readSetting(deps.config, 'GROQ_MODEL') || DEFAULT_GROQ_MODEL,
    prompt,
    tokens: countTokens(prompt) + maxOutputTokens,
  };
}

/** Bytes rather than characters, so Hindi and other non-Latin text isn't underestimated. */
function estimateTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, 'utf8') / BYTES_PER_TOKEN);
}

function groqTokenLimit(config: ConfigReader): number {
  const configured = Number(readSetting(config, 'GROQ_TPM_LIMIT'));
  return configured > 0 ? configured : DEFAULT_GROQ_TPM_LIMIT;
}

/** Groq refills the per-minute allowance continuously. */
function groqTokensLeft(config: ConfigReader): number {
  const limit = groqTokenLimit(config);
  const refilled = ((Date.now() - state.groqTokens.at) / MINUTE_MS) * limit;
  return Math.floor(Math.min(limit, state.groqTokens.left + refilled));
}

async function waitForGroqTokens(run: Run): Promise<void> {
  const limit = groqTokenLimit(run.deps.config);
  // Loops because another request can take the refilled tokens first.
  for (;;) {
    const call = planGroqCall(run, Number.POSITIVE_INFINITY);
    if (typeof call === 'string' || call.tokens > limit) return;
    const missing = call.tokens - groqTokensLeft(run.deps.config);
    const waitMs = Math.ceil((missing / limit) * MINUTE_MS);
    if (waitMs <= 0 || waitMs + GROQ_TIMEOUT_MS > remainingMs(run)) return;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

async function tryGroq(run: Run): Promise<Outcome> {
  if (run.request.groq?.waitForTokens) await waitForGroqTokens(run);
  const call = planGroqCall(run);
  if (typeof call === 'string' || remainingMs(run) < MIN_ATTEMPT_MS) {
    run.failures.push(
      `groq skipped: ${typeof call === 'string' ? call : 'no time left'}`,
    );
    return 'next';
  }

  const result = await attemptGroq(run, call);
  if ('text' in result) return result;
  run.failures.push(describeFailure('groq', result));
  recordGroqFailure(result);
  return result.kind === 'bad_request' ? 'stop' : 'next';
}

async function attemptGroq(
  run: Run,
  call: GroqCall,
): Promise<LlmResult | LlmFailure> {
  const modelUsed = `groq:${call.model}`;
  const startedAtMs = Date.now();
  // Reserved before sending, so parallel requests can't spend the same tokens.
  state.groqTokens = {
    left: groqTokensLeft(run.deps.config) - call.tokens,
    at: startedAtMs,
  };

  let failure: LlmFailure;
  try {
    const { response, body } = await withTimeout(
      run,
      GROQ_TIMEOUT_MS,
      (signal) => callGroq(run.request, call, signal),
    );
    const tokensLeft = response.headers.get('x-ratelimit-remaining-tokens');
    if (tokensLeft && Number.isFinite(Number(tokensLeft))) {
      state.groqTokens = { left: Number(tokensLeft), at: Date.now() };
    }
    if (response.ok) {
      const choice = body?.choices?.[0];
      return await finishAttempt(run, 'groq', modelUsed, startedAtMs, {
        text: choice?.message?.content,
        usage: body?.usage && {
          promptTokenCount: body.usage.prompt_tokens,
          candidatesTokenCount: body.usage.completion_tokens,
        },
        failure:
          choice?.finish_reason === 'length'
            ? { kind: 'bad_output', detail: 'answer was cut off' }
            : undefined,
      });
    }
    failure = classifyGroqError(
      response.status,
      body?.error,
      response.headers.get('retry-after'),
    );
  } catch (err) {
    failure =
      err instanceof AttemptTimeoutError
        ? { kind: err.kind, detail: err.message }
        : { kind: 'network', detail: safeDetail(readError(err).text) };
  }
  await logAttempt(run, modelUsed, startedAtMs, undefined, failure);
  return failure;
}

async function callGroq(
  request: LlmRequest,
  call: GroqCall,
  signal: AbortSignal,
): Promise<{ response: Response; body: any }> {
  const response = await fetch(GROQ_ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${call.apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: call.model,
      messages: [
        ...(request.systemInstruction
          ? [{ role: 'system', content: request.systemInstruction }]
          : []),
        { role: 'user', content: call.prompt },
      ],
      max_completion_tokens: request.groq?.maxOutputTokens,
      ...(request.temperature !== undefined && {
        temperature: request.temperature,
      }),
      ...(request.output !== 'text' && {
        response_format: { type: 'json_object' },
      }),
      ...(call.model.includes('gpt-oss') && {
        reasoning_effort: 'low',
        include_reasoning: false,
      }),
    }),
    signal,
  });
  return { response, body: await response.json().catch(() => null) };
}

/** Never reads error.failed_generation, which repeats the model's whole answer. */
export function classifyGroqError(
  status: number,
  error?: { message?: string; code?: string } | null,
  retryAfter?: string | null,
): LlmFailure {
  const failure = (
    kind: LlmFailureKind,
    retryAfterMs?: number,
  ): LlmFailure => ({
    kind,
    status,
    detail: safeDetail(error?.message || 'no error message'),
    retryAfterMs,
  });
  if (status === 429) {
    const seconds = Number(retryAfter || NaN);
    return failure(
      'rate_limited',
      Number.isFinite(seconds) ? seconds * SECOND_MS : undefined,
    );
  }
  if (status === 401 || status === 403) return failure('auth');
  if (status === 404) return failure('model_unavailable');
  if (status === 413) return failure('too_large');
  if (status >= 498) return failure('server_error');
  return failure(
    error?.code === 'json_validate_failed' ? 'bad_output' : 'bad_request',
  );
}

function recordGroqFailure(failure: LlmFailure): void {
  const pause = (ms: number) => {
    state.groqPausedUntil = Date.now() + ms;
  };
  switch (failure.kind) {
    case 'rate_limited':
      pause(Math.min(failure.retryAfterMs ?? MINUTE_MS, DAY_MS));
      break;
    case 'auth':
    case 'model_unavailable':
      pause(AUTH_COOLDOWN_MS);
      logger.error(
        `Groq refused the API key or model (${failure.detail}). Skipping Groq for ${AUTH_COOLDOWN_MS / MINUTE_MS} minutes.`,
      );
      break;
    case 'server_error':
    case 'timeout':
    case 'network':
      pause(OUTAGE_COOLDOWN_MS);
      break;
  }
}

async function withTimeout<T>(
  run: Run,
  limitMs: number,
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const budgetMs = Math.max(0, remainingMs(run));
  const ms = Math.min(limitMs, budgetMs);
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Rejects before aborting, so the abort error can't win the race.
      reject(
        new AttemptTimeoutError(
          budgetMs < limitMs ? 'deadline' : 'timeout',
          ms,
        ),
      );
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([send(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function finishAttempt(
  run: Run,
  provider: LlmProvider,
  modelUsed: string,
  startedAtMs: number,
  answer: { text?: string | null; usage?: LlmUsage; failure?: LlmFailure },
): Promise<LlmResult | LlmFailure> {
  const checked = answer.failure ?? readAnswer(run.request, answer.text);
  if (typeof checked !== 'string') {
    await logAttempt(run, modelUsed, startedAtMs, answer.usage, checked);
    return checked;
  }
  await logAttempt(run, modelUsed, startedAtMs, answer.usage);
  return {
    text: checked,
    usageMetadata: answer.usage,
    provider,
    modelUsed,
  };
}

function readAnswer(
  request: LlmRequest,
  raw?: string | null,
): string | LlmFailure {
  const bad = (detail: string): LlmFailure => ({ kind: 'bad_output', detail });
  const text = (raw ?? '').trim();
  if (!text) return bad('empty answer');

  if (request.output === 'text') {
    return request.accept && !request.accept(text)
      ? bad(`unusable text (${text.length} chars)`)
      : text;
  }

  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  } catch {
    // The parser's own message can quote the answer.
    return bad(`invalid JSON (${text.length} chars)`);
  }
  if (request.output === 'array' && !Array.isArray(value)) {
    value = Object.values(value ?? {}).find(Array.isArray);
  }
  const isExpectedType =
    request.output === 'array'
      ? Array.isArray(value)
      : typeof value === 'object' && value !== null && !Array.isArray(value);
  if (!isExpectedType) return bad(`not a JSON ${request.output}`);
  if (request.accept && !request.accept(value)) {
    return bad('required fields are missing');
  }
  return JSON.stringify(value);
}

async function logAttempt(
  run: Run,
  modelUsed: string,
  startedAtMs: number,
  usage?: LlmUsage,
  failure?: LlmFailure,
): Promise<void> {
  await run.deps.aiCost?.logGeminiCall({
    orgId: run.request.orgId,
    agentName: run.request.agentName,
    modelUsed,
    startedAtMs,
    response: usage && { usageMetadata: usage },
    error: failure && new Error(describeFailure(modelUsed, failure)),
  });
}

/** The status can be a field, or only appear in the message as JSON or plain text. */
function readError(err: unknown): { status?: number; text: string } {
  const { status, code, message } = (err ?? {}) as Record<string, unknown>;
  const text = String(message ?? err);
  const fromField = [status, code]
    .map(Number)
    .find((value) => value >= 400 && value < 600);
  const fromText = text.match(/"code":\s*([45]\d\d)\b|\b([45]\d\d)\b/);
  return {
    status:
      fromField ?? (fromText ? Number(fromText[1] ?? fromText[2]) : undefined),
    text,
  };
}

function safeDetail(text: string): string {
  let message = text;
  try {
    message = JSON.parse(text)?.error?.message ?? text;
  } catch {
    // Already plain text.
  }
  return String(message)
    .replace(/\b(?:AIza|AQ\.|gsk_|sk-)[\w.-]{6,}/g, '***')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}
