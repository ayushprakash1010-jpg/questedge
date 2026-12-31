import { prismaClient, prismaTable } from '../../../test/mocks/prisma-rows';
import { AiMatchingController } from '../ai-matching/ai-matching.controller';
import { AiMatchingService } from '../ai-matching/ai-matching.service';
import { CandidatePortalService } from '../candidate-portal/candidate-portal.service';
import { MandatesService } from './mandates.service';

/**
 * The rule: an invite-only role doesn't exist for anyone who hasn't joined it, even with its ID.
 * The company that posted it reads it through its own, separate endpoints.
 */
function setup(participationType: string) {
  const mandate = {
    id: 'mandate-1',
    orgId: 'org-1',
    title: 'Backend Engineer',
    status: 'ACTIVE',
    participationType,
    mandatorySkills: ['Go'],
    preferredSkills: [],
    hideClientIdentity: false,
    organization: { id: 'org-1', name: 'Acme' },
  };
  const participation = {
    id: 'part-1',
    mandateId: 'mandate-1',
    status: 'ACTIVE',
    recruiter: { id: 'rec-joined', auth0Sub: 'auth0|joined' },
  };
  const participations = prismaTable([participation]);
  const candidate = { id: 'cand-1', auth0Sub: 'auth0|cand', name: 'Asha Rao', skills: ['Go'] };
  const prisma = prismaClient({
    mandate: prismaTable([mandate]),
    candidateProfile: prismaTable([candidate]),
    mandateParticipation: {
      ...participations,
      // By scout and role together
      findUnique: jest.fn(async ({ where }: any) =>
        where.mandateId_recruiterId.recruiterId === 'rec-joined' ? participation : null,
      ),
    },
  });
  const ai = new AiMatchingService(prisma, { get: () => undefined } as any);
  const portal = new CandidatePortalService(prisma, {} as any, { create: jest.fn() } as any);
  jest.spyOn(portal as any, 'consolidateCandidateProfiles').mockResolvedValue(['cand-1']);
  const mandates = new MandatesService(prisma, {} as any, {} as any, {} as any, {} as any);
  const preflight = (auth0Sub?: string) =>
    ai.preflightCheck({ mandateId: 'mandate-1', candidateName: 'Asha', skills: ['Go'] } as any, {
      userType: 'RECRUITER',
      auth0Sub,
    });
  return { ai, portal, mandates, prisma, preflight };
}

type Use = (services: ReturnType<typeof setup>) => Promise<unknown>;

const OUTSIDERS: [string, Use][] = [
  ['a visitor opens it', ({ mandates }) => mandates.findForMarketplace('mandate-1')],
  ['a scout opens it', ({ mandates }) => mandates.findForMarketplace('mandate-1', 'rec-other')],
  ['a scout matches talent', ({ ai }) => ai.getTalentPoolMatchesForMandate('mandate-1', 'rec-other')],
  ['a scout checks a candidate', ({ preflight }) => preflight('auth0|other')],
  ['a scout without an ID checks a candidate', ({ preflight }) => preflight(undefined)],
  ['a candidate saves it', ({ portal }) => portal.toggleSaveJob('cand-1', 'mandate-1')],
  [
    'a candidate checks their match',
    ({ ai, prisma }) =>
      new AiMatchingController(ai, prisma).evaluateCandidateAgainstMandate(
        { auth0Sub: 'auth0|cand' },
        'mandate-1',
      ),
  ],
];
const JOINED: [string, Use][] = [
  ['opens it', ({ mandates }) => mandates.findForMarketplace('mandate-1', 'rec-joined')],
  ['matches talent', ({ ai }) => ai.getTalentPoolMatchesForMandate('mandate-1', 'rec-joined')],
  ['checks a candidate', ({ preflight }) => preflight('auth0|joined')],
];

describe('an invite-only role', () => {
  it.each(OUTSIDERS)('is not found when %s', async (_who, use) => {
    await expect(use(setup('INVITE_ONLY'))).rejects.toThrow('not found');
  });

  it('is not found when a candidate applies', async () => {
    const { portal } = setup('INVITE_ONLY');
    await expect(portal.applyDirectly('cand-1', 'mandate-1', {} as any)).rejects.toThrow(
      'Mandate not found',
    );
  });

  it.each(JOINED)('still works when a scout who joined it %s', async (_what, use) => {
    await expect(use(setup('INVITE_ONLY'))).resolves.toBeDefined();
  });

  it('is left out of saved jobs, but can still be removed from them', async () => {
    const { portal, prisma } = setup('INVITE_ONLY');
    const saved = {
      id: 'saved-1',
      candidateProfileId: 'cand-1',
      mandate: { id: 'mandate-1', participationType: 'INVITE_ONLY' },
    };
    prisma.savedJob = {
      ...prismaTable([saved]),
      findUnique: jest.fn(async () => saved),
      delete: jest.fn(async () => saved),
    };
    expect(await portal.getSavedJobs('cand-1')).toEqual([]);
    expect(await portal.toggleSaveJob('cand-1', 'mandate-1')).toEqual({ saved: false });
  });
});

describe('an open role', () => {
  it.each(OUTSIDERS)('works when %s', async (_who, use) => {
    await expect(use(setup('OPEN'))).resolves.toBeDefined();
  });
});
