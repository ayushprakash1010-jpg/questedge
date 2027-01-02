import type { ErrorEvent } from '@sentry/node';
import { scrubBreadcrumb, scrubEvent, scrubText } from './scrub-event';

const HEX = 'a1b2c3d4'.repeat(8);
const UUID = '3f2b8c1e-5d4a-4b6f-9c7e-1a2b3c4d5e6f';
const JWT = ['eyJ' + 'a'.repeat(12), 'b'.repeat(12), 'c'.repeat(12)].join('.');
const SITE = 'https://app.example.com';

describe('scrubText', () => {
  it.each([
    ['an email', 'No user asha.rao+jobs@example.co.in found', 'No user [redacted] found'],
    ['an encoded email', '/users/asha%40example.com', '/users/[redacted]'],
    ['an Indian mobile number', 'Call 98765 43210 now', 'Call [redacted] now'],
    ['a number with 91', 'to 919876543210.', 'to [redacted].'],
    ['a number with +91', 'to +91-98765-43210', 'to [redacted]'],
    ['a number from elsewhere', 'to +971 50 123 4567', 'to [redacted]'],
    ['a Bearer token', 'Bearer abc.def failed', 'Bearer [redacted] failed'],
    ['a JWT', `Invalid: ${JWT}`, 'Invalid: [redacted]'],
    ['a long hex token', `Token ${HEX} expired`, 'Token [redacted] expired'],
    ['a secret in JSON', '{"apiKey": "abc123"}', '{"apiKey": "[redacted]"}'],
    ['a secret setting', 'password=abc rejected', 'password=[redacted] rejected'],
    ['a one-time code', 'otp: 482913', 'otp: [redacted]'],
    [
      'the login in a database address',
      `connect postgresql://${['app', 'abc'].join(':')}@db.example.com:5432/app`,
      'connect postgresql://[redacted]@db.example.com:5432/app',
    ],
    [
      'a saved value Postgres repeats',
      'Key (name, city)=(Asha Rao, Pune) already exists',
      'Key (name, city)=([redacted]) already exists',
    ],
    [
      'the name of an uploaded document',
      'No such file: resumes/42/Asha Rao CV.pdf',
      'No such file: resumes/42[redacted]',
    ],
    ['a query string', `${SITE}/jobs?q=asha&page=2`, `${SITE}/jobs?[redacted]`],
  ])('removes %s', (_name, text, expected) => {
    expect(scrubText(text)).toBe(expected);
  });

  it.each([
    '/offer/',
    '/consent/',
    '/bgv/consent/',
    '/joining/',
    '/interview/',
    '/peer-feedback/',
    '/status-check/',
    '/assessment/',
    '/confirm-application/',
    '/api/v2/public/offers/',
    '/api/v1/candidate-status-check/',
    '/api/v2/assessment-take/video/',
    '/api/v1/mandates/public/applications/confirm/',
  ])('removes the token after %s', (path) => {
    for (const token of [HEX, UUID, 'short-token']) {
      expect(scrubText(`GET ${SITE}${path}${token}/step failed`)).toBe(
        `GET ${SITE}${path}[redacted]/step failed`,
      );
      expect(scrubText(`returnTo ${encodeURIComponent(path + token)}`)).not.toContain(token);
    }
  });

  it.each([
    `Record ${UUID} not found`,
    "Cannot read properties of undefined (reading 'name')",
    "Can't reach database server at `db.example.com:5432`",
    'Request failed after 1767330000000 ms with status 503',
    'Unique constraint failed on the fields: (`email`)',
  ])('keeps what helps to find the problem: %s', (text) => {
    expect(scrubText(text)).toBe(text);
  });

  it('cuts very long texts, without leaving half an email', () => {
    expect(scrubText('word '.repeat(5000))).toHaveLength(4000);
    const text = scrubText(`${'a '.repeat(1994)}asha.rao@example.com`);
    expect(text).not.toContain('asha');
  });

  it('stays quick on a whole file in one message', () => {
    const start = Date.now();
    scrubText(`Bad file: ${'QUJD'.repeat(500_000)}`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('scrubEvent', () => {
  const event = {
    type: undefined,
    event_id: HEX.slice(0, 32),
    release: HEX.slice(0, 40),
    message: 'Mail to asha@example.com failed',
    server_name: 'host-1',
    user: { id: 'auth0|1', email: 'asha@example.com', ip_address: '203.0.113.7' },
    tags: { queue: 'bgv.start' },
    extra: { job: { candidateName: 'Asha Rao' } },
    contexts: { trace: { trace_id: HEX.slice(0, 32), span_id: 'a1b2c3d4a1b2c3d4' } },
    request: {
      method: 'POST',
      url: `${SITE}/offer/${HEX}?email=asha@example.com`,
      query_string: 'email=asha@example.com',
      cookies: { appSession: 'cookie-value' },
      data: { name: 'Asha Rao' },
      env: { REMOTE_ADDR: '203.0.113.7' },
      headers: {
        'User-Agent': 'Example/1.0',
        Authorization: 'Bearer header-value',
        Cookie: 'appSession=header-value',
        'Set-Cookie': 'header-value',
        'X-Auth0-Webhook-Secret': 'header-value',
        'X-Proxy-Shared-Secret': 'header-value',
        'X-Internal-Api-Key': 'header-value',
        'X-Consent-Token': 'header-value',
        'X-Forwarded-For': '203.0.113.7',
      },
    },
    exception: {
      values: [
        {
          type: 'Error',
          value: 'No offer for +91 98765 43210',
          stacktrace: {
            frames: [
              {
                filename: '/app/dist/modules/joining/joining.service.js',
                function: 'run',
                vars: { candidate: 'Asha Rao' },
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      { category: 'console', message: 'Asha Rao' },
      {
        category: 'fetch',
        data: { url: `${SITE}/consent/${HEX}`, status_code: 500, request_body: 'Asha Rao' },
      },
    ],
  } as unknown as ErrorEvent;

  it('removes everything personal or secret, at any depth', () => {
    const sent = JSON.stringify({
      ...scrubEvent(event),
      event_id: '',
      release: '',
      contexts: {},
    });
    for (const secret of [
      'asha',
      'Asha',
      '98765',
      '203.0.113.7',
      'cookie-value',
      'header-value',
      'auth0|1',
      'host-1',
      HEX,
    ]) {
      expect(sent).not.toContain(secret);
    }
  });

  it('keeps what is needed to find the problem', () => {
    const cleaned = scrubEvent(event);
    expect(cleaned).toMatchObject({
      event_id: event.event_id,
      release: event.release,
      contexts: event.contexts,
      tags: { queue: 'bgv.start' },
      request: {
        method: 'POST',
        url: `${SITE}/offer/[redacted]?[redacted]`,
        headers: { 'User-Agent': 'Example/1.0' },
      },
      breadcrumbs: [{ data: { url: `${SITE}/consent/[redacted]`, status_code: 500 } }],
    });
    expect(cleaned.exception?.values?.[0].stacktrace?.frames?.[0].filename).toBe(
      '/app/dist/modules/joining/joining.service.js',
    );
  });

  it('hides any field named like a secret or a contact detail', () => {
    const tags = { resetToken: 'a', 'x-api-key': 'b', clientSecret: 'c', email: 'd', phone: 9 };
    const cleaned = scrubEvent({ type: undefined, tags } as unknown as ErrorEvent).tags;
    expect(new Set(Object.values(cleaned ?? {}))).toEqual(new Set(['[redacted]']));
  });
});

it('drops console output from the breadcrumbs', () => {
  expect(scrubBreadcrumb({ category: 'console', message: 'anything' })).toBeNull();
});
