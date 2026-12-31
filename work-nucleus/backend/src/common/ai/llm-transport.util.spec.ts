const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

const mockRateLimit = jest.fn();
jest.mock('./gemini-rate-limiter', () => ({
  ...jest.requireActual('./gemini-rate-limiter'),
  withGeminiRateLimit: (fn: () => Promise<unknown>, options: unknown) =>
    mockRateLimit(fn, options),
}));

import { Logger } from '@nestjs/common';
import {
  AUTH_COOLDOWN_MS,
  dailyCallsPerCompany,
  generateWithFailover,
  LlmRequest,
  LlmUnavailableError,
  msUntilGeminiQuotaReset,
  OUTAGE_COOLDOWN_MS,
  parseProviderOrder,
  resetLlmTransportForTests,
  resolveGeminiModels,
} from './llm-transport.util';

const GEMINI_KEY = 'AIzaFakeGeminiKey1234567890';
const GROQ_KEY = 'gsk_fakeGroqKey1234567890';
const FAST = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

const config = (settings: Record<string, string> = {}) => {
  const values: Record<string, string> = {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
    ...settings,
  };
  return { get: (key: string) => values[key] } as any;
};

const geminiError = (
  code: number,
  status: string,
  message = 'failed',
  details: unknown[] = [],
) =>
  Object.assign(
    new Error(JSON.stringify({ error: { code, message, status, details } })),
    {
      status: code,
    },
  );
const perMinuteQuota = (delay = '20s') =>
  geminiError(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded', [
    {
      violations: [
        { quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' },
      ],
    },
    { retryDelay: delay },
  ]);
const dailyQuota = () =>
  geminiError(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded', [
    {
      violations: [
        { quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' },
      ],
    },
    { retryDelay: '20s' },
  ]);
const badKey = () =>
  geminiError(
    400,
    'INVALID_ARGUMENT',
    'API key not valid. Please pass a valid API key.',
    [{ reason: 'API_KEY_INVALID' }],
  );
const overloaded = () =>
  geminiError(503, 'UNAVAILABLE', 'The model is overloaded.');

const geminiAnswer = (text: string, extra: Record<string, unknown> = {}) => ({
  text,
  usageMetadata: {
    promptTokenCount: 900,
    candidatesTokenCount: 120,
    thoughtsTokenCount: 30,
  },
  candidates: [{ finishReason: 'STOP' }],
  ...extra,
});

const mockFetch = jest.fn();
const groqReply = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) => ({
  ok: status < 400,
  status,
  headers: new Headers(headers),
  json: async () => body,
});
const groqAnswer = (content: string, finishReason = 'stop', headers = {}) =>
  groqReply(
    200,
    {
      choices: [{ message: { content }, finish_reason: finishReason }],
      usage: { prompt_tokens: 800, completion_tokens: 200 },
    },
    headers,
  );
const groqError = (status: number, error: object = {}, headers = {}) =>
  groqReply(status, { error: { message: 'groq failed', ...error } }, headers);

const baseRequest: LlmRequest = {
  agentName: 'test.agent',
  orgId: 'org-1',
  prompt: 'Return JSON with a score.',
  output: 'object',
  accept: (value) => typeof value.score === 'number',
  models: ['fast'],
  timeoutMs: 5_000,
  deadlineMs: 15_000,
  groq: {
    prompt: (maxSourceChars) =>
      `Return JSON with a score.\n${'r'.repeat(50).slice(0, maxSourceChars)}`,
    maxOutputTokens: 500,
  },
};
const geminiOnly: LlmRequest = { ...baseRequest, groq: undefined };

const run = (
  request: LlmRequest = baseRequest,
  settings: Record<string, string> = {},
  aiCost?: any,
) => generateWithFailover(request, { config: config(settings), aiCost });
const modelsCalled = () =>
  mockGenerateContent.mock.calls.map(([args]) => args.model);
const groqBody = (call = 0) => JSON.parse(mockFetch.mock.calls[call][1].body);

