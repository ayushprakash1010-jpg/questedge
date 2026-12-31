import { hashEmail } from '../../common/account-email';
import { Auth0JwtStrategy } from './auth0-jwt.strategy';

const TYPED = 'victim@example.com';
const PLACEHOLDER = 'auth0|1@placeholder.com';
const KINDS = [
  ['CANDIDATE', 'candidateProfile'],
  ['RECRUITER', 'recruiterProfile'],
  ['COMPANY_USER', 'user'],
] as const;

/** An API with one account in it, and a way to call it with a given token. */
function setUp([userType, model]: readonly [string, string], account: object) {
  const row = { id: 'account-1', auth0Sub: 'auth0|1', isActive: true, unverifiedEmail: null, ...account };
  const table = (found: unknown) => ({
    findUnique: jest.fn(async ({ where }: any) => (where.auth0Sub ? found : null)),
    findFirst: jest.fn(async () => null),
    update: jest.fn(async ({ data }: any) => ({ ...row, ...data })),
  });
  const prisma: any = {
    organization: table(null),
    user: table(null),
    candidateProfile: table(null),
    recruiterProfile: table(null),
  };
  prisma[model] = table(row);
  const strategy = new Auth0JwtStrategy(prisma, {
    get: (key: string) =>
      ({ AUTH0_DOMAIN: 'auth.example.com', AUTH0_AUDIENCE: 'https://api.example.com' })[key],
  } as any);
  Auth0JwtStrategy.invalidateCache('auth0|1');
  const call = (token: object, headers = {}): Promise<any> =>
    strategy.validate(
      { headers },
      { sub: 'auth0|1', 'https://api.questedge.com/user_type': userType, ...token } as any,
    );
  return { call, table: prisma[model] };
}

/** Signs in with the given token and returns the caller, and what was saved to the account. */
async function signIn(
  kind: readonly [string, string],
  account: object,
  token: { email: string; email_verified: boolean },
) {
  const { call, table } = setUp(kind, account);
  const caller = await call(token);
  return { caller, saved: table.update.mock.calls.map(([args]: any) => args.data) };
}

describe.each(KINDS)('signing in as %s', (...kind) => {
  it('never saves an unconfirmed address as the account email', async () => {
    const { caller, saved } = await signIn(
      kind,
      { email: PLACEHOLDER },
      { email: TYPED, email_verified: false },
    );
    expect(saved).toEqual([{ unverifiedEmail: TYPED }]);
    expect(caller).toMatchObject({ email: PLACEHOLDER, emailVerified: false });
  });

  it('replaces a placeholder with a confirmed address', async () => {
    const { caller, saved } = await signIn(
      kind,
      { email: PLACEHOLDER, unverifiedEmail: TYPED },
      { email: TYPED, email_verified: true },
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ email: TYPED, unverifiedEmail: null });
    if (kind[1] === 'candidateProfile') expect(saved[0].emailHash).toBe(hashEmail(TYPED));
    expect(caller).toMatchObject({ email: TYPED, emailVerified: true });
  });

  it('leaves an address already on the account alone', async () => {
    const { caller, saved } = await signIn(
      kind,
      { email: 'own@example.com' },
      { email: 'own@example.com', email_verified: false },
    );
    expect(saved).toEqual([]);
    expect(caller).toMatchObject({ email: 'own@example.com', emailVerified: false });
  });
});

it('does not count a different confirmed address as proof of the one on the account', async () => {
  const { caller, saved } = await signIn(
    KINDS[0],
    { email: 'someone-else@example.com' },
    { email: 'own@example.com', email_verified: true },
  );
  expect(saved).toEqual([]);
  expect(caller).toMatchObject({ email: 'someone-else@example.com', emailVerified: false });
});

describe('asking Auth0 whether the email is confirmed', () => {
  const OWN = 'own@example.com';
  const token = { email: OWN, iss: 'https://auth.example.com/' };
  const headers = { authorization: 'Bearer token' };
  const realFetch = global.fetch;
  let userInfo: jest.Mock;

  const answer = (email_verified: boolean) => ({
    ok: true,
    json: async () => ({ email: OWN, email_verified }),
  });

  beforeEach(() => {
    jest.useFakeTimers();
    global.fetch = userInfo = jest.fn();
  });
  afterEach(() => {
    jest.useRealTimers();
    global.fetch = realFetch;
  });

  it('remembers a yes, so a busy page does not run into the rate limit', async () => {
    const { call } = setUp(KINDS[0], { email: OWN });
    userInfo.mockResolvedValueOnce(answer(true)).mockResolvedValue({ ok: false, status: 429 });
    for (let minute = 0; minute < 4; minute++) {
      expect((await call(token, headers)).emailVerified).toBe(true);
      jest.advanceTimersByTime(61_000);
    }
    expect(userInfo).toHaveBeenCalledTimes(1);
  });

  it('asks again right away when Auth0 did not answer', async () => {
    const { call } = setUp(KINDS[0], { email: OWN });
    userInfo
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(answer(true));
    const seen = [];
    for (let i = 0; i < 3; i++) seen.push((await call(token, headers)).emailVerified);
    expect(seen).toEqual([false, false, true]);
  });

  it('notices within two minutes that someone confirmed their email', async () => {
    const { call } = setUp(KINDS[0], { email: OWN });
    userInfo.mockResolvedValueOnce(answer(false)).mockResolvedValue(answer(true));
    expect((await call(token, headers)).emailVerified).toBe(false);
    jest.advanceTimersByTime(2 * 60_000);
    expect((await call(token, headers)).emailVerified).toBe(true);
  });

  it('does not need to ask when the token already says so', async () => {
    const { call } = setUp(KINDS[0], { email: OWN });
    const caller = await call(
      { ...token, 'https://api.questedge.com/email_verified': true },
      headers,
    );
    expect(caller.emailVerified).toBe(true);
    expect(userInfo).not.toHaveBeenCalled();
  });
});
