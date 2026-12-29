import { DecisionType, Role, UserType } from '@prisma/client';
import { prismaTable } from '../../test/mocks/prisma-rows';
import { ApplicationsService } from '../modules/applications/applications.service';
import { CandidatePortalService } from '../modules/candidate-portal/candidate-portal.service';
import { DecisionsService } from '../modules/decisions/decisions.service';
import { MandatesController } from '../modules/mandates/mandates.controller';
import { MandatesService } from '../modules/mandates/mandates.service';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { SearchService } from '../modules/search/search.service';

/**
 * Every value candidates and scouts must never see starts with "QZ". The ones only client
 * managers may see inside the company portal start with "QZINT".
 */
const SECRET = /qz/i;
const CLIENT_DETAIL = /qzint/i;

const account = {
  id: 'org-1',
  name: 'QZACCOUNT',
  description: 'QZACCOUNT-ABOUT',
  website: 'https://qzaccount.example',
};
const agency = {
  id: 'agency-1',
  name: 'QZAGENCY',
  internalCode: 'QZINT-AGENCY-CODE',
  contactName: 'QZINT-AGENCY-CONTACT',
  contactEmail: 'qzint-agency@example.com',
  contactPhone: 'QZINT-AGENCY-PHONE',
  isActive: true,
};
const internalDetails = {
  internalCode: 'QZINT-CLIENT-CODE',
  contactName: 'QZINT-CONTACT',
  contactEmail: 'qzint-contact@example.com',
  contactPhone: 'QZINT-PHONE',
  internalNotes: 'QZINT-CLIENT-NOTES',
  isActive: true,
};
const mandateBase = {
  orgId: 'org-1',
  department: 'Sales',
  location: 'Pune',
  status: 'ACTIVE',
  acceptsDirectApply: true,
  applicationDeadline: null,
  partnerAgencyId: agency.id,
  displayCompanyName: null,
  displayCompanyDescription: null,
  showPostedVia: false,
  internalRefCode: 'QZINT-REF',
  internalNotes: 'QZINT-NOTES',
  organization: account,
  partnerAgency: agency,
};

const hiddenMandate = {
  ...mandateBase,
  id: 'mandate-hidden',
  title: 'Area Manager',
  clientCompanyId: 'client-hidden',
  hideClientIdentity: true,
  displayCompanyName: 'Confidential Lender',
  hiringManagerName: 'QZMANAGER Rao',
  hiringManagerTitle: 'QZMANAGER-TITLE',
  teamDescription: 'QZTEAM',
  clientCompany: {
    id: 'client-hidden',
    name: 'QZCLIENT Finance',
    description: 'QZCLIENT-ABOUT',
    website: 'https://qzclient.example',
    ...internalDetails,
  },
};
const visibleMandate = {
  ...mandateBase,
  id: 'mandate-visible',
  title: 'Branch Manager',
  clientCompanyId: 'client-visible',
  hideClientIdentity: false,
  hiringManagerName: 'QZMANAGER Iyer',
  clientCompany: { id: 'client-visible', name: 'Morag Finserve', ...internalDetails },
};
const directMandate = {
  ...mandateBase,
  id: 'mandate-direct',
  orgId: 'org-2',
  title: 'Office Manager',
  clientCompanyId: null,
  partnerAgencyId: null,
  hideClientIdentity: false,
  internalRefCode: null,
  internalNotes: null,
  organization: { id: 'org-2', name: 'Neon Tech' },
  clientCompany: null,
  partnerAgency: null,
};

const shownAs = [
  ['a hidden client', hiddenMandate, 'Confidential Lender'],
  ['a visible client', visibleMandate, 'Morag Finserve'],
  ['a direct employer', directMandate, 'Neon Tech'],
] as const;

const enteredAt = new Date('2026-12-01T09:00:00Z');
const applicationTo = (mandate: any, overrides: Record<string, unknown> = {}) => ({
  id: `app-${mandate.id}`,
  status: 'ACTIVE',
  candidateId: 'cand-1',
  candidateProfileId: 'profile-1',
  referralId: null,
  hiringPlanId: 'plan-1',
  mandateId: mandate.id,
  currentStageId: 'stage-1',
  appliedAt: enteredAt,
  stageEnteredAt: enteredAt,
  candidate: { id: 'cand-1', name: 'Asha Rao', email: 'asha@example.com', bgvProfiles: [] },
  // A mandate's pipeline belongs to a plan owned by the account that posted the job.
  hiringPlan: {
    id: 'plan-1',
    orgId: mandate.orgId,
    title: mandate.title,
    designation: mandate.title,
    department: 'Sales',
    organization: mandate.organization,
  },
  mandate,
  currentStage: { id: 'stage-1', name: 'Sourced', stageOrder: 1 },
  stageHistory: [
    { id: 'h-1', enteredAt, stage: { id: 'stage-1', name: 'Sourced', stageOrder: 1 } },
    { id: 'h-2', enteredAt, stage: { id: 'stage-2', name: 'Interview', stageOrder: 4 } },
  ],
  decision: null,
  offer: null,
  ...overrides,
});

