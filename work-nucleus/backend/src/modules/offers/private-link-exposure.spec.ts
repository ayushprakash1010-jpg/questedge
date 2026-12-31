/**
 * Whoever holds an offer's or a joining record's candidateToken can act as the candidate, so
 * company staff must never receive it. See consent-token-exposure.spec.ts for the same rule on
 * referrals, and for how the engine works.
 */
import { Logger } from '@nestjs/common';
import { createEnginePrisma } from '../../../test/mocks/prisma-engine';
import { PrismaService } from '../../prisma/prisma.service';
import { CandidatesService } from '../candidates/candidates.service';
import { JoiningService } from '../joining/joining.service';
import { OffersService } from './offers.service';
import { OfferESignService } from './services/offer-esign.service';

const OFFER_TOKEN = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6offer-secret';
const JOINING_TOKEN = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6joining-secret';
const PROVIDER_LINK = 'https://esign.example/sign/secret';

function buildRows() {
  const at = new Date('2026-12-29T10:00:00Z');
  const Candidate = { id: 'cand-1', orgId: 'org-1', name: 'Asha Rao', email: 'asha@example.com' };
  const CandidateApplication = { id: 'app-1', candidateId: 'cand-1', status: 'SELECTED', appliedAt: at };
  const Offer = {
    id: 'offer-1',
    orgId: 'org-1',
    status: 'SENT',
    generatedDocUrl: 'offers/offer-1.pdf',
    candidateToken: OFFER_TOKEN,
    acceptCodeHash: 'code-secret',
    acceptCodeAttempts: 0,
    acceptedIp: '203.0.113.7',
    acceptedUserAgent: 'Firefox',
    createdAt: at,
  };
  const CandidateJoining = {
    id: 'join-1',
    offerId: 'offer-1',
    status: 'IN_PROGRESS',
    candidateToken: JOINING_TOKEN,
    submissions: { pan: { status: 'SUBMITTED', fileUrl: 'joining/doc/pan.pdf' } },
    createdAt: at,
  };
  const JoiningChecklist = { id: 'list-1', orgId: 'org-1', items: [{ key: 'pan', owner: 'CANDIDATE' }] };
  const ESignRequest = { id: 'esign-1', offerId: 'offer-1', status: 'SENT', sentAt: at };
  const models: Record<string, any> = {
    ESignRequest,
    Candidate,
    CandidateApplication,
    Offer,
    CandidateJoining,
    JoiningChecklist,
  };
  const relations = {
    candidate: Candidate,
    applications: [CandidateApplication],
    application: CandidateApplication,
    offer: Offer,
    joining: CandidateJoining,
    checklist: JoiningChecklist,
    docVersions: [{ id: 'doc-1', s3Key: 'offers/offer-1.pdf' }],
    mandate: null,
    hiringPlan: null,
    organization: { id: 'org-1', name: 'Acme' },
  };
  for (const row of Object.values(models)) {
    for (const [name, value] of Object.entries(relations)) {
      Object.defineProperty(row, name, { value, enumerable: false });
    }
  }
  return models;
}

describe('private offer and joining links', () => {
  const originalUrl = process.env.DATABASE_URL;
  let prisma: PrismaService;
  let notifications: { create: jest.Mock; createForCandidate: jest.Mock };
  let email: { sendNotificationEmail: jest.Mock };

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
    prisma = createEnginePrisma(buildRows());
    notifications = { create: jest.fn(), createForCandidate: jest.fn() };
    email = { sendNotificationEmail: jest.fn(async () => true) };
  });

  const offers = () => new OffersService(prisma, {} as any, {} as any);
  const joining = () => new JoiningService(prisma, {} as any, undefined, email as any);
  const esign = (provider: object) =>
    new OfferESignService(
      prisma,
      { getProviderForOrg: async () => provider } as any,
      { getBuffer: async () => Buffer.from('pdf') } as any,
      {} as any,
      { enqueue: jest.fn() } as any,
      {} as any,
      notifications as any,
      email as any,
    );

  it('would notice a token if a query asked for it', async () => {
    const offer = await prisma.offer.findFirst({
      omit: { candidateToken: false },
      include: { joining: { omit: { candidateToken: false } } },
    });
    expect([offer?.candidateToken, offer?.joining?.candidateToken]).toEqual([
      OFFER_TOKEN,
      JOINING_TOKEN,
    ]);
  });

  const responses: [string, () => Promise<unknown>][] = [
    ['offer list', () => offers().list('org-1')],
    ['offer', () => offers().findOne('org-1', 'offer-1')],
    ['withdrawn offer', () => offers().revoke('org-1', 'offer-1')],
    ['candidates list', () => new CandidatesService(prisma).findAll('org-1', {} as any)],
    ['joining list', () => joining().listForOrg('org-1')],
    ['joining record', () => joining().findOneForOrg('org-1', 'join-1')],
    ["candidate's joining record", () => joining().findByCandidateApp('org-1', 'app-1')],
    [
      'reviewed document',
      () =>
        joining().reviewItem('org-1', 'join-1', { itemKey: 'pan', decision: 'APPROVED' } as any),
    ],
    [
      'any nested query',
      () =>
        prisma.candidateApplication.findMany({ include: { offer: { include: { joining: true } } } }),
    ],
  ];

  it.each(responses)('are not in the %s staff receive', async (_name, load) => {
    const json = JSON.stringify(await load());
    // The record has to be in the response, or the check below proves nothing
    expect(json).toMatch(/offer-1|join-1|app-1/);
    expect(json).not.toMatch(/secret|candidateToken|acceptCode/);
  });

  it('are not returned when staff send an offer, in either signing mode', async () => {
    const failing = { createSignRequest: async () => Promise.reject(new Error('not configured')) };
    const working = {
      createSignRequest: async () => ({ providerReqId: 'req-1', signUrl: PROVIDER_LINK }),
    };
    for (const provider of [failing, working]) {
      const response = await esign(provider).initiate('org-1', 'offer-1');
      expect(response.message).toContain('Offer sent');
      expect(JSON.stringify(response)).not.toMatch(/secret/);
    }
  });

  it('go to the candidate by email when staff send the onboarding link', async () => {
    const response = await joining().sendLink('org-1', 'join-1');

    expect(response).toEqual({ sentTo: 'a***@example.com' });
    const [to, , , link] = email.sendNotificationEmail.mock.calls[0];
    expect([to, link]).toEqual(['asha@example.com', `/joining/${JOINING_TOKEN}`]);
  });

  it('are reported as not sent when the email fails', async () => {
    email.sendNotificationEmail.mockResolvedValue(false);
    await expect(joining().sendLink('org-1', 'join-1')).rejects.toThrow("couldn't email");
  });

  it('show who signed only in the offer itself, not in lists', async () => {
    expect(await offers().findOne('org-1', 'offer-1')).toMatchObject({ acceptedIp: '203.0.113.7' });
    expect(JSON.stringify(await offers().list('org-1'))).not.toContain('203.0.113.7');
  });
});
