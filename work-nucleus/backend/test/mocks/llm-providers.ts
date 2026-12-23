import { inspect } from 'util';
import { Logger } from '@nestjs/common';
import { sharedGeminiLimiter } from '../../src/common/ai/gemini-rate-limiter';
import { resetLlmTransportForTests } from '../../src/common/ai/llm-transport.util';

/**
 * Fake Gemini and Groq for service specs. Both have a key and are down until a test gives them an answer.
 * Each spec mocks '@google/genai' itself, because jest.mock only applies to the file that calls it.
 */
export function mockLlmProviders(generateContent: jest.Mock) {
  const originalFetch = global.fetch;
  const fetch = jest.fn();
  const logGeminiCall = jest.fn();
  let settings: Record<string, string>;
  let logs: string[];

  beforeEach(() => {
    resetLlmTransportForTests();
    sharedGeminiLimiter.resetForTests();
    settings = { GEMINI_API_KEY: 'gemini-key', GROQ_API_KEY: 'groq-key' };
    generateContent.mockReset().mockRejectedValue(new Error('503'));
    fetch
      .mockReset()
      .mockImplementation(async () => new Response('{}', { status: 503 }));
    global.fetch = fetch;
    logGeminiCall.mockReset();
    logs = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      jest
        .spyOn(Logger.prototype, level)
        .mockImplementation((message: unknown) => {
          logs.push(String(message));
        });
    }
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  return {
    config: {
      get: (key: string, fallback?: unknown) => settings[key] ?? fallback,
    } as any,
    aiCost: { logGeminiCall } as any,
    configure: (changes: Record<string, string>) => {
      settings = { ...settings, ...changes };
    },
    removeKeys: () => {
      settings = {};
    },
    geminiReplies: (answer: unknown) =>
      generateContent.mockResolvedValue({ text: JSON.stringify(answer) }),
    groqReplies: (answer: unknown) =>
      fetch.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify(answer) } }],
            }),
          ),
      ),
    geminiModels: () =>
      generateContent.mock.calls.map(([request]) => request.model),
    geminiPrompt: (): string =>
      generateContent.mock.calls[0][0].contents[0].parts[0].text,
    groqCalls: () => fetch.mock.calls.length,
    /** Everything Groq was sent, system message included. */
    groqPrompt: (): string =>
      JSON.parse(fetch.mock.calls[0][1].body)
        .messages.map((message: { content: string }) => message.content)
        .join('\n'),
    costRows: () => logGeminiCall.mock.calls.map(([row]) => row),
    /** The app log and the AI cost log. Neither may repeat answers or personal data. */
    logged: () =>
      [...logs, inspect(logGeminiCall.mock.calls, { depth: 6 })].join('\n'),
  };
}
