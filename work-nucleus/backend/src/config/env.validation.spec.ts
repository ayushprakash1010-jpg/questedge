import { Logger } from '@nestjs/common';
import { validateEnvironment } from './env.validation';

describe('validateEnvironment warnings', () => {
  const originalEnv = process.env;
  let warnings: string[];

  const warnFor = (settings: Record<string, string>) => {
    process.env = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://db',
      AUTH0_DOMAIN: 'tenant.auth0.com',
      AUTH0_AUDIENCE: 'https://api.example.com',
      FRONTEND_URL: 'https://app.example.com',
      SUPPORT_ADMIN_EMAILS: 'admin@example.com',
      RESEND_API_KEY: 'resend',
      PROXY_SHARED_SECRET: 'shared-secret',
      ...settings,
    };
    validateEnvironment();
    return warnings;
  };

  beforeEach(() => {
    warnings = [];
    jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(
        (message: unknown) => void warnings.push(String(message)),
      );
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it.each([
    ['both keys are set', { GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' }],
    [
      'Groq is switched off on purpose',
      { GEMINI_API_KEY: 'g', AI_PROVIDER_ORDER: 'gemini' },
    ],
  ])('stays quiet when %s', (_name, settings) => {
    expect(warnFor(settings as Record<string, string>)).toEqual([]);
  });

  it.each([
    ['no provider', {}, 'No AI provider is set up'],
    [
      'no provider left in the order',
      { GROQ_API_KEY: 'q', AI_PROVIDER_ORDER: 'gemini' },
      'No AI provider is set up',
    ],
    [
      'no Gemini key',
      { GEMINI_API_KEY: ' ', GROQ_API_KEY: 'q' },
      'Gemini is not set up',
    ],
    ['no backup key', { GEMINI_API_KEY: 'g' }, 'GROQ_API_KEY is not set'],
  ])('warns once about %s', (_name, settings, message) => {
    expect(warnFor(settings as Record<string, string>)).toEqual([
      expect.stringContaining(message),
    ]);
  });

  it('starts with a leftover BGV_GEMINI_MODEL and says it is ignored', () => {
    expect(
      warnFor({
        GEMINI_API_KEY: 'g',
        GROQ_API_KEY: 'q',
        BGV_GEMINI_MODEL: 'gemini-2.5-flash',
      }),
    ).toEqual([expect.stringContaining('BGV_GEMINI_MODEL is no longer used')]);
  });

  it('starts without the shared secret and says what is missing', () => {
    expect(
      warnFor({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', PROXY_SHARED_SECRET: '' }),
    ).toEqual([expect.stringContaining('PROXY_SHARED_SECRET is not set')]);
  });

  it.each([
    ['is a proper address', 'https://examplepublickey@o0.ingest.de.sentry.io/0', []],
    ['is empty', ' ', []],
    ['is malformed', 'ingest.de.sentry.io', [expect.stringMatching(/^SENTRY_DSN is not a valid/)]],
  ])('starts when SENTRY_DSN %s', (_name, SENTRY_DSN, expected) => {
    expect(warnFor({ GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', SENTRY_DSN })).toEqual(expected);
  });

  it('names a misspelled provider', () => {
    expect(
      warnFor({ GEMINI_API_KEY: 'g', AI_PROVIDER_ORDER: 'gemini,grok' }),
    ).toEqual(['AI_PROVIDER_ORDER has unknown names (grok). Using: gemini.']);
  });
});
