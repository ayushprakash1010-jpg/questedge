import { prismaTable } from '../../test/mocks/prisma-rows';
import { AiMatchingService } from '../modules/ai-matching/ai-matching.service';
import { CandidatePortalService } from '../modules/candidate-portal/candidate-portal.service';
import { MandatesService } from '../modules/mandates/mandates.service';
import { SearchService } from '../modules/search/search.service';

const role = (title: string, overrides: Record<string, unknown> = {}) => ({
  id: title,
  title,
  status: 'ACTIVE',
  description: '',
  participationType: 'OPEN',
  acceptsDirectApply: true,
  applicationDeadline: null,
  hideClientIdentity: false,
  displayCompanyName: null,
  clientCompanyId: null,
  clientCompany: null,
  mandatorySkills: [],
  preferredSkills: [],
  participations: [],
  organization: { id: 'org-1', name: 'Example Works', users: [{ isDemoAccount: false }] },
  ...overrides,
});

/** Every place that lists roles to people who were not invited to them. */
function listings(mandates: unknown[], { viewerIsDemo = false, q = '' } = {}) {
  const empty = prismaTable([]);
  const prisma: any = {
    mandate: prismaTable(mandates as any[]),
    mandateParticipation: empty,
    savedJob: empty,
    referral: empty,
    candidateApplication: empty,
    candidateProfile: prismaTable([{ id: 'profile-1', isDemoAccount: viewerIsDemo, skills: [] }]),
  };
  const none = {} as any;
  const jobs = new MandatesService(prisma, none, none, none, none);
  const portal = new CandidatePortalService(prisma, none, none);
  const ai = new AiMatchingService(prisma, { get: () => undefined } as any);
  const search = new SearchService(prisma);
  const viewer = { isDemoAccount: viewerIsDemo };
  const filter = { q } as any;
  const titles = (rows: any[]) => rows.map((row) => row.title).sort();

  return {
    'public job list': async () => titles((await jobs.publicDiscover(filter)).data),
    'scout job list': async () =>
      titles((await jobs.discover('scout-1', filter, viewerIsDemo)).data),
    'scout search': async () => {
      const user = { ...viewer, id: 'scout-1', userType: 'RECRUITER' };
      return titles((await search.searchForUser(user, q)).mandates);
    },
    'candidate job list': async () =>
      titles((await portal.discoverJobs('profile-1', filter, viewerIsDemo)).data),
    'candidate search': async () => {
      const user = { ...viewer, id: 'profile-1', userType: 'CANDIDATE' };
      return titles((await search.searchForUser(user, q)).jobs);
    },
    'AI recommendations': async () => {
      const matches = await ai.getRecommendationsForCandidate('profile-1');
      return titles(matches.map((match) => match.mandate));
    },
  };
}

type Listing = keyof ReturnType<typeof listings>;

describe('roles that are not for everyone', () => {
  const mandates = [
    role('Open role'),
    role('Invited role', { participationType: 'INVITE_ONLY' }),
    role('Joined role', {
      participationType: 'INVITE_ONLY',
      participations: [{ recruiterId: 'scout-1', status: 'ACTIVE' }],
    }),
    role('Left role', {
      participationType: 'INVITE_ONLY',
      participations: [{ recruiterId: 'scout-1', status: 'WITHDRAWN' }],
    }),
    role('Demo role', {
      organization: { id: 'org-2', name: 'Sample Works', users: [{ isDemoAccount: true }] },
    }),
  ];

  it.each<[Listing, string[]]>([
    ['public job list', ['Open role']],
    ['scout job list', ['Joined role', 'Open role']],
    ['scout search', ['Joined role', 'Open role']],
    ['candidate job list', ['Open role']],
    ['candidate search', ['Open role']],
    ['AI recommendations', ['Open role']],
  ])('%s leaves out invite-only and demo roles', async (place, expected) => {
    expect(await listings(mandates, { q: 'role' })[place]()).toEqual(expected);
  });

  it.each<[Listing, string[]]>([
    ['public job list', ['Open role']],
    ['scout job list', ['Demo role', 'Joined role', 'Open role']],
    ['scout search', ['Demo role', 'Joined role', 'Open role']],
    ['candidate job list', ['Demo role', 'Open role']],
    ['candidate search', ['Demo role', 'Open role']],
    ['AI recommendations', ['Demo role', 'Open role']],
  ])('%s for a demo account', async (place, expected) => {
    const shown = listings(mandates, { q: 'role', viewerIsDemo: true });
    expect(await shown[place]()).toEqual(expected);
  });
});

it('every list drops a role when its last day ends in India', async () => {
  const mandates = [
    role('Role open until tomorrow', { applicationDeadline: new Date(Date.now() + 86_400_000) }),
    role('Role that ended a minute ago', { applicationDeadline: new Date(Date.now() - 60_000) }),
  ];
  for (const [place, show] of Object.entries(listings(mandates, { q: 'role' }))) {
    expect({ [place]: await show() }).toEqual({
      [place]: ['Role open until tomorrow'],
    });
  }
});

describe('searching by employer name', () => {
  const client = (name: string) => ({ clientCompanyId: name, clientCompany: { id: name, name } });
  const mandates = [
    role('Named', client('Bright Retail')),
    role('Renamed', { ...client('Bright Retail'), displayCompanyName: 'Growth Partner' }),
    role('Hidden', { ...client('Bright Retail'), hideClientIdentity: true }),
    role('Direct'),
  ];
  const searchable: Listing[] = [
    'public job list',
    'scout job list',
    'scout search',
    'candidate job list',
    'candidate search',
  ];

  it.each(searchable)('%s matches only the name it shows', async (place) => {
    const find = (q: string) => listings(mandates, { q })[place]();
    expect(await find('bright retail')).toEqual(['Named']);
    expect(await find('growth partner')).toEqual(['Renamed']);
    // The posting account is only shown on its own roles.
    expect(await find('example works')).toEqual(['Direct']);
  });
});