describe('llm-transport', () => {
  const originalFetch = global.fetch;
  let logged: string[];

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-23T18:00:00Z') });
    resetLlmTransportForTests();
    mockGenerateContent.mockReset();
    mockFetch.mockReset().mockResolvedValue(groqAnswer('{"score":70}'));
    mockRateLimit.mockReset().mockImplementation((fn) => fn());
    global.fetch = mockFetch as any;
    logged = [];
    for (const level of ['warn', 'error'] as const) {
      jest
        .spyOn(Logger.prototype, level)
        .mockImplementation(
          (message: unknown) => void logged.push(String(message)),
        );
    }
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe('settings', () => {
    it.each([
      [undefined, ['gemini', 'groq'], []],
      ['', ['gemini', 'groq'], []],
      ['gemini', ['gemini'], []],
      [' Groq , GEMINI ', ['groq', 'gemini'], []],
      ['gemini,openai', ['gemini'], ['openai']],
      ['grok', ['gemini'], ['grok']],
    ])('reads AI_PROVIDER_ORDER %p', (raw, providers, unknown) => {
      expect(parseProviderOrder(raw)).toEqual({ providers, unknown });
    });

    it('takes model IDs from the environment and keeps GEMINI_MODEL where the caller puts it', () => {
      expect(resolveGeminiModels(config(), ['fast', 'override'])).toEqual(FAST);
      expect(resolveGeminiModels(config(), ['override', 'heavy'])).toEqual([
        'gemini-3.8-flash',
        'gemini-3.1-flash-lite',
      ]);
      const custom = config({
        GEMINI_MODEL: 'my-model',
        GEMINI_FAST_MODELS: 'fast-a, fast-b',
        GEMINI_HEAVY_MODELS: 'heavy-a',
      });
      expect(resolveGeminiModels(custom, ['fast', 'override'])).toEqual([
        'fast-a',
        'fast-b',
        'my-model',
      ]);
      expect(resolveGeminiModels(custom, ['override', 'heavy'])).toEqual([
        'my-model',
        'heavy-a',
      ]);
    });
  });

  describe('Gemini', () => {
    it('answers on the first model with normalized usage, one cost row and no Groq request', async () => {
      const aiCost = { logGeminiCall: jest.fn() };
      mockGenerateContent.mockResolvedValue(
        geminiAnswer('```json\n{"score":88}\n```'),
      );

      await expect(run(baseRequest, {}, aiCost)).resolves.toEqual({
        text: '{"score":88}',
        usageMetadata: {
          promptTokenCount: 900,
          candidatesTokenCount: 120,
          thoughtsTokenCount: 30,
        },
        provider: 'gemini',
        modelUsed: FAST[0],
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(aiCost.logGeminiCall).toHaveBeenCalledTimes(1);
      expect(aiCost.logGeminiCall).toHaveBeenCalledWith(
        expect.objectContaining({
          orgId: 'org-1',
          agentName: 'test.agent',
          modelUsed: FAST[0],
          error: undefined,
        }),
      );
      expect(logged).toEqual([]);
    });

    it('sends the file before the prompt and leaves room for thinking on top of the output cap', async () => {
      mockGenerateContent.mockResolvedValue(geminiAnswer('{"score":1}'));
      const file = { mimeType: 'application/pdf', data: 'JVBERi0=' };
      await run({
        ...geminiOnly,
        models: ['heavy'],
        file,
        systemInstruction: 'sys',
        temperature: 0.2,
        maxOutputTokens: 2_048,
      });

      const [args] = mockGenerateContent.mock.calls[0];
      expect(args.contents[0].parts).toEqual([
        { inlineData: file },
        { text: baseRequest.prompt },
      ]);
      expect(args.config).toMatchObject({
        systemInstruction: 'sys',
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 2_048 + 8_192,
        thinkingConfig: { thinkingLevel: 'LOW' },
      });
    });

    it('sends no thinking level to Flash-Lite or older models', async () => {
      mockGenerateContent.mockResolvedValue(geminiAnswer('{"score":1}'));
      await run({ ...geminiOnly, models: ['fast'] });
      await run(
        { ...geminiOnly, models: ['override'] },
        { GEMINI_MODEL: 'gemini-2.5-flash' },
      );
      await run(
        { ...geminiOnly, models: ['override'] },
        { GEMINI_MODEL: 'gemini-flash-lite-latest' },
      );
      await run(
        { ...geminiOnly, models: ['override'] },
        { GEMINI_MODEL: 'gemini-flash-latest' },
      );
      expect(
        mockGenerateContent.mock.calls.map(([args]) =>
          Boolean(args.config.thinkingConfig),
        ),
      ).toEqual([false, false, false, true]);
    });
  });

  describe('failover from Gemini', () => {
    it.each([
      ['per-minute 429', perMinuteQuota],
      ['daily 429', dailyQuota],
      ['500', () => geminiError(500, 'INTERNAL')],
      ['502', () => geminiError(502, 'BAD_GATEWAY')],
      ['503', overloaded],
      ['504', () => geminiError(504, 'DEADLINE_EXCEEDED')],
      ['503 as plain text', () => new Error('503 Service Unavailable')],
    ])(
      '%s: tries the next Gemini model, then Groq',
      async (_name, makeError) => {
        mockGenerateContent.mockImplementation(async () => {
          throw makeError();
        });
        const result = await run();
        expect(modelsCalled()).toEqual(FAST);
        expect(result).toMatchObject({
          provider: 'groq',
          modelUsed: 'groq:openai/gpt-oss-120b',
          text: '{"score":70}',
        });
        expect(result.usageMetadata).toEqual({
          promptTokenCount: 800,
          candidatesTokenCount: 200,
        });
      },
    );

    it('does not reach Groq when the second Gemini model answers', async () => {
      mockGenerateContent
        .mockRejectedValueOnce(overloaded())
        .mockResolvedValueOnce(geminiAnswer('{"score":60}'));
      await expect(run()).resolves.toMatchObject({
        provider: 'gemini',
        modelUsed: FAST[1],
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it.each([
      ['400 API_KEY_INVALID', badKey],
      [
        '400 FAILED_PRECONDITION',
        () => geminiError(400, 'FAILED_PRECONDITION', 'Please enable billing'),
      ],
      ['401', () => geminiError(401, 'UNAUTHENTICATED')],
      ['402', () => geminiError(402, 'PAYMENT_REQUIRED')],
      ['403', () => geminiError(403, 'PERMISSION_DENIED')],
    ])(
      '%s: goes straight to Groq and skips Gemini for 15 minutes',
      async (_name, makeError) => {
        mockGenerateContent
          .mockRejectedValueOnce(makeError())
          .mockResolvedValue(geminiAnswer('{"score":90}'));
        await expect(run()).resolves.toMatchObject({ provider: 'groq' });
        expect(mockGenerateContent).toHaveBeenCalledTimes(1);

        jest.advanceTimersByTime(AUTH_COOLDOWN_MS - 1);
        await expect(run()).resolves.toMatchObject({ provider: 'groq' });
        expect(mockGenerateContent).toHaveBeenCalledTimes(1);

        jest.advanceTimersByTime(1);
        await expect(run()).resolves.toMatchObject({ provider: 'gemini' });
      },
    );

    it('404: moves past missing models without using up an attempt, and rechecks them after an hour', async () => {
      const settings = {
        GEMINI_FAST_MODELS: 'gone-1,gone-2,gone-3',
        GEMINI_MODEL: 'works',
      };
      const request: LlmRequest = {
        ...baseRequest,
        models: ['fast', 'override'],
      };
      mockGenerateContent.mockImplementation(async ({ model }) => {
        if (model !== 'works')
          throw geminiError(404, 'NOT_FOUND', `${model} is not found`);
        return geminiAnswer('{"score":50}');
      });
      await expect(run(request, settings)).resolves.toMatchObject({
        modelUsed: 'works',
      });
      expect(modelsCalled()).toEqual(['gone-1', 'gone-2', 'gone-3', 'works']);

      mockGenerateContent.mockClear();
      await run(request, settings);
      expect(modelsCalled()).toEqual(['works']);

      jest.advanceTimersByTime(60 * 60 * 1000);
      mockGenerateContent.mockClear();
      await run(request, settings);
      expect(modelsCalled()[0]).toBe('gone-1');
    });

    it.each([
      [
        'a prompt error',
        () =>
          Promise.reject(
            geminiError(
              400,
              'INVALID_ARGUMENT',
              'Request contains an invalid argument.',
            ),
          ),
      ],
      [
        'a blocked prompt',
        () =>
          Promise.resolve({
            promptFeedback: { blockReason: 'PROHIBITED_CONTENT' },
          }),
      ],
      [
        'a blocked answer',
        () =>
          Promise.resolve(
            geminiAnswer('', { candidates: [{ finishReason: 'SAFETY' }] }),
          ),
      ],
    ])('never fails over on %s', async (_name, respond) => {
      mockGenerateContent.mockImplementation(respond);
      await expect(run()).rejects.toBeInstanceOf(LlmUnavailableError);
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('treats a setting the model does not support as a wrong model, not a bad prompt', async () => {
      mockGenerateContent
        .mockRejectedValueOnce(
          geminiError(
            400,
            'INVALID_ARGUMENT',
            'Thinking level is not supported for this model.',
          ),
        )
        .mockResolvedValueOnce(geminiAnswer('{"score":40}'));
      await expect(run()).resolves.toMatchObject({ modelUsed: FAST[1] });
    });

    it('cancels a slow request and gives Groq the time that is left', async () => {
      mockGenerateContent.mockReturnValue(new Promise(() => undefined));
      const pending = run();
      await jest.advanceTimersByTimeAsync(4_999);
      const { abortSignal } = mockGenerateContent.mock.calls[0][0].config;
      expect(abortSignal.aborted).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toMatchObject({ provider: 'groq' });
      expect(abortSignal.aborted).toBe(true);
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    });

    it('goes to Groq on a network error or a full Gemini queue', async () => {
      mockGenerateContent.mockRejectedValueOnce(
        new Error('exception TypeError: fetch failed sending request'),
      );
      await expect(run()).resolves.toMatchObject({ provider: 'groq' });
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);

      const aiCost = { logGeminiCall: jest.fn() };
      mockRateLimit.mockRejectedValueOnce(
        new Error('Gemini rate-limiter queue wait exceeded timeout'),
      );
      await expect(run(baseRequest, {}, aiCost)).resolves.toMatchObject({
        provider: 'groq',
      });
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      expect(aiCost.logGeminiCall).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['an empty answer', geminiAnswer('')],
      [
        'a cut-off answer',
        geminiAnswer('{"score":1}', {
          candidates: [{ finishReason: 'MAX_TOKENS' }],
        }),
      ],
      ['invalid JSON', geminiAnswer('{"score": 8')],
      ['the wrong JSON type', geminiAnswer('[1, 2]')],
      ['a missing required field', geminiAnswer('{"summary":"ok"}')],
    ])('gives Groq one try after %s', async (_name, answer) => {
      mockGenerateContent.mockResolvedValue(answer);
      await expect(run()).resolves.toMatchObject({ provider: 'groq' });
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('skips Gemini for a minute after three failures in a row, then tries it again', async () => {
      mockGenerateContent.mockRejectedValue(overloaded());
      await run();
      expect(mockGenerateContent).toHaveBeenCalledTimes(2);
      await run();
      expect(mockGenerateContent).toHaveBeenCalledTimes(4);
      await run();
      expect(mockGenerateContent).toHaveBeenCalledTimes(4);

      jest.advanceTimersByTime(OUTAGE_COOLDOWN_MS);
      mockGenerateContent.mockResolvedValue(geminiAnswer('{"score":77}'));
      await expect(run()).resolves.toMatchObject({ provider: 'gemini' });
    });

    it("does not count a call cut short by the caller's own budget as an outage", async () => {
      mockGenerateContent.mockReturnValue(new Promise(() => undefined));
      for (let i = 0; i < 4; i++) {
        const pending = run({ ...geminiOnly, deadlineMs: 2_000 }).catch(
          (err) => err,
        );
        await jest.advanceTimersByTimeAsync(2_000);
        expect(await pending).toBeInstanceOf(LlmUnavailableError);
      }
      mockGenerateContent.mockResolvedValue(geminiAnswer('{"score":66}'));
      await expect(run()).resolves.toMatchObject({ provider: 'gemini' });
    });
  });

  describe('Gemini-only requests', () => {
    it('tries every model, even during an outage pause, and never calls Groq', async () => {
      const request: LlmRequest = {
        ...geminiOnly,
        models: ['override', 'fast', 'heavy'],
      };
      mockGenerateContent.mockRejectedValue(overloaded());
      for (let i = 0; i < 2; i++) {
        mockGenerateContent.mockClear();
        await expect(
          run(request, { GEMINI_MODEL: 'my-model' }),
        ).rejects.toThrow(/my-model server_error 503/);
        expect(modelsCalled()).toEqual([
          'my-model',
          ...FAST,
          'gemini-3.8-flash',
        ]);
      }
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('stops after two bad answers', async () => {
      mockGenerateContent.mockResolvedValue(geminiAnswer('not json'));
      await expect(
        run({ ...geminiOnly, models: ['fast', 'heavy'] }),
      ).rejects.toThrow(/invalid JSON/);
      expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    });

    it('waits out a short rate-limit pause when no other model is free', async () => {
      const request: LlmRequest = {
        ...geminiOnly,
        models: ['override'],
        deadlineMs: 60_000,
      };
      const settings = { GEMINI_MODEL: 'only-model' };
      mockGenerateContent
        .mockRejectedValueOnce(perMinuteQuota('12s'))
        .mockResolvedValue(geminiAnswer('{"score":55}'));
      await expect(run(request, settings)).rejects.toThrow(/rate_limited 429/);

      const pending = run(request, settings);
      await jest.advanceTimersByTimeAsync(11_999);
      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toMatchObject({ modelUsed: 'only-model' });
    });

    it('prefers a free model over a paused one, and skips a model whose daily quota is gone', async () => {
      mockGenerateContent
        .mockRejectedValueOnce(dailyQuota())
        .mockResolvedValue(geminiAnswer('{"score":55}'));
      await run(geminiOnly);
      mockGenerateContent.mockClear();
      await run(geminiOnly);
      expect(modelsCalled()).toEqual([FAST[1]]);

      jest.advanceTimersByTime(60 * 60 * 1000);
      mockGenerateContent.mockClear();
      await run(geminiOnly);
      expect(modelsCalled()).toEqual([FAST[0]]);
    });

    it('stops at the overall deadline', async () => {
      mockGenerateContent.mockReturnValue(new Promise(() => undefined));
      const pending = run({
        ...geminiOnly,
        models: ['fast', 'heavy'],
        deadlineMs: 8_000,
      }).catch((err) => err);
      await jest.advanceTimersByTimeAsync(8_000);
      expect(await pending).toBeInstanceOf(LlmUnavailableError);
      expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    });
  });

  describe('Groq', () => {
    beforeEach(() => mockGenerateContent.mockRejectedValue(badKey()));

    it.each([
      ['without a key', baseRequest, { GROQ_API_KEY: '' }],
      [
        'with AI_PROVIDER_ORDER=gemini',
        baseRequest,
        { AI_PROVIDER_ORDER: 'gemini' },
      ],
      ['for a Gemini-only request', geminiOnly, {}],
    ])('is never called %s', async (_name, request, settings) => {
      await expect(
        run(request, settings as Record<string, string>),
      ).rejects.toBeInstanceOf(LlmUnavailableError);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('sends a JSON-mode request with the key only in the header', async () => {
      await run({ ...baseRequest, systemInstruction: 'sys', temperature: 0.1 });
      const [url, init] = mockFetch.mock.calls[0];
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(init.headers.authorization).toBe(`Bearer ${GROQ_KEY}`);
      expect(init.body).not.toContain(GROQ_KEY);
      expect(groqBody()).toEqual({
        model: 'openai/gpt-oss-120b',
        messages: [
          { role: 'system', content: 'sys' },
          {
            role: 'user',
            content: expect.stringContaining('Return JSON with a score.'),
          },
        ],
        max_completion_tokens: 500,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        reasoning_effort: 'low',
        include_reasoning: false,
      });
    });

    it('sends reasoning settings only to gpt-oss models', async () => {
      await run(baseRequest, { GROQ_MODEL: 'qwen/other' });
      expect(groqBody()).toMatchObject({ model: 'qwen/other' });
      expect(groqBody()).not.toHaveProperty('reasoning_effort');
    });

    it('works on its own and can come first', async () => {
      await expect(
        run(baseRequest, { GEMINI_API_KEY: '' }),
      ).resolves.toMatchObject({ provider: 'groq' });

      resetLlmTransportForTests();
      mockGenerateContent
        .mockReset()
        .mockResolvedValue(geminiAnswer('{"score":11}'));
      mockFetch.mockResolvedValue(groqError(503));
      await expect(
        run(baseRequest, { AI_PROVIDER_ORDER: 'groq,gemini' }),
      ).resolves.toMatchObject({ provider: 'gemini' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('asks for a wrapped list and unwraps it again', async () => {
      mockFetch.mockResolvedValue(groqAnswer('{"items":[{"q":1},{"q":2}]}'));
      const result = await run({
        ...baseRequest,
        output: 'array',
        accept: (list) => list.length > 0,
      });
      expect(JSON.parse(result.text)).toEqual([{ q: 1 }, { q: 2 }]);
      expect(groqBody().messages[0].content).toContain('{"items": [...]}');
    });

    it('shortens only the source text to fit the token budget', async () => {
      const request: LlmRequest = {
        ...baseRequest,
        groq: {
          prompt: (max) =>
            `RULES-START ${'i'.repeat(3_000)} RULES-END\n${'r'.repeat(80_000).slice(0, max)}`,
          maxOutputTokens: 1_000,
        },
      };
      await run(request);
      const prompt: string = groqBody().messages[0].content;
      expect(prompt).toContain('RULES-END');
      expect(prompt.length).toBeGreaterThan(20_000);
      expect(prompt.length / 3.5).toBeLessThanOrEqual(7_000);
    });

    it('counts non-Latin text by bytes, so it still fits', async () => {
      await run({
        ...baseRequest,
        groq: {
          prompt: (max) => `Return JSON.\n${'अ'.repeat(80_000).slice(0, max)}`,
          maxOutputTokens: 1_000,
        },
      });
      const prompt: string = groqBody().messages[0].content;
      expect(Buffer.byteLength(prompt) / 3.5).toBeLessThanOrEqual(7_000);
    });

    it('sends nothing when too little of the source text would fit', async () => {
      await expect(
        run({
          ...baseRequest,
          groq: {
            prompt: (max) =>
              'i'.repeat(23_000) + 'r'.repeat(20_000).slice(0, max),
            maxOutputTokens: 1_000,
          },
        }),
      ).rejects.toThrow(/groq skipped: prompt doesn't fit/);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('still sends a short prompt when little of the minute is left', async () => {
      const usesMost: LlmRequest = {
        ...baseRequest,
        groq: { prompt: () => 'x'.repeat(24_000), maxOutputTokens: 500 },
      };
      await run(usesMost);
      await expect(run()).resolves.toMatchObject({ provider: 'groq' });
      await expect(run(usesMost)).rejects.toThrow(/doesn't fit/);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("tracks the minute's tokens, trusts Groq's own count, and refills over time", async () => {
      const big: LlmRequest = {
        ...baseRequest,
        groq: {
          prompt: (max) => 'r'.repeat(80_000).slice(0, max),
          maxOutputTokens: 1_000,
        },
      };
      await run(big);
      await expect(run(big)).rejects.toThrow(/doesn't fit/);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(60_000);
      mockFetch.mockResolvedValue(
        groqAnswer('{"score":70}', 'stop', {
          'x-ratelimit-remaining-tokens': '7900',
        }),
      );
      await run(big);
      await run(big);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('asks Groq alone when the request names no Gemini model', async () => {
      await expect(run({ ...baseRequest, models: [] })).resolves.toMatchObject({
        provider: 'groq',
      });
      expect(mockGenerateContent).not.toHaveBeenCalled();
    });

    // Two of these need 6.4 seconds of refill between them.
    const patient = (deadlineMs: number): LlmRequest => ({
      ...baseRequest,
      models: [],
      deadlineMs,
      groq: {
        prompt: () => 'r'.repeat(12_000),
        maxOutputTokens: 1_000,
        waitForTokens: true,
      },
    });

    it('waits for the tokens to refill when asked to', async () => {
      await run(patient(20_000));
      const pending = run(patient(20_000));
      await jest.advanceTimersByTimeAsync(6_000);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1_000);
      await expect(pending).resolves.toMatchObject({ provider: 'groq' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('does not wait when the wait and a full attempt would miss the deadline', async () => {
      await run(patient(20_000));
      const startedAt = Date.now();
      await expect(run(patient(16_000))).rejects.toThrow(/doesn't fit/);
      expect(Date.now()).toBe(startedAt);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      [
        '429 with retry-after',
        groqError(429, {}, { 'retry-after': '120' }),
        120_000,
      ],
      ['429 without retry-after', groqError(429), 60_000],
      ['401', groqError(401, { code: 'invalid_api_key' }), AUTH_COOLDOWN_MS],
      ['403', groqError(403), AUTH_COOLDOWN_MS],
      ['a retired model', groqError(404), AUTH_COOLDOWN_MS],
      ['503', groqError(503), OUTAGE_COOLDOWN_MS],
    ])('pauses after %s', async (_name, reply, pauseMs) => {
      mockFetch.mockResolvedValueOnce(reply);
      await expect(run()).rejects.toBeInstanceOf(LlmUnavailableError);

      jest.advanceTimersByTime(pauseMs - 1);
      await expect(run()).rejects.toThrow(/groq skipped: paused/);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(1);
      await expect(run()).resolves.toMatchObject({ provider: 'groq' });
    });

    it.each([
      ['400', groqError(400)],
      ['413', groqError(413)],
      ['422', groqError(422)],
      [
        'invalid JSON from the model',
        groqError(400, { code: 'json_validate_failed' }),
      ],
      ['a cut-off answer', groqAnswer('{"score":1}', 'length')],
    ])('does not pause after %s', async (_name, reply) => {
      mockFetch.mockResolvedValueOnce(reply);
      await expect(run()).rejects.toBeInstanceOf(LlmUnavailableError);
      await expect(run()).resolves.toMatchObject({ provider: 'groq' });
    });

    it('cancels a slow request', async () => {
      mockFetch.mockReturnValue(new Promise(() => undefined));
      const pending = run().catch((err) => err);
      await jest.advanceTimersByTimeAsync(10_000);
      expect((await pending).message).toMatch(/groq timeout/);
      expect(mockFetch.mock.calls[0][1].signal.aborted).toBe(true);
    });
  });

  describe("a company's daily limit", () => {
    const costs = (used: number | Error) => ({
      logGeminiCall: jest.fn(),
      countCallsToday: jest.fn(async () => {
        if (used instanceof Error) throw used;
        return used;
      }),
    });
    beforeEach(() => mockGenerateContent.mockResolvedValue(geminiAnswer('{"score":70}')));

    it('stops at the limit without calling a provider, and says so once a day', async () => {
      const settings = { AI_DAILY_CALLS_PER_COMPANY: '5' };
      await expect(run(baseRequest, settings, costs(4))).resolves.toBeDefined();
      mockGenerateContent.mockClear();

      for (let i = 0; i < 3; i++) {
        await expect(run(baseRequest, settings, costs(5))).rejects.toBeInstanceOf(LlmUnavailableError);
      }
      expect(mockGenerateContent).not.toHaveBeenCalled();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(logged).toEqual([expect.stringContaining('org-1 has used its 5 AI calls')]);

      jest.setSystemTime(new Date('2026-12-24T00:00:01Z'));
      await expect(run(baseRequest, settings, costs(5))).rejects.toThrow();
      expect(logged).toHaveLength(2);
    });

    it('allows 1000 a day by default, and 0 turns the limit off', () => {
      const limit = (value?: string) =>
        dailyCallsPerCompany(config(value === undefined ? {} : { AI_DAILY_CALLS_PER_COMPANY: value }));
      expect([limit(), limit(''), limit('lots'), limit('-1'), limit('2.5')]).toEqual(Array(5).fill(1000));
      expect([limit('0'), limit('250')]).toEqual([0, 250]);
    });

    it('never blocks when it is off, when nobody is asking, or when counting fails', async () => {
      const off = costs(1_000_000);
      await expect(run(baseRequest, { AI_DAILY_CALLS_PER_COMPANY: '0' }, off)).resolves.toBeDefined();
      expect(off.countCallsToday).not.toHaveBeenCalled();
      await expect(run({ ...baseRequest, orgId: undefined }, {}, costs(1_000_000))).resolves.toBeDefined();
      await expect(run(baseRequest, {}, costs(new Error('database is busy')))).resolves.toBeDefined();
      await expect(run(baseRequest, {}, { logGeminiCall: jest.fn() })).resolves.toBeDefined();
    });
  });

  it('writes one cost row per attempt and names the Groq model', async () => {
    const aiCost = { logGeminiCall: jest.fn() };
    mockGenerateContent
      .mockRejectedValueOnce(overloaded())
      .mockResolvedValueOnce(geminiAnswer('oops'));
    await run(baseRequest, {}, aiCost);
    expect(
      aiCost.logGeminiCall.mock.calls.map(([row]) => [
        row.modelUsed,
        Boolean(row.error),
        Boolean(row.response),
      ]),
    ).toEqual([
      [FAST[0], true, false],
      [FAST[1], true, true],
      ['groq:openai/gpt-oss-120b', false, true],
    ]);
  });

  it('keeps prompts, answers and keys out of logs, errors and cost rows', async () => {
    const aiCost = { logGeminiCall: jest.fn() };
    const secret = 'priya.nair@example.com';
    mockGenerateContent
      .mockResolvedValueOnce(geminiAnswer(`{"email":"${secret}"`))
      .mockRejectedValueOnce(
        geminiError(
          403,
          'PERMISSION_DENIED',
          `API key ${GEMINI_KEY} was reported as leaked.`,
        ),
      );
    mockFetch.mockResolvedValue(
      groqError(400, {
        code: 'json_validate_failed',
        message: `bad ${GROQ_KEY}`,
        failed_generation: secret,
      }),
    );
    const request: LlmRequest = {
      ...baseRequest,
      prompt: `Resume of ${secret}`,
      groq: { prompt: () => `Resume of ${secret}`, maxOutputTokens: 500 },
    };
    const errors = [
      await run(request, {}, aiCost).catch((e) => e),
      await run(request, {}, aiCost).catch((e) => e),
    ];

    const everything = [
      ...logged,
      ...errors.map((e) => `${e.message} ${e.stack}`),
      ...aiCost.logGeminiCall.mock.calls.map(
        ([row]) => `${JSON.stringify(row)} ${row.error?.message}`,
      ),
    ].join('\n');
    expect(everything).toContain('invalid JSON');
    expect(everything).toContain('***');
    for (const leaked of [secret, GEMINI_KEY, GROQ_KEY]) {
      expect(everything).not.toContain(leaked);
    }
  });

  it('finds the next midnight in Pacific time, in winter and summer', () => {
    const hour = 60 * 60 * 1000;
    expect(msUntilGeminiQuotaReset(new Date('2026-12-23T07:00:00Z'))).toBe(
      hour,
    );
    expect(msUntilGeminiQuotaReset(new Date('2026-07-01T06:30:00Z'))).toBe(
      hour / 2,
    );
    expect(msUntilGeminiQuotaReset(new Date('2026-12-23T08:00:00Z'))).toBe(
      24 * hour,
    );
  });
});
