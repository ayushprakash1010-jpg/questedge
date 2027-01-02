import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AiCostController } from '../modules/ai-cost/ai-cost.controller';
import { AiMatchingController } from '../modules/ai-matching/ai-matching.controller';
import { AuditController } from '../modules/audit/audit.controller';
import { QueryCandidatesDto } from '../modules/candidates/dto/query-candidates.dto';
import { HireDetectionController } from '../modules/hire-detection/hire-detection.controller';
import { QueryHiringPlansDto } from '../modules/hiring-plans/dto/query-hiring-plans.dto';
import { FilterMandateDto } from '../modules/mandates/dto/filter-mandate.dto';
import { NotificationsController } from '../modules/notifications/notifications.controller';
import { OffersController } from '../modules/offers/offers.controller';
import { RecruiterController } from '../modules/recruiter/recruiter.controller';
import { ReferralsController } from '../modules/referrals/referrals.controller';
import { ResumeRankingController } from '../modules/resume-ranking/resume-ranking.controller';
import { RewardsController } from '../modules/rewards/rewards.controller';
import { PlatformMarketplaceController } from '../modules/support/platform-marketplace.controller';
import { PlatformObservabilityController } from '../modules/support/platform-observability.controller';
import { PlatformUsersController } from '../modules/support/platform-users.controller';
import { SessionsController } from '../modules/support/sessions.controller';
import { SupportController } from '../modules/support/support.controller';
import { TicketsController } from '../modules/support/tickets.controller';
import { ListUsersQueryDto } from '../users/dto/list-users-query.dto';
import { readNumber, readOffset, readPage } from './read-number.util';

const user = { id: 'user-1', orgId: 'org-1', userType: 'COMPANY_ADMIN' };
const req = { user };
const HUGE = '99999999999999999999';
type Call = (controller: any, start?: string, size?: string) => unknown;

/** Calls a list with text from the address, and returns the numbers its service receives. */
async function numbersFor(Controller: any, call: Call, start?: string, size?: string) {
  const received: unknown[] = [];
  const service = new Proxy({}, { get: () => (...args: unknown[]) => void received.push(...args) });
  const prisma = { recruiterProfile: { findFirst: async () => ({ id: 'scout-1' }) } };
  await call(new Controller(service, prisma), start, size);
  return received
    .flatMap((arg) => (arg && typeof arg === 'object' ? Object.values(arg) : [arg]))
    .filter((value) => typeof value === 'number');
}

// [controller, call, what it asks for when the address has no numbers, the largest size]
const pages: [string, any, Call, number, number][] = [
  ['audit log', AuditController, (c, p, l) => c.findAll(req, p, l), 50, 1000],
  ['notifications', NotificationsController, (c, p, l) => c.findAll(user, p, l), 20, 100],
  ['offers', OffersController, (c, p, l) => c.list('org-1', undefined, p, l), 20, 100],
  ['rankings', ResumeRankingController, (c, p, l) => c.getSessionsForMandate(user, 'm', p, l), 10, 100],
  ['support: AI calls', PlatformObservabilityController, (c, p, l) => c.listAiCallLogs(p, l), 50, 100],
  ['support: audit log', PlatformObservabilityController, (c, p, l) => c.listPlatformAuditLog(p, l), 50, 100],
  ['support: security log', PlatformObservabilityController, (c, p, l) => c.listPlatformSecurityLog(p, l), 50, 100],
  ['support: roles', PlatformMarketplaceController, (c, p, l) => c.listMandates(p, l), 20, 100],
  ['support: scouts', PlatformMarketplaceController, (c, p, l) => c.listRecruiters(p, l), 20, 100],
  ['support: rewards', PlatformMarketplaceController, (c, p, l) => c.listRewards(p, l), 20, 100],
  ['support: claims', PlatformMarketplaceController, (c, p, l) => c.listClaimScopes(p, l), 20, 100],
  ['support: users', PlatformUsersController, (c, p, l) => c.listUsers(p, l), 20, 100],
  ['support: sessions', SessionsController, (c, p, l) => c.listSessions(p, l), 20, 100],
  ['support: companies', SupportController, (c, p, l) => c.getOrganizations(p, l), 20, 100],
  ['support: company users', SupportController, (c, p, l) => c.getOrgUsers('org-1', p, l), 20, 100],
  ['support: company plans', SupportController, (c, p, l) => c.getOrgHiringPlans('org-1', p, l), 20, 100],
  ['support: tickets', TicketsController, (c, p, l) => c.listTickets(p, l), 20, 100],
];

