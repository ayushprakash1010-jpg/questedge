/**
 * Whoever holds a referral's consentToken can approve consent for the candidate, so scouts,
 * companies and support staff must never receive it.
 *
 * These tests use the real PrismaService and replace only its query engine. The fake engine
 * returns whatever the generated query selects, like the database would, so a service that
 * selects the token fails here.
 */
import { Logger } from '@nestjs/common';
import { AnalyticsService } from '../analytics/analytics.service';
import { CandidatePortalService } from '../candidate-portal/candidate-portal.service';
import { CandidatesService } from '../candidates/candidates.service';
import { HireDetectionService } from '../hire-detection/hire-detection.service';
import { MandatesService } from '../mandates/mandates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RecruiterService } from '../recruiter/recruiter.service';
import { RewardsService } from '../rewards/rewards.service';
import { SearchService } from '../search/search.service';
import { PlatformMarketplaceService } from '../support/platform-marketplace.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ReferralsService } from './referrals.service';

const TOKEN = 'live-consent-token';
const CANDIDATE_NAME = 'Asha Candidate';
const HOUR = 60 * 60 * 1000;

type Row = Record<string, any>;

/** One pending referral with every relation filled in, keyed by Prisma model name. */
function buildRows(referralStatus: string): Record<string, Row> {
  const hourAgo = new Date(Date.now() - HOUR);
  const nextWeek = new Date(Date.now() + 7 * 24 * HOUR);

  const Organization: Row = { id: 'org-1', name: 'Acme' };
  const RecruiterProfile: Row = {
    id: 'rec-1',
    auth0Sub: 'auth0|rec-1',
    email: 'scout@example.com',
    name: 'Scout One',
    isVerified: true,
    isActive: true,
    specializations: [],
    createdAt: hourAgo,
  };
  const Mandate: Row = {
    id: 'mandate-1',
    orgId: 'org-1',
    title: 'Backend Engineer',
    status: 'ACTIVE',
    numberOfOpenings: 5,
    currency: 'INR',
    createdAt: hourAgo,
    updatedAt: hourAgo,
  };
  const CandidateProfile: Row = {
    id: 'cand-1',
    auth0Sub: 'auth0|cand-1',
    email: 'asha@example.com',
    name: CANDIDATE_NAME,
    skills: [],
    applications: [],
  };
  const CandidateConsent: Row = {
    id: 'consent-1',
    referralId: 'ref-1',
    candidateProfileId: 'cand-1',
    status: 'PENDING',
    consentToken: TOKEN,
    requestedAt: hourAgo,
    expiresAt: nextWeek,
  };
  const ClaimScope: Row = {
    id: 'claim-1',
    referralId: 'ref-1',
    mandateId: 'mandate-1',
    ownedByRecruiterId: 'rec-1',
    status: 'ACTIVE',
    ownershipStartsAt: hourAgo,
    ownershipExpiresAt: nextWeek,
    createdAt: hourAgo,
  };
  const RewardTracking: Row = {
    id: 'reward-1',
    referralId: 'ref-1',
    recruiterId: 'rec-1',
    mandateId: 'mandate-1',
    orgId: 'org-1',
    status: 'POTENTIAL',
    rewardAmount: 1000,
    currency: 'INR',
    createdAt: hourAgo,
    updatedAt: hourAgo,
  };
  const HireBypassFlag: Row = {
    id: 'flag-1',
    referralId: 'ref-1',
    mandateId: 'mandate-1',
    orgId: 'org-1',
    riskLevel: 'LOW',
    riskScore: 1,
    signals: [],
    isResolved: false,
    createdAt: hourAgo,
  };
  const Referral: Row = {
    id: 'ref-1',
    mandateId: 'mandate-1',
    recruiterId: 'rec-1',
    candidateProfileId: 'cand-1',
    status: referralStatus,
    consentToken: TOKEN,
    consentRequestedAt: hourAgo,
    createdAt: hourAgo,
    updatedAt: hourAgo,
  };

  const relations = {
    mandate: Mandate,
    recruiter: RecruiterProfile,
    candidateProfile: CandidateProfile,
    organization: Organization,
    referral: Referral,
    consent: CandidateConsent,
    claimScope: ClaimScope,
    reward: RewardTracking,
    referrals: [Referral],
    rewards: [RewardTracking],
    bypassFlags: [HireBypassFlag],
  };
  const models = {
    Organization,
    RecruiterProfile,
    Mandate,
    CandidateProfile,
    CandidateConsent,
    ClaimScope,
    RewardTracking,
    HireBypassFlag,
    Referral,
  };
  // Non-enumerable, so `$scalars` returns columns only and relations have to be asked for
  for (const row of Object.values(models)) {
    for (const [name, value] of Object.entries(relations)) {
      Object.defineProperty(row, name, { value, enumerable: false });
    }
  }
  return models;
}

