import {
  ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

const sent: string[] = [];
const mockInit = jest.fn();

// The real package, except that reports go into a list and never leave the computer
jest.mock('@sentry/node', () => {
  const actual = jest.requireActual('@sentry/node');
  return {
    ...actual,
    init: (options: object) => {
      mockInit(options);
      return actual.init({
        ...options,
        transport: () =>
          actual.createTransport({ recordDroppedEvent: () => undefined }, async ({ body }: any) => {
            sent.push(typeof body === 'string' ? body : Buffer.from(body).toString());
            return { statusCode: 200 };
          }),
      });
    },
  };
});

import * as Sentry from '@sentry/node';
import { GlobalExceptionFilter } from '../filters/global-exception.filter';
import { initSentry, isSentryDsn, reportJobFailure, reportServerError } from './sentry';

const DSN = 'https://examplepublickey@o0.ingest.de.sentry.io/0';

/** In two parts, because a report includes the lines of code around the error. */
const NAME = 'As' + 'ha Rao';

/** The reports that were sent since the last call. */
async function takeSent() {
  await Sentry.flush(1000);
  return sent.splice(0).map((envelope) => {
    const [, itemHeader, payload] = envelope.split('\n');
    return { type: JSON.parse(itemHeader).type, ...JSON.parse(payload) };
  });
}

function answer(exception: unknown, requestId = 'req-1') {
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const request = {
    id: requestId,
    url: '/offers?email=asha@example.com',
    body: { name: NAME },
    headers: { authorization: 'Bearer header-value' },
  };
  new GlobalExceptionFilter().catch(exception, {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => request }),
  } as unknown as ArgumentsHost);
  return response.status.mock.calls[0][0];
}

beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined));
afterEach(() => jest.restoreAllMocks());

describe('without a usable SENTRY_DSN', () => {
  it.each([undefined, '', 'not a dsn', 'https://sentry.io/123', 'https://key@host/'])(
    'stays off for %p and never fails',
    (dsn) => {
      initSentry(dsn);
      expect(mockInit).not.toHaveBeenCalled();
      expect(() => {
        reportServerError(new Error('x'), 'req-1');
        reportJobFailure('queue', new Error('x'));
      }).not.toThrow();
      expect(answer(new Error('x'))).toBe(500);
    },
  );

  it('knows a DSN when it sees one', () => {
    expect(isSentryDsn(DSN)).toBe(true);
  });
});

describe('with a SENTRY_DSN', () => {
  beforeAll(() => initSentry(DSN));
  afterAll(() => Sentry.close());

  it('only reports errors, and collects nothing else', () => {
    const options = mockInit.mock.calls[0][0];
    expect(options).toMatchObject({
      tracesSampleRate: 0,
      tracePropagationTargets: [],
      maxBreadcrumbs: 20,
      defaultIntegrations: false,
      includeServerName: false,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        queues: false,
        stackFrameVariables: false,
      },
    });
    const names = options.integrations.map(({ name }: { name: string }) => name);
    expect(names).toEqual(expect.arrayContaining(['OnUncaughtException', 'OnUnhandledRejection']));
    expect(names.join()).not.toMatch(/Http|Fetch|Console|Express|Prisma|RequestData|LocalVariables/);
  });

  it.each([
    [400, new BadRequestException(['email must be an email'])],
    [401, new UnauthorizedException()],
    [403, new ForbiddenException()],
    [404, new NotFoundException()],
    [429, new HttpException('Too many requests', 429)],
    [
      409,
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6',
      }),
    ],
    // Express throws this when it cannot read a request
    [413, Object.assign(new Error('request entity too large'), { status: 413, expose: true })],
  ])('does not report a mistake in the request (answered with %i)', async (status, exception) => {
    expect(answer(exception)).toBe(status);
    expect(await takeSent()).toEqual([]);
  });

  it.each([
    [500, 'TypeError', new TypeError('Cannot read properties of undefined')],
    [500, 'InternalServerErrorException', new InternalServerErrorException('Ranking failed')],
    [503, 'ServiceUnavailableException', new ServiceUnavailableException('Storage is down')],
    // Another service refused our key. Its 4xx is our problem, so it must not go unnoticed
    [500, 'Error', Object.assign(new Error('API key not valid'), { status: 403 })],
    [
      500,
      'PrismaClientKnownRequestError',
      new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
        code: 'P1001',
        clientVersion: '6',
      }),
    ],
  ])('reports a %i (%s) with the request ID and nothing else of the request', async (status, type, exception) => {
    expect(answer(exception)).toBe(status);
    const [event, ...others] = await takeSent();
    expect(others).toEqual([]);
    expect(event).toMatchObject({
      type: 'event',
      tags: { requestId: 'req-1' },
      exception: { values: [{ type }] },
    });
    expect(event).not.toHaveProperty('request');
    expect(event).not.toHaveProperty('user');
    expect(event).not.toHaveProperty('server_name');
    expect(JSON.stringify(event)).not.toMatch(/example\.com|header-value/);
    expect(JSON.stringify(event)).not.toContain(NAME);
  });

  it('cleans the message, its cause and the stack', async () => {
    const cause = new Error('Mail to asha@example.com bounced');
    reportServerError(Object.assign(new Error('Call 9876543210 failed'), { cause }));
    const [event] = await takeSent();
    const messages = event.exception.values.map(({ value }: { value: string }) => value);
    expect(messages.sort()).toEqual(['Call [redacted] failed', 'Mail to [redacted] bounced']);
    expect(event.exception.values[0].stacktrace.frames.length).toBeGreaterThan(0);
  });

  it('leaves out a request ID that is not an ID', async () => {
    reportServerError(new Error('Odd ID'), 'asha@example.com');
    expect((await takeSent())[0].tags ?? {}).toEqual({});
  });

  it('reports a failed job with its queue, and never its data', async () => {
    const error = Object.assign(new Error('Vendor is down'), {
      job: { data: { candidateName: NAME } },
    });
    reportJobFailure('bgv.start', error);
    const [event] = await takeSent();
    expect(event.tags).toEqual({ queue: 'bgv.start' });
    expect(JSON.stringify(event)).not.toContain(NAME);
  });

  it('only uses the message of something that is not an Error', async () => {
    reportJobFailure('pg-boss', { message: 'Connection lost', candidateName: NAME });
    const [event] = await takeSent();
    expect(event.exception.values[0].value).toBe('Connection lost');
    expect(JSON.stringify(event)).not.toContain(NAME);
  });

  it('sends a repeated error once', async () => {
    for (let i = 0; i < 5; i += 1) reportJobFailure('files.delete', new Error('Storage timeout'));
    expect(await takeSent()).toHaveLength(1);
  });
});
