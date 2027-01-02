import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { savingClient } from '../../test/mocks/prisma-rows';
import { AiMatchingService } from '../modules/ai-matching/ai-matching.service';
import { CandidatePortalService } from '../modules/candidate-portal/candidate-portal.service';
import { ExternalJobsService } from '../modules/external-jobs/external-jobs.service';
import { MandatesService } from '../modules/mandates/mandates.service';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { PublicApplyService } from '../modules/public-apply/public-apply.service';
import { ReferralsService } from '../modules/referrals/referrals.service';

/**
 * `_` and `%` are allowed in email addresses, but Postgres reads them as wildcards in ILIKE. Each
 * test looks for one address through a real service, next to a lookalike a wildcard would match.
 */
const ADDRESSES = [
  { wildcard: '_', email: 'a_rao@example.com', lookalike: 'asrao@example.com' },
  { wildcard: '%', email: 'a%rao@example.com', lookalike: 'a.shah.rao@example.com' },
];

const PLACEHOLDER = 'auth0|me@placeholder.com';
const file: any = { originalname: 'cv.pdf', buffer: Buffer.from('%PDF') };
const TABLES = ['candidateProfile', 'candidate', 'candidateApplication'];

/** Everyone in `people` has an account, a company record and a guest application with one id. */
function setup(people: { id: string; email: string }[]) {
  const mandate = {
    id: 'job-1',
    orgId: 'org-1',
    publicSlug: 'area-manager',
    title: 'Area Manager',
    status: 'ACTIVE',
    acceptsDirectApply: true,
    acceptsReferrals: true,
    participationType: 'OPEN',
    applicationDeadline: null,
    ownershipPeriodDays: 90,
    organization: { id: 'org-1', name: 'Acme', users: [] },
  };
  const profiles = people.map((person) => ({
    ...person,
    name: 'Asha Rao',
    auth0Sub: null,
    emailHash: `hash-${person.id}`,
    resumeUrl: null,
  }));
  const candidates = people.map((person) => ({ ...person, orgId: 'org-1', name: 'Asha Rao' }));
  const data: Record<string, any[]> = {
    mandate: [mandate],
    candidateProfile: [
      ...profiles,
      { id: 'me', auth0Sub: 'auth0|me', name: 'Asha', email: PLACEHOLDER, emailHash: 'hash-me' },
    ],
    candidate: candidates,
    candidateApplication: candidates.map((candidate) => ({
      id: candidate.id,
      candidateId: candidate.id,
      candidate,
      candidateProfileId: null,
      referralId: null,
      guestConfirmTokenHash: null,
      sourceType: 'DIRECT_APPLICATION',
      status: 'ACTIVE',
    })),
    referral: [],
    recruiterProfile: [{ id: 'scout-1', auth0Sub: 'auth0|scout', email: 'meera@example.com' }],
    jobPublishing: [
      {
        id: 'pub-1',
        publicSlug: 'area-manager',
        status: 'PUBLISHED',
        orgId: 'org-1',
        hiringPlanId: 'plan-1',
        hiringPlan: {
          title: 'Area Manager',
          status: 'ACTIVE',
          organization: { name: 'Acme' },
          pipelineStages: [],
        },
      },
    ],
  };
  const prisma = savingClient(data);
  prisma.candidateProfile.delete = jest.fn(async ({ where }: any) => {
    data.candidateProfile.splice(
      data.candidateProfile.findIndex((row) => row.id === where.id),
      1,
    );
  });

  // Whom each search by email found
  const found: string[][] = [];
  for (const table of TABLES) {
    for (const method of ['findFirst', 'findMany']) {
      const search = prisma[table][method];
      prisma[table][method] = jest.fn(async (args: any) => {
        const rows = await search(args);
        if (JSON.stringify(args?.where ?? {}).includes('insensitive')) {
          found.push([rows].flat().filter(Boolean).map((row) => row.id));
        }
        return rows;
      });
    }
  }
  const recordsOf = (id: string) =>
    JSON.stringify(TABLES.map((table) => data[table].filter((row) => row.id === id)));

  const files: any = { uploadResume: jest.fn(async () => 'resumes/cv.pdf'), deleteFile: jest.fn() };
  const emails: any = {
    sendApplicationConfirmation: jest.fn(async () => true),
    sendConsentRequest: jest.fn(async () => true),
  };
  const queue: any = { enqueue: jest.fn(async () => undefined) };
  const notifications: any = { create: jest.fn() };
  const mandates = new MandatesService(
    prisma,
    emails,
    notifications,
    {} as any,
    { onMandateStatusChange: jest.fn() } as any,
    files,
  );
  jest.spyOn(mandates, 'ensureMandatePipelineSetup').mockResolvedValue({
    mandate,
    backingPlanId: 'plan-1',
    stages: [{ id: 'stage-1', name: 'Sourced' }],
  } as any);

  return {
    data,
    prisma,
    found,
    recordsOf,
    mandates,
    portal: new CandidatePortalService(prisma, {} as any, notifications, emails),
    matching: new AiMatchingService(prisma, { get: () => undefined } as any),
    externalJobs: new ExternalJobsService(prisma, {} as any, {} as any, {} as any),
    notifications: new NotificationsService(prisma, emails),
    publicApply: new PublicApplyService(prisma, files, queue, emails),
    referrals: new ReferralsService(prisma, emails, notifications),
  };
}

type Setup = ReturnType<typeof setup>;

interface Lookup {
  name: string;
  run: (app: Setup, email: string) => Promise<unknown>;
  /** What each search finds when the person is there. One search that finds them, by default. */
  finds?: string[][];
  /** The error when nobody has the address, if there is one. */
  otherwise?: string;
}

