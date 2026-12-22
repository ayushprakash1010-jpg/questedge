import {
  isResendQuotaExceeded,
  maskEmail,
  parseFromAddress,
  pingBrevoKeepAlive,
  sendViaBrevo,
  shouldCooldownResend,
  shouldFailoverFromResend,
} from './brevo-transport.util';

describe('brevo-transport.util', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('parses formatted and bare From addresses cleanly', () => {
    expect(parseFromAddress('QuestEdge <noreply@questedge.in>')).toEqual({
      name: 'QuestEdge',
      email: 'noreply@questedge.in',
    });
    expect(
      parseFromAddress('"QuestEdge Referral" <noreply@questedge.in>'),
    ).toEqual({
      name: 'QuestEdge Referral',
      email: 'noreply@questedge.in',
    });
    expect(parseFromAddress('noreply@questedge.in', 'QuestEdge Updates')).toEqual({
      name: 'QuestEdge Updates',
      email: 'noreply@questedge.in',
    });
  });

  it('detects quota/rate-limit/5xx errors for failover and rejects 4xx validation errors', () => {
    expect(
      isResendQuotaExceeded({
        statusCode: 429,
        name: 'daily_quota_exceeded',
        message: 'You have reached your daily email sending quota.',
      }),
    ).toBe(true);
    expect(
      shouldFailoverFromResend({
        statusCode: 429,
        name: 'rate_limit_exceeded',
        message: 'Too many requests',
      }),
    ).toBe(true);
    expect(
      shouldFailoverFromResend({
        statusCode: 503,
        message: 'Service unavailable',
      }),
    ).toBe(true);
    expect(
      shouldFailoverFromResend({
        name: 'validation_error',
        statusCode: 422,
        message: 'Invalid `to` field',
      }),
    ).toBe(false);
    expect(
      shouldFailoverFromResend({
        statusCode: 400,
        message: 'Bad request',
      }),
    ).toBe(false);
    // H2: 401/403 must fail over and trigger cooldown
    expect(
      shouldFailoverFromResend({
        statusCode: 401,
        name: 'invalid_api_key',
        message: 'API key is invalid',
      }),
    ).toBe(true);
    expect(
      shouldFailoverFromResend({
        statusCode: 403,
        name: 'restricted_api_key',
        message: 'Forbidden',
      }),
    ).toBe(true);
    expect(
      shouldCooldownResend({
        statusCode: 401,
        name: 'invalid_api_key',
      }),
    ).toBe(true);
    expect(maskEmail('candidate@example.com')).toBe('c***@example.com');
  });

  it('pings Brevo transactional aggregatedReport keep-alive endpoint', async () => {
    const prevKey = process.env.BREVO_API_KEY;
    try {
      process.env.BREVO_API_KEY = 'xkeysib_test';
      const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
      global.fetch = fetchMock as any;
      const logger: any = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };

      const ok = await pingBrevoKeepAlive(logger);

      expect(ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(logger.log).toHaveBeenCalled();
    } finally {
      if (prevKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevKey;
    }
  });

  it('sends transactional email through Brevo REST API with replyTo', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      text: jest.fn().mockResolvedValue(JSON.stringify({ messageId: '<msg-1@brevo>' })),
    });
    global.fetch = fetchMock as any;

    const res = await sendViaBrevo({
      apiKey: 'xkeysib-test',
      fromRaw: 'QuestEdge <noreply@questedge.in>',
      toEmail: 'admin@example.com',
      subject: 'Contact inquiry\r\nInjected',
      html: '<p>Hello</p>',
      text: 'Hello',
      replyTo: 'visitor@example.com',
    });

    expect(res).toEqual({ ok: true, messageId: '<msg-1@brevo>' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers['api-key']).toBe('xkeysib-test');
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      sender: { name: 'QuestEdge', email: 'noreply@questedge.in' },
      to: [{ email: 'admin@example.com' }],
      subject: 'Contact inquiry Injected',
      htmlContent: '<p>Hello</p>',
      textContent: 'Hello',
      replyTo: { email: 'visitor@example.com' },
    });
  });

  it('returns structured error without throwing on non-OK HTTP responses', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: jest.fn().mockResolvedValue(JSON.stringify({ message: 'Key not found' })),
    }) as any;

    const res = await sendViaBrevo({
      apiKey: 'bad-key',
      fromRaw: 'noreply@questedge.in',
      toEmail: 'user@example.com',
      subject: 'Test',
      html: '<p>Hi</p>',
    });

    expect(res).toEqual({ ok: false, error: 'HTTP 401: Key not found' });
  });
});
