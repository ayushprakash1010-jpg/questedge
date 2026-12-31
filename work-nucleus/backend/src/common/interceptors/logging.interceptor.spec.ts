import { CallHandler, ExecutionContext, Logger } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { LoggingInterceptor, sanitizeUrl } from './logging.interceptor';

const HEX_TOKEN = 'a1b2c3d4'.repeat(6);
const LONG_HEX_TOKEN = '0f9e8d7c'.repeat(8);
const UUID = '3f2b8c1e-5d4a-4b6f-9c7e-1a2b3c4d5e6f';

describe('sanitizeUrl', () => {
  it.each([
    '/offer/:token',
    '/joining/:token',
    '/interview/:token',
    '/peer-feedback/:token',
    '/status-check/:token',
    '/consent/:token',
    '/api/v2/public/offers/:token/respond',
    '/api/v2/public/joining/:token/documents',
    '/api/v2/public/peer-feedback/:token',
    '/api/v2/public/bgv/consent/:token',
    '/api/v1/candidate-status-check/:token/respond',
    '/api/v1/candidate/consents/:token/preview',
  ])('hides the token in %s', (route) => {
    for (const token of [HEX_TOKEN, LONG_HEX_TOKEN]) {
      expect(sanitizeUrl(route.replace(':token', token))).toBe(
        route.replace(':token', '[REDACTED]'),
      );
    }
  });

  it('hides a token of any format when the route names it as one', () => {
    expect(
      sanitizeUrl(`/api/v2/assessment-take/${UUID}/submit`, { token: UUID }),
    ).toBe('/api/v2/assessment-take/[REDACTED]/submit');
    expect(
      sanitizeUrl('/consent/a%2Bb', { consentToken: 'a+b' }),
    ).toBe('/consent/[REDACTED]');
  });

  it('keeps record IDs and ordinary paths readable', () => {
    expect(sanitizeUrl(`/api/v2/offers/${UUID}`, { id: UUID })).toBe(
      `/api/v2/offers/${UUID}`,
    );
    expect(sanitizeUrl('/api/v1/mandates?page=2')).toBe(
      '/api/v1/mandates?page=2',
    );
  });

  it('still hides sensitive query params, together with a path token', () => {
    const logged = sanitizeUrl(`/offer/${HEX_TOKEN}?code=abc123&page=2`);
    expect(logged).not.toContain(HEX_TOKEN);
    expect(logged).not.toContain('abc123');
    expect(logged).toContain('page=2');
  });

  it('never falls back to the raw URL', () => {
    expect(sanitizeUrl('/offer/%E0%A4%A')).toBe('[unreadable URL]');
  });
});

describe('LoggingInterceptor', () => {
  const contextFor = (url: string, params: Record<string, string>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ method: 'GET', url, params, headers: {} }),
        getResponse: () => ({ statusCode: 200, setHeader: jest.fn() }),
      }),
    }) as unknown as ExecutionContext;

  afterEach(() => jest.restoreAllMocks());

  it('logs successful and failed requests without the token', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const interceptor = new LoggingInterceptor();
    const context = contextFor(`/api/v2/assessment-take/${UUID}`, {
      token: UUID,
    });

    const ok: CallHandler = { handle: () => of('ok') };
    await lastValueFrom(interceptor.intercept(context, ok));
    const failing: CallHandler = {
      handle: () => throwError(() => new Error('Link expired')),
    };
    await expect(
      lastValueFrom(interceptor.intercept(context, failing)),
    ).rejects.toThrow('Link expired');

    for (const line of [log.mock.calls[0][0], warn.mock.calls[0][0]]) {
      expect(line).toContain('/api/v2/assessment-take/[REDACTED]');
      expect(line).not.toContain(UUID);
    }
  });
});