/** Encodes dates the way the engine sends them. */
const encode = (value: any) =>
  value instanceof Date ? { $type: 'DateTime', value: value.toISOString() } : value;

/** Returns the parts of a row that a generated query selects. */
function pick(row: any, selection: Record<string, any>): any {
  if (Array.isArray(row)) return row.map((item) => pick(item, selection));
  if (row === null || row === undefined) return null;
  const out: Row = {};
  if (selection.$scalars) {
    for (const [key, value] of Object.entries(row)) out[key] = encode(value);
  }
  for (const [key, wanted] of Object.entries(selection)) {
    if (key.startsWith('$')) continue;
    if (wanted === false) delete out[key];
    else if (wanted === true) out[key] = encode(row[key] ?? null);
    else if (key.startsWith('_')) {
      // _count comes back as numbers, _sum as decimals
      const one = key === '_count' ? 1 : { $type: 'Decimal', value: '1' };
      out[key] = Object.fromEntries(Object.keys(wanted.selection).map((k) => [k, one]));
    } else out[key] = pick(row[key], wanted.selection);
  }
  return out;
}

function createPrisma(referralStatus = 'PENDING_CONSENT'): PrismaService {
  const rows = buildRows(referralStatus);
  const prisma = new PrismaService();
  const engine = (prisma as any)._engine;

  const answer = ({ modelName, action, query }: any) => {
    const row = rows[modelName];
    let result: any;
    if (action === 'groupBy') result = [];
    else if (action === 'aggregate') result = pick({}, query.selection);
    else if (action === 'findMany') result = row ? [pick(row, query.selection)] : [];
    else if (action.endsWith('Many')) result = { count: 1 };
    else result = row ? pick(row, query.selection) : null;
    return { data: { [action]: result } };
  };
  engine.start = async () => undefined;
  engine.request = async (query: any) => answer(query);
  engine.requestBatch = async (queries: any[]) => queries.map(answer);
  engine.transaction = async () => ({ id: 'tx-1', payload: {} });
  return prisma;
}