/** Lets fire-and-forget work, such as drafting an email, finish. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

function expectOnlyPublicName(output: unknown, name: string) {
  const text = JSON.stringify(output);
  expect(text).toContain(name);
  expect(text).not.toMatch(SECRET);
}

describe.each(shownAs)('messages after applying to %s', (_label, mandate, name) => {
  const application = applicationTo(mandate);

  it('names only the public employer in stage, rejection and selection updates', async () => {
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const prisma: any = {
      candidateApplication: prismaTable([application]),
      candidateStageHistory: prismaTable([]),
      hiringPlan: prismaTable([]),
      pipelineStage: prismaTable([
        { id: 'stage-2', hiringPlanId: 'plan-1', name: 'Interview', stageOrder: 4 },
      ]),
      $transaction: jest.fn((run: any) => run(prisma)),
    };
    const service = new ApplicationsService(
      prisma,
      {} as any,
      {} as any,
      undefined,
      notifications as any,
    );

    await service.moveCandidate(application.id, { targetStageId: 'stage-2' } as any);
    await service.updateStatus(application.id, { status: 'REJECTED' } as any);
    await service.updateStatus(application.id, { status: 'SELECTED' } as any);

    const messages = notifications.create.mock.calls.map(([message]) => message);
    expect(messages.map((message) => message.type)).toEqual([
      'PIPELINE_STAGE_MOVED',
      'DECISION_REJECTED',
      'DECISION_SELECTED',
    ]);
    for (const message of messages) expectOnlyPublicName(message, name);
  });

  it.each([DecisionType.SELECTED, DecisionType.REJECTED])(
    'names only the public employer in %s decision emails',
    async (decision) => {
      const notifications = { create: jest.fn().mockResolvedValue({}) };
      const saved = { id: 'dec-1', applicationId: application.id, decision, application };
      const prisma: any = {
        candidateApplication: prismaTable([application]),
        candidateStageHistory: prismaTable([]),
        hiringPlan: prismaTable([]),
        orgSettings: prismaTable([]),
        selectionDecision: prismaTable([saved]),
        $transaction: jest.fn((run: any) => run(prisma)),
      };
      const service = new DecisionsService(
        prisma,
        { get: () => undefined } as any,
        undefined,
        undefined,
        undefined,
        notifications as any,
      );

      await service.makeDecision(application.id, 'user-1', { decision } as any);
      await settle();
      const drafts = prisma.selectionDecision.update.mock.calls
        .map(([args]: any) => args.data.communicationDraft)
        .filter(Boolean);
      expect(drafts).toHaveLength(1);
      expectOnlyPublicName(drafts, name);

      await service.markCommunicationSent(application.id);
      expectOnlyPublicName(notifications.create.mock.calls[0][0].body, name);
    },
  );

  it('names only the public employer in the candidate and scout notification feeds', async () => {
    const profile = { id: 'profile-1', email: 'asha@example.com' };
    const referral = (id: string, status: string) => ({
      id,
      status,
      recruiterId: 'scout-1',
      candidateProfileId: 'profile-1',
      createdAt: enteredAt,
      updatedAt: enteredAt,
      mandate,
      recruiter: { name: 'Ravi Scout' },
      candidateProfile: { name: 'Asha Rao' },
      reward: null,
      consent: null,
    });
    const consent = (status: string) => ({
      id: `consent-${status}`,
      status,
      candidateProfileId: 'profile-1',
      requestedAt: enteredAt,
      referral: referral('ref-consent', status),
    });
    const prisma: any = {
      candidateProfile: prismaTable([profile]),
      candidateApplication: prismaTable([
        application,
        applicationTo(mandate, { id: 'app-new', stageHistory: [] }),
        applicationTo(mandate, { id: 'app-no', status: 'REJECTED' }),
        applicationTo(mandate, { id: 'app-yes', status: 'SELECTED' }),
      ]),
      candidateConsent: prismaTable(['PENDING', 'ACCEPTED', 'DECLINED'].map(consent)),
      referral: prismaTable(
        ['PENDING_CONSENT', 'CANDIDATE_DECLINED', 'INTERVIEW', 'REJECTED', 'SELECTED'].map(
          (status) => referral(`ref-${status}`, status),
        ),
      ),
      mandateParticipation: prismaTable([
        { id: 'p-1', recruiterId: 'scout-1', status: 'ACTIVE', joinedAt: enteredAt, mandate },
      ]),
    };
    const service = new NotificationsService(prisma, {} as any);

    const candidateFeed = await service.findAll(
      { ...profile, userType: 'CANDIDATE' },
      { limit: 100 },
    );
    const scoutFeed = await service.findAll(
      { id: 'scout-1', email: 'asha@example.com', userType: 'RECRUITER' },
      { limit: 100 },
    );

    expect(candidateFeed.data.length).toBeGreaterThan(8);
    expect(scoutFeed.data.length).toBeGreaterThan(5);
    expectOnlyPublicName(candidateFeed.data, name);
    expectOnlyPublicName(scoutFeed.data, name);
    expect(scoutFeed.data.find((item) => item.id === 'rec-mandate-p-1')?.body).toContain(name);
  });

  it('names only the public employer in the personal data export', async () => {
    const prisma: any = {
      candidateProfile: prismaTable([
        {
          id: 'profile-1',
          name: 'Asha Rao',
          applications: [application],
          referrals: [{ id: 'ref-1', status: 'INTERVIEW', mandate, recruiter: { id: 's-1' } }],
          consents: [],
          savedJobs: [{ id: 'saved-1', savedAt: enteredAt, mandate }],
        },
      ]),
    };
    const service = new CandidatePortalService(prisma, {} as any, {} as any);

    const result = await service.exportCandidateData('profile-1');

    expect(result.applications).toEqual([
      {
        id: application.id,
        status: 'ACTIVE',
        appliedAt: enteredAt,
        hiringPlan: {
          id: 'plan-1',
          title: mandate.title,
          designation: mandate.title,
          department: 'Sales',
          organization: { id: expect.any(String), name },
        },
      },
    ]);
    expectOnlyPublicName(result, name);
  });
});

it('keeps the plan organization in the data export for applications without a mandate', async () => {
  const application = applicationTo(directMandate, { mandate: null, mandateId: null });
  const prisma: any = {
    candidateProfile: prismaTable([
      { id: 'profile-1', applications: [application], referrals: [], consents: [], savedJobs: [] },
    ]),
  };
  const service = new CandidatePortalService(prisma, {} as any, {} as any);

  const result = await service.exportCandidateData('profile-1');
  expect(result.applications[0].hiringPlan.organization).toEqual({
    id: 'org-2',
    name: 'Neon Tech',
  });
  expect(result.applications[0]).not.toHaveProperty('mandate');
});

describe('global search', () => {
  const mandates = [hiddenMandate, visibleMandate, directMandate];
  const search = (user: Record<string, unknown>, query: string) => {
    const empty = prismaTable([]);
    const prisma: any = {
      candidate: empty,
      hiringPlan: empty,
      hiringAssessment: empty,
      offer: empty,
      bgvProfile: empty,
      mandate: prismaTable(mandates),
      candidateApplication: prismaTable(mandates.map((mandate) => applicationTo(mandate))),
      referral: prismaTable(
        mandates.map((mandate) => ({
          id: `ref-${mandate.id}`,
          status: 'INTERVIEW',
          recruiterId: 'scout-1',
          candidateProfileId: 'profile-1',
          mandate,
          recruiter: { name: 'Ravi Scout' },
          candidateProfile: { name: 'Asha Rao', email: 'asha@example.com' },
        })),
      ),
    };
    return new SearchService(prisma).searchForUser(user, query);
  };
  const scout = { id: 'scout-1', userType: UserType.RECRUITER };
  const candidate = { id: 'profile-1', userType: UserType.CANDIDATE };
  const staff = (role: Role) => ({ orgId: 'org-1', userType: UserType.COMPANY_USER, role });
  const titles = (rows: any[]) => rows.map((row) => row.title ?? row.mandate.title);

  it.each([
    'QZCLIENT',
    'QZACCOUNT',
    'QZAGENCY',
    'QZMANAGER',
    'QZTEAM',
    'QZINT',
  ])('finds nothing for a scout or candidate searching "%s"', async (query) => {
    for (const user of [scout, candidate]) {
      const result = await search(user, query);
      for (const key of ['mandates', 'jobs', 'applications', 'referrals'] as const) {
        expect(result[key]).toEqual([]);
      }
    }
  });

  it.each([
    ['morag', 'Branch Manager', 'Morag Finserve'],
    ['confidential lender', 'Area Manager', 'Confidential Lender'],
    ['neon', 'Office Manager', 'Neon Tech'],
  ])('finds a job by its public employer name "%s"', async (query, title, name) => {
    const forScout = await search(scout, query);
    expect(titles(forScout.mandates)).toEqual([title]);

    const forCandidate = await search(candidate, query);
    for (const key of ['jobs', 'applications', 'referrals'] as const) {
      expect(titles(forCandidate[key])).toEqual([title]);
    }
    for (const result of [forScout, forCandidate]) expectOnlyPublicName(result, name);
  });

  it('returns only the public employer name with results found by title', async () => {
    const forScout = await search(scout, 'manager');
    expect(forScout.mandates).toHaveLength(3);
    expect(forScout.mandates[0]).toEqual({
      id: 'mandate-hidden',
      title: 'Area Manager',
      department: 'Sales',
      location: 'Pune',
      status: 'ACTIVE',
      organization: { name: 'Confidential Lender' },
    });
    expect(forScout.referrals).toHaveLength(3);
    const forCandidate = await search(candidate, 'manager');
    expect(forCandidate.jobs).toHaveLength(3);
    for (const result of [forScout, forCandidate]) {
      expect(JSON.stringify(result)).not.toMatch(SECRET);
    }
  });

  it('does not match a client whose name is replaced by a display name', async () => {
    const renamed = { ...visibleMandate, displayCompanyName: 'Growth Partner' };
    mandates.push(renamed as any);
    try {
      expect(titles((await search(scout, 'morag')).mandates)).toEqual(['Branch Manager']);
      expect(titles((await search(scout, 'growth partner')).mandates)).toEqual(['Branch Manager']);
    } finally {
      mandates.pop();
    }
  });

  it('still finds jobs by client, agency, code and hiring manager inside the company', async () => {
    const find = async (role: Role, query: string) =>
      titles((await search(staff(role), query)).mandates);

    for (const role of [Role.ADMIN, Role.HR, Role.HIRING_MANAGER]) {
      expect(await find(role, 'QZCLIENT Finance')).toEqual(['Area Manager']);
      expect(await find(role, 'QZAGENCY')).toHaveLength(2);
      expect(await find(role, 'QZINT-REF')).toHaveLength(2);
      expect(await find(role, 'QZINT-CLIENT-CODE')).toHaveLength(2);
      expect(await find(role, 'QZMANAGER Rao')).toEqual(['Area Manager']);
    }
    for (const role of [Role.VIEWER, Role.INTERVIEWER]) {
      expect(await find(role, 'QZCLIENT Finance')).toEqual(['Area Manager']);
      expect(await find(role, 'QZINT')).toEqual([]);
    }
  });
});

describe('company mandate list and detail', () => {
  const build = () => {
    const empty = prismaTable([]);
    const prisma: any = {
      mandate: prismaTable([hiddenMandate, visibleMandate]),
      candidateApplication: empty,
      referral: empty,
      mandateParticipation: empty,
    };
    const service = new MandatesService(prisma, {} as any, {} as any, {} as any, {} as any);
    return new MandatesController(service, {} as any, {} as any);
  };
  const caller = (role?: Role) => ({
    id: 'user-1',
    orgId: 'org-1',
    userType: UserType.COMPANY_USER,
    role,
  });

  it.each([Role.VIEWER, Role.INTERVIEWER, undefined])(
    'leaves client contacts, codes and notes out for %s',
    async (role) => {
      const list = await build().findByOrg(caller(role), {});
      const detail = await build().findOne(caller(role), hiddenMandate.id);

      expect(list.data).toHaveLength(2);
      for (const output of [list, detail]) {
        expect(JSON.stringify(output)).not.toMatch(CLIENT_DETAIL);
        expect(JSON.stringify(output)).toContain('QZCLIENT Finance');
        expect(JSON.stringify(output)).toContain('QZAGENCY');
      }
      // A search that matched would confirm the code even though it isn't shown.
      expect((await build().findByOrg(caller(role), { q: 'QZINT-REF' })).data).toEqual([]);
    },
  );

  it.each([Role.ADMIN, Role.HR, Role.HIRING_MANAGER])(
    'keeps client contacts, codes and notes for %s',
    async (role) => {
      const detail: any = await build().findOne(caller(role), hiddenMandate.id);
      expect(detail).toMatchObject({
        internalRefCode: 'QZINT-REF',
        internalNotes: 'QZINT-NOTES',
        clientCompany: internalDetails,
        partnerAgency: { contactName: 'QZINT-AGENCY-CONTACT' },
      });
      const found = await build().findByOrg(caller(role), { q: 'QZINT-REF' });
      expect(found.data).toHaveLength(2);
      expect(found.data[0]).toMatchObject({ internalRefCode: 'QZINT-REF' });
    },
  );
});