const LOOKUPS: Lookup[] = [
  {
    name: 'signing up, and adding earlier guest applications',
    run: ({ portal }, email) => portal.upsertProfile('auth0|new', email, { name: 'Asha' } as any, true),
    finds: [['person'], ['person']],
  },
  {
    name: 'signing up twice at the same moment',
    run: ({ portal, prisma, data }, email) => {
      const saved = data.candidateProfile.splice(0);
      prisma.candidateProfile.create.mockImplementationOnce(async () => {
        data.candidateProfile.push(...saved);
        throw Object.assign(new Error('Already saved'), { code: 'P2002' });
      });
      return portal.upsertProfile('auth0|new', email, { name: 'Asha' } as any, true);
    },
    finds: [[], ['person'], ['person']],
    otherwise: 'Already saved',
  },
  {
    name: 'opening an account for the first time',
    run: ({ portal }, email) => portal.getMyProfile('auth0|new', email, true),
    finds: [['person'], []],
    otherwise: 'Candidate profile not found',
  },
  {
    name: 'confirming an email',
    run: ({ portal, data }, email) =>
      portal['saveConfirmedEmail'](data.candidateProfile.at(-1), email),
  },
  {
    name: 'merging accounts of one person',
    run: ({ portal, data }, email) => {
      data.candidateProfile.at(-1).email = email;
      return portal.consolidateCandidateProfiles('me', true);
    },
  },
  {
    name: 'finding duplicate accounts to erase',
    run: ({ portal }, email) =>
      portal['findDuplicateProfiles']({ id: 'me', email }, true, true),
  },
  {
    name: 'finding company records to erase or export',
    run: ({ portal, prisma }, email) =>
      prisma.candidate.findMany({ where: portal['companyRecordsOf'](['me'], email, true) }),
  },
  {
    name: 'checking whether a company already uses an unconfirmed email',
    run: ({ portal }, email) =>
      portal['companyRecordContact'](
        'org-1',
        { id: 'me', email: PLACEHOLDER, unverifiedEmail: email },
        null,
        false,
      ),
  },
  {
    name: 'checking the match of a person before referring them',
    run: ({ matching }, email) =>
      matching.preflightCheck({ mandateId: 'job-1', candidateEmail: email } as any, {
        orgId: 'org-1',
        userType: 'COMPANY_ADMIN',
      }),
  },
  {
    name: 'opening external jobs',
    run: ({ externalJobs }, email) =>
      externalJobs.resolveCandidateId({ email, emailVerified: true }),
  },
  {
    name: 'applying to a job as a guest',
    run: ({ mandates }, email) =>
      mandates.applyToPublicMandate('area-manager', { name: 'Asha Rao', email } as any, file),
    finds: [['person'], ['person']],
  },
  {
    name: 'copying a referred person into the company records',
    run: ({ mandates, prisma, data }, email) => {
      prisma.candidateApplication.create.mockResolvedValueOnce({ id: 'app-1' });
      data.referral.push({
        id: 'ref-1',
        mandateId: 'job-1',
        status: 'CANDIDATE_ACCEPTED',
        consents: [{ status: 'ACCEPTED' }],
        candidateProfile: { id: 'me', name: 'Asha Rao', email },
        recruiter: { id: 'scout-1', name: 'Meera' },
      });
      return mandates.getPipeline('org-1', 'job-1');
    },
  },
  {
    name: 'working out who is reading their notifications',
    run: ({ notifications }, email) =>
      notifications['resolveCandidateIdentity']({ email, emailVerified: true }, false),
  },
  {
    name: 'listing application notifications',
    run: ({ notifications, prisma }, email) =>
      prisma.candidateApplication.findMany({
        where: { OR: notifications['buildCandidateAppOrClauses']([], [email]) },
      }),
  },
  {
    name: 'applying to a published hiring plan',
    run: ({ publicApply }, email) =>
      publicApply.submitApplication('area-manager', { name: 'Asha Rao', email } as any, file),
    finds: [['person'], ['person']],
  },
  {
    name: 'referring a person',
    run: ({ referrals }, email) =>
      referrals.createReferral('auth0|scout', {
        mandateId: 'job-1',
        candidateName: 'Asha Rao',
        candidateEmail: email,
      } as any),
  },
];

describe.each(ADDRESSES)('looking someone up by an email with "$wildcard"', ({ email, lookalike }) => {
  const other = { id: 'other', email: lookalike };
  // Saved by a company with capital letters, which must not matter
  const person = { id: 'person', email: email.replace('rao@example', 'Rao@Example') };

  it.each(LOOKUPS)('$name: leaves a lookalike address alone', async ({ run, otherwise }) => {
    const app = setup([other]);
    const before = app.recordsOf('other');

    const error = await run(app, email).then(
      () => undefined,
      (err) => err.message,
    );

    expect(error).toEqual(otherwise ? expect.stringContaining(otherwise) : undefined);
    expect(app.found.length).toBeGreaterThan(0);
    expect(app.found.flat()).toEqual([]);
    expect(app.recordsOf('other')).toBe(before);
  });

  it.each(LOOKUPS)('$name: finds the person, in any case', async ({ run, finds }) => {
    const app = setup([other, person]);
    const before = app.recordsOf('other');

    await run(app, email);

    expect(app.found).toEqual(finds ?? [['person']]);
    expect(app.recordsOf('other')).toBe(before);
  });
});

it('never compares an email with a case-insensitive `equals`, which reads wildcards', () => {
  const source = join(__dirname, '..');
  const wildcards = readdirSync(source, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts') && !path.endsWith('.spec.ts'))
    .filter((path) =>
      /email\w*: \{[^}]*equals:[^}]*insensitive/i.test(readFileSync(join(source, path), 'utf8')),
    );

  expect(wildcards).toEqual([]);
});