// The same, for lists that take the number of rows to skip instead of a page
const offsets: typeof pages = [
  ['company rewards', RewardsController, (c, o, l) => c.getCompanyRewards(user, l, o), 200, 500],
  ['scout rewards', RewardsController, (c, o, l) => c.getRecruiterRewards(user, l, o), 50, 100],
  ['disputes', RewardsController, (c, o, l) => c.getDisputes(user, l, o), 20, 50],
  ['referrals', ReferralsController, (c, o, l) => c.getMyReferrals(req, l, o), 50, 100],
  ['scouts to verify', RecruiterController, (c, o, l) => c.getVerificationQueue(l, o), 20, 50],
  ['trust scores', HireDetectionController, (c, o, l) => c.getAllTrustScores(l, o), 50, 100],
  [
    'bypass flags',
    HireDetectionController,
    (c, o, l) => c.getBypassFlags(user, undefined, undefined, undefined, l, o),
    20,
    50,
  ],
];

describe.each([
  ...pages.map((list) => [...list, 1] as const),
  ...offsets.map((list) => [...list, 0] as const),
])('%s', (_name, Controller, call, size, largest, first) => {
  const sorted = (...numbers: number[]) => numbers.sort((a, b) => a - b);
  const numbers = async (start?: string, limit?: string) =>
    sorted(...((await numbersFor(Controller, call, start, limit)) as number[]));

  it('uses the numbers in the address', async () => {
    await expect(numbers('3', '7')).resolves.toEqual([3, 7]);
  });

  it.each([undefined, '', 'abc', 'NaN'])('starts at the beginning for %j', async (text) => {
    await expect(numbers(text, text)).resolves.toEqual(sorted(first, size));
  });

  it('stays within what the database accepts', async () => {
    await expect(numbers('-5', '-5')).resolves.toEqual(sorted(first, 1));
    await expect(numbers(HUGE, HUGE)).resolves.toEqual([largest, 1_000_000]);
    expect(largest * 1_000_000).toBeLessThan(2 ** 31);
  });
});

describe.each([
  ['AI cost days', AiCostController, (c: any, n: any) => c.dashboard('org-1', n), 30, 3650],
  ['support: AI cost days', PlatformObservabilityController, (c: any, n: any) => c.getAiCostDashboard(n), 30, 3650],
  ['support: health months', SupportController, (c: any, n: any) => c.getOrgHealth('org-1', n), 6, 120],
  ['leaderboard size', RecruiterController, (c: any, n: any) => c.getLeaderboard(n), 10, 50],
  [
    'talent pool size',
    AiMatchingController,
    (c: any, n: any) => c.getRecruiterTalentPoolMatches({ email: 'scout@example.com' }, 'm', n),
    10,
    50,
  ],
])('%s', (_name, Controller, call, usual, largest) => {
  it.each([
    [undefined, usual],
    ['abc', usual],
    ['-5', 1],
    ['7', 7],
    [HUGE, largest],
  ])('reads %j as %i', async (text, expected) => {
    await expect(numbersFor(Controller, call as Call, text)).resolves.toEqual([expected]);
  });
});

describe.each([
  ['candidates', QueryCandidatesDto, '1000', '1001'],
  ['hiring plans', QueryHiringPlansDto, '1000', '1001'],
  ['users', ListUsersQueryDto, '1000', '1001'],
  // The service brings a larger size down to 100
  ['roles', FilterMandateDto, HUGE, '0'],
])('the list of %s', (_name, Dto: any, goodLimit, badLimit) => {
  const wrong = async (query: object) =>
    (await validate(plainToInstance(Dto, query) as object)).map((error) => error.property);

  it('refuses a page or size the database cannot take', async () => {
    await expect(wrong({ page: '1000000', limit: goodLimit })).resolves.toEqual([]);
    for (const page of [HUGE, '1000001', '0', 'abc']) {
      await expect(wrong({ page })).resolves.toEqual(['page']);
    }
    await expect(wrong({ limit: badLimit })).resolves.toEqual(['limit']);
  });
});

it('reads the first number in the text, and lets an offset be 0', () => {
  expect([readPage('2abc'), readPage('1.9'), readPage('0')]).toEqual([2, 1, 1]);
  expect([readOffset('0'), readOffset('40'), readOffset('-1')]).toEqual([0, 40, 0]);
  expect(readNumber('5', 20, 100)).toBe(5);
});
