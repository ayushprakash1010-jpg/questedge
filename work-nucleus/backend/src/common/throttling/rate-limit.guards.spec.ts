import { Controller, ExecutionContext, Get, INestApplication, Injectable } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as request from 'supertest';
import { Public } from '../../auth/decorators/public.decorator';
import { IpRateLimitGuard, UserRateLimitGuard } from './rate-limit.guards';
import { PROXY_SECRET_HEADER, visitorIp, VISITOR_IP_HEADER } from './visitor-ip';

const LIMIT = 3;
const SECRET = 'shared-secret-for-tests';

/** Signs in whoever the test names. The real one checks a token. */
@Injectable()
class FakeSignInGuard {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const [auth0Sub, demo] = String(req.headers['x-test-user'] ?? '').split('|');
    if (auth0Sub) req.user = { auth0Sub, isDemoAccount: demo === 'demo' };
    return true;
  }
}

@Controller()
class TestController {
  @Get('private')
  privateRoute() {
    return 'ok';
  }

  @Public()
  @Get('public')
  publicRoute() {
    return 'ok';
  }
}

describe('request limits', () => {
  let app: INestApplication;

  beforeEach(async () => {
    process.env.PROXY_SHARED_SECRET = SECRET;
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: LIMIT }])],
      controllers: [TestController],
      providers: [
        { provide: APP_GUARD, useClass: IpRateLimitGuard },
        { provide: APP_GUARD, useClass: FakeSignInGuard },
        { provide: APP_GUARD, useClass: UserRateLimitGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    delete process.env.PROXY_SHARED_SECRET;
    await app.close();
  });

  /** The status codes of `count` requests in a row. */
  const send = async (path: string, count: number, headers: Record<string, string> = {}) => {
    const statuses: number[] = [];
    for (let i = 0; i < count; i++) {
      statuses.push((await request(app.getHttpServer()).get(path).set(headers)).status);
    }
    return statuses;
  };
  const visitor = (ip: string, secret = SECRET) => ({
    [PROXY_SECRET_HEADER]: secret,
    [VISITOR_IP_HEADER]: ip,
  });

  it('holds each signed-in person to the limit, without counting colleagues at the same address', async () => {
    expect(await send('/private', LIMIT + 1, { 'x-test-user': 'asha' })).toEqual([200, 200, 200, 429]);
    expect(await send('/private', LIMIT, { 'x-test-user': 'meera' })).toEqual([200, 200, 200]);
  });

  it('counts a person across addresses', async () => {
    const statuses = [];
    for (const ip of ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4']) {
      statuses.push(...(await send('/private', 1, { 'x-test-user': 'asha', ...visitor(ip) })));
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('counts visitors of the shared demo account by address', async () => {
    const demo = (ip: string) => ({ 'x-test-user': 'demo|demo', ...visitor(ip) });
    expect(await send('/private', LIMIT + 1, demo('203.0.113.1'))).toEqual([200, 200, 200, 429]);
    expect(await send('/private', LIMIT, demo('203.0.113.2'))).toEqual([200, 200, 200]);
  });

  it('counts public visitors apart when our website names them', async () => {
    expect(await send('/public', LIMIT + 1, visitor('203.0.113.1'))).toEqual([200, 200, 200, 429]);
    expect(await send('/public', LIMIT, visitor('203.0.113.2'))).toEqual([200, 200, 200]);
  });

  it('ignores an address that comes with a wrong secret, or before the secret is set up', async () => {
    const guess = await Promise.all(
      ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4'].map((ip) =>
        send('/public', 1, visitor(ip, 'a guess')),
      ),
    );
    expect(guess.flat().sort()).toEqual([200, 200, 200, 429]);
  });

  it('keeps working without the secret, counting by the address that connected', async () => {
    delete process.env.PROXY_SHARED_SECRET;
    expect(await send('/public', LIMIT + 1)).toEqual([200, 200, 200, 429]);
    expect(await send('/private', LIMIT, { 'x-test-user': 'asha' })).toEqual([200, 200, 200]);
  });

  it('stops a flood from one address before sign-in', async () => {
    const statuses = await send('/private', LIMIT * 10 + 1);
    expect(statuses.slice(0, -1).every((status) => status === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it('says what to do', async () => {
    await send('/public', LIMIT);
    const { body } = await request(app.getHttpServer()).get('/public');
    expect(body.message).toBe('Too many requests. Please wait a minute and try again.');
  });
});

describe('visitorIp', () => {
  const req = (headers: Record<string, any>) => ({ ip: '10.0.0.1', headers });
  const named = { [PROXY_SECRET_HEADER]: SECRET, [VISITOR_IP_HEADER]: '2001:db8::1' };

  afterEach(() => {
    delete process.env.PROXY_SHARED_SECRET;
  });

  it('is the address our website names, only with the shared secret', () => {
    expect(visitorIp(req(named))).toBe('10.0.0.1');
    process.env.PROXY_SHARED_SECRET = ` ${SECRET} `;
    expect(visitorIp(req(named))).toBe('2001:db8::1');
    expect(visitorIp(req({ ...named, [PROXY_SECRET_HEADER]: 'wrong' }))).toBe('10.0.0.1');
    expect(visitorIp(req({ [VISITOR_IP_HEADER]: '203.0.113.1' }))).toBe('10.0.0.1');
    expect(visitorIp(req({ ...named, [VISITOR_IP_HEADER]: 'not-an-address' }))).toBe('10.0.0.1');
  });

  it('never fails when a request has no address or headers', () => {
    process.env.PROXY_SHARED_SECRET = SECRET;
    expect(visitorIp({})).toBe('unknown');
  });
});