describe('consentToken exposure', () => {
  const originalUrl = process.env.DATABASE_URL;
  let email: { sendConsentRequest: jest.Mock; sendReferralStatusUpdate: jest.Mock };
  let notifications: any;

  beforeAll(() => {
    Logger.overrideLogger(false);
    // Nothing should connect. If something does, it must not reach a real database
    process.env.DATABASE_URL = 'postgresql://unused:unused@127.0.0.1:1/unused';
  });
  afterAll(() => {
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  });

  beforeEach(() => {
    email = {
      sendConsentRequest: jest.fn().mockResolvedValue(true),
      sendReferralStatusUpdate: jest.fn().mockResolvedValue(true),
    };
    notifications = { create: jest.fn().mockResolvedValue({}) };
  });

  const referrals = (prisma: PrismaService) =>
    new ReferralsService(prisma, email as any, notifications);
  const mandates = (prisma: PrismaService) =>
    new MandatesService(prisma, email as any, notifications, {} as any, {} as any);
  const hireDetection = (prisma: PrismaService) =>
    new HireDetectionService(prisma, email as any, notifications);
  const portal = (prisma: PrismaService) =>
    new CandidatePortalService(prisma, {} as any, notifications, email as any);

  const scout = { id: 'rec-1', auth0Sub: 'auth0|rec-1', userType: 'RECRUITER' };
  const company = { id: 'user-1', orgId: 'org-1', userType: 'COMPANY_ADMIN', role: 'ADMIN' };

  it('would notice the token if a query asked for it', async () => {
    const row = await createPrisma().referral.findFirst({ omit: { consentToken: false } });
    expect(row?.consentToken).toBe(TOKEN);
  });

  it('leaves the token out of referral queries, nested relations, updates and transactions', async () => {
    const prisma = createPrisma();
    const results = await Promise.all([
      prisma.referral.findMany(),
      prisma.referral.findFirst({ include: { mandate: true } }),
      prisma.recruiterProfile.findMany({ include: { referrals: true } }),
      prisma.rewardTracking.findMany({ include: { referral: true } }),
      prisma.referral.update({ where: { id: 'ref-1' }, data: { status: 'HIRED' } }),
      prisma.$transaction([prisma.referral.findMany()]),
      prisma.$transaction((tx) => tx.referral.findMany()),
    ]);
    for (const result of results) {
      expect(JSON.stringify(result)).toContain('ref-1');
      expect(JSON.stringify(result)).not.toContain('consentToken');
    }
  });

  const responses: {
    who: string;
    name: string;
    status?: string;
    load: (prisma: PrismaService) => Promise<unknown>;
  }[] = [
    { who: 'scout', name: 'referral list', load: (p) => referrals(p).getMyReferrals('rec-1') },
    { who: 'scout', name: 'dashboard', load: (p) => new RecruiterService(p).getDashboard('rec-1') },
    {
      who: 'scout',
      name: 'rewards',
      load: (p) => new RewardsService(p).getRecruiterRewards('auth0|rec-1'),
    },
    {
      who: 'scout',
      name: 'search',
      load: (p) => new SearchService(p).searchForUser(scout as any, 'Asha'),
    },
    {
      who: 'scout',
      name: 'notifications',
      load: (p) => new NotificationsService(p, email as any).findAll(scout),
    },
    {
      who: 'company',
      name: 'mandate referrals',
      load: (p) => mandates(p).getMandateReferrals('org-1', 'mandate-1'),
    },
    {
      who: 'company',
      name: 'dashboard',
      load: (p) => new AnalyticsService(p, { get: () => undefined } as any).getOverview('org-1'),
    },
    {
      who: 'company',
      name: 'referral status update',
      status: 'ACTIVATED',
      load: (p) => mandates(p).updateReferralStatus('org-1', 'mandate-1', 'ref-1', 'SHORTLISTED'),
    },
    {
      who: 'company',
      name: 'referral selection',
      status: 'ACTIVATED',
      load: (p) => mandates(p).updateReferralStatus('org-1', 'mandate-1', 'ref-1', 'SELECTED'),
    },
    {
      who: 'company',
      name: 'candidates',
      load: (p) => new CandidatesService(p).findAll('org-1', {} as any),
    },
    {
      who: 'company',
      name: 'rewards',
      load: (p) => new RewardsService(p).getCompanyRewards('org-1'),
    },
    {
      who: 'company',
      name: 'bypass flags',
      load: (p) => hireDetection(p).getBypassFlags({ orgId: 'org-1' }),
    },
    {
      who: 'company',
      name: 'notifications',
      load: (p) => new NotificationsService(p, email as any).findAll(company),
    },
    {
      who: 'support',
      name: 'recruiter detail',
      load: (p) => new PlatformMarketplaceService(p, {} as any).getRecruiterDetail('rec-1'),
    },
  ];

  it.each(responses)('is absent from the $who $name response', async ({ load, status }) => {
    const json = JSON.stringify(await load(createPrisma(status)));
    // The referral has to be in the response, or the checks below prove nothing
    expect(json).toContain(CANDIDATE_NAME);
    expect(json).not.toContain(TOKEN);
    expect(json).not.toContain('consentToken');
  });

  it('still emails the token to the candidate when a scout resends consent, without returning it', async () => {
    const response = await referrals(createPrisma()).resendConsent('rec-1', 'ref-1');

    expect(email.sendConsentRequest).toHaveBeenCalledWith(
      expect.objectContaining({ toEmail: 'asha@example.com', consentToken: TOKEN }),
    );
    expect(response.success).toBe(true);
    expect(JSON.stringify(response)).not.toContain(TOKEN);
  });

  it('resends from the referral itself when there is no consent row', async () => {
    const prisma = createPrisma();
    const engine = (prisma as any)._engine;
    const request = engine.request;
    engine.request = async (query: any) => {
      const response = await request(query);
      if (query.action === 'findFirst' && response.data.findFirst?.consent) {
        response.data.findFirst.consent = null;
      }
      return response;
    };

    await referrals(prisma).resendConsent('rec-1', 'ref-1');

    expect(email.sendConsentRequest).toHaveBeenCalledWith(
      expect.objectContaining({ consentToken: TOKEN }),
    );
  });

  it('still gives candidates the token for their own pending consents', async () => {
    const service = portal(createPrisma());
    jest.spyOn(service as any, 'consolidateCandidateProfiles').mockResolvedValue(['cand-1']);

    const [consent] = await service.getPendingConsents('cand-1');

    expect(consent.consentToken).toBe(TOKEN);
  });
});
