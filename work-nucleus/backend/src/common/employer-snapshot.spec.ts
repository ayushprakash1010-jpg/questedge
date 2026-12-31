import { prismaTable } from '../../test/mocks/prisma-rows';
import { BgvService } from '../modules/bgv/bgv.service';
import { CandidatePortalService } from '../modules/candidate-portal/candidate-portal.service';
import { JoiningService } from '../modules/joining/joining.service';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { OffersService } from '../modules/offers/offers.service';
import { OfferAiService } from '../modules/offers/services/offer-ai.service';
import { OfferESignService } from '../modules/offers/services/offer-esign.service';
import { renderOfferPdfBuffer } from '../modules/offers/services/offer-pdf-renderer';
import { OfferRenderService } from '../modules/offers/services/offer-render.service';

jest.mock('../modules/offers/services/offer-pdf-renderer', () => ({
  renderOfferPdfBuffer: jest.fn(async () => Buffer.from('%PDF')),
}));

/** Every value a candidate must never see on these records contains "QZ". */
const SECRET = /qz/i;

const account = { id: 'org-1', name: 'QZACCOUNT', website: 'https://qzaccount.example' };
const mandateBase = {
  orgId: 'org-1',
  title: 'Area Manager',
  hideClientIdentity: false,
  displayCompanyName: null,
  displayCompanyDescription: null,
  showPostedVia: true,
  organization: account,
  clientCompany: null as any,
  partnerAgency: { name: 'QZAGENCY' },
};
const hiddenMandate = {
  ...mandateBase,
  hideClientIdentity: true,
  displayCompanyName: 'Confidential Lender' as string | null,
  clientCompany: { id: 'c-1', name: 'QZCLIENT Finance', website: 'https://qzclient.example' },
};
const visibleMandate = { ...mandateBase, clientCompany: { id: 'c-2', name: 'Morag Finserve' } };
const directMandate = {
  ...mandateBase,
  partnerAgency: null,
  organization: { id: 'org-1', name: 'Neon Tech' },
};
const renamed = (mandate: any) => ({
  ...mandate,
  displayCompanyName: null,
  clientCompany: { ...mandate.clientCompany, name: 'QZRENAMED' },
});

const shownAs = [
  ['a hidden client', hiddenMandate, 'Confidential Lender'],
  ['a hidden client without a public label', { ...hiddenMandate, displayCompanyName: null }, 'Confidential Client'],
  ['a visible client', visibleMandate, 'Morag Finserve'],
  ['a direct employer', directMandate, 'Neon Tech'],
] as const;

const at = new Date('2026-12-01T09:00:00Z');
const candidateRow = {
  id: 'cand-1',
  orgId: 'org-1',
  name: 'Asha Rao',
  email: 'asha@example.com',
  organization: account,
};

const applicationTo = (mandate: any, overrides: Record<string, unknown> = {}) => ({
  id: 'app-1',
  status: 'SELECTED',
  referralId: null,
  candidateProfileId: 'profile-1',
  selectionNotes: 'QZNOTES',
  appliedAt: at,
  stageEnteredAt: at,
  candidate: candidateRow,
  hiringPlan: {
    orgId: 'org-1',
    // The job was renamed after its pipeline opened
    title: 'QZ-0004 Area Manager',
    designation: 'QZ-0004 Area Manager',
    department: 'Sales',
    organization: mandate.organization,
  },
  mandate,
  stageHistory: [],
  decision: null,
  offer: null,
  ...overrides,
});

/** One accepted hire: the offer, its background check and its joining record. */
function hireRecords(mandate: any, savedName: string | null) {
  const application = applicationTo(mandate);
  const saved = { employerDisplayName: savedName, createdAt: at, updatedAt: at };
  const offer: any = {
    ...saved,
    id: 'offer-1',
    orgId: 'org-1',
    status: 'ACCEPTED',
    candidateToken: 'offer-token',
    customBody: null,
    organization: mandate.organization,
    template: { body: '<p>Join {{org.name}} as {{role.title}}.</p>', brandingJson: null },
    compensation: null,
    signatureRequest: null,
    docVersions: [{ version: 1, s3Key: 'v1.pdf' }],
    application,
  };
  const joining = {
    ...saved,
    id: 'join-1',
    status: 'IN_PROGRESS',
    candidateToken: 'joining-token',
    joinDate: at,
    submissions: {},
    checklist: { items: [] },
    offer,
  };
  const bgv = {
    ...saved,
    id: 'bgv-1',
    orgId: 'org-1',
    status: 'CONSENT_PENDING',
    vendor: 'IDFY',
    consentToken: 'bgv-token',
    retentionDays: 90,
    organization: mandate.organization,
    candidate: { ...candidateRow, applications: [application] },
    checks: [{ type: 'PAN' }],
    offer,
  };
  return { application, offer, joining, bgv };
}

async function renderLetter(offer: any) {
  const prisma: any = {
    offer: prismaTable([offer]),
    offerDocVersion: prismaTable([]),
    $transaction: (writes: any[]) => Promise.all(writes),
  };
  const service = new OfferRenderService(prisma, { get: () => undefined } as any);
  jest.spyOn((service as any).s3, 'send').mockResolvedValue({} as never);
  jest.spyOn(service, 'signedUrl').mockResolvedValue('https://files.example/letter.pdf');
  await service.render(offer.id);
  return {
    letter: jest.mocked(renderOfferPdfBuffer).mock.lastCall![0],
    saved: prisma.offer.update.mock.lastCall[0].data,
  };
}

async function sentMessage(offer: any) {
  const notifications = { create: jest.fn().mockResolvedValue({}) };
  const unavailable = { createSignRequest: () => Promise.reject(new Error('not configured')) };
  const service = new OfferESignService(
    { offer: prismaTable([{ ...offer, status: 'APPROVED' }]) } as any,
    { getProviderForOrg: async () => unavailable } as any,
    { getBuffer: async () => Buffer.from('%PDF') } as any,
    {} as any,
    {} as any,
    {} as any,
    notifications as any,
  );
  await service.initiate('org-1', offer.id);
  return notifications.create.mock.calls[0][0].body;
}

/** Everything the candidate is shown about a hire, by where they see it. */
async function candidateSees({ application, offer, joining, bgv }: ReturnType<typeof hireRecords>) {
  const { letter } = await renderLetter(offer);
  const offers = { offer: prismaTable([offer]) } as any;
  const bgvs = { bgvProfile: prismaTable([bgv]) } as any;
  const withOffer = { ...application, offer: { ...offer, joining, bgvProfile: bgv } };
  const portal = await new CandidatePortalService(
    { ...bgvs, candidateApplication: prismaTable([application]), referral: prismaTable([]) } as any,
    {} as any,
    {} as any,
  ).getMyApplications('profile-1', true);
  const feed = await new NotificationsService(
    { candidateApplication: prismaTable([withOffer]) } as any,
    {} as any,
  ).findAll({ id: 'profile-1', userType: 'CANDIDATE', emailVerified: true } as any, { limit: 100 });
  const feedItem = (type: string) => feed.data.find((item: any) => item.type === type)?.body;

  return {
    'letter heading': `${letter.roleTitle}, ${letter.orgName}`,
    'letter text': letter.bodyHtml,
    'drafted letter': await new OfferAiService(offers, { get: () => undefined } as any).draftOfferBody(offer.id),
    'offer email': await sentMessage(offer),
    'offer page': await new OffersService(offers, {} as any, {} as any).findByToken('offer-token'),
    'BGV consent page': await new BgvService(bgvs, {} as any, {} as any, {} as any).findByConsentToken('bgv-token'),
    'joining page': await new JoiningService(
      { candidateJoining: prismaTable([joining]) } as any,
      {} as any,
    ).findByToken('joining-token'),
    'portal BGV request': portal.bgvRequests,
    'offer notification': feedItem('OFFER'),
    'joining notification': feedItem('JOINING'),
    'BGV notification': feedItem('BGV'),
  };
}

function expectOnly(name: string, surfaces: Record<string, unknown>) {
  for (const [where, output] of Object.entries(surfaces)) {
    const text = JSON.stringify(output) ?? 'nothing';
    expect(`${where}: ${text}`).toContain(name);
    expect(`${where}: ${text}`).not.toMatch(SECRET);
  }
}

async function createOffer(mandate: any, employerDisplayName?: string) {
  const prisma: any = {
    candidateApplication: prismaTable([applicationTo(mandate)]),
    offerTemplate: prismaTable([{ id: 'tpl-1', orgId: 'org-1', isActive: true }]),
    offer: prismaTable([]),
  };
  const service = new OffersService(prisma, {} as any, { buildChain: async () => [] } as any);
  return service.create('org-1', 'user-1', {
    applicationId: 'app-1',
    templateId: 'tpl-1',
    employerDisplayName,
  });
}

async function createBgv(applications: any[], offer?: any) {
  const prisma: any = {
    candidate: prismaTable([{ ...candidateRow, applications }]),
    offer: prismaTable(offer ? [offer] : []),
    bgvProfile: prismaTable([]),
  };
  const router = { getProviderForOrg: async () => ({ name: 'idfy' }) };
  return new BgvService(prisma, router as any, {} as any, {} as any).initiate('org-1', {
    candidateId: 'cand-1',
    offerId: offer?.id,
    checkTypes: ['PAN'],
  } as any);
}

async function createJoining(offer: any) {
  const prisma: any = {
    offer: prismaTable([{ ...offer, joining: null }]),
    joiningChecklist: prismaTable([{ id: 'list-1', orgId: 'org-1', isDefault: true }]),
    candidateJoining: prismaTable([]),
  };
  return new JoiningService(prisma, {} as any).autoCreateForOffer(offer.id);
}

describe.each(shownAs)('hiring for %s', (_label, mandate, name) => {
  it('saves the public employer name on new offers, background checks and joining records', async () => {
    const legacyOffer = hireRecords(mandate, null).offer;
    for (const record of [
      await createOffer(mandate),
      await createBgv([applicationTo(mandate)], legacyOffer),
      await createBgv([applicationTo(mandate)]),
      await createJoining(legacyOffer),
    ]) {
      expect(record).toMatchObject({ employerDisplayName: name });
    }
  });

  it.each([
    ['with a saved name', name],
    ['from before names were saved', null],
  ])('shows candidates only the public name on records %s', async (_when, savedName) => {
    expectOnly(name, await candidateSees(hireRecords(mandate, savedName)));
  });
});

describe('when the client or job is edited after the offer', () => {
  it.each([
    ['a visible client is renamed', renamed(visibleMandate), 'Morag Finserve'],
    ['a hidden client is renamed and its label removed', renamed(hiddenMandate), 'Confidential Lender'],
    ['a hidden client is made visible', { ...hiddenMandate, hideClientIdentity: false, displayCompanyName: null }, 'Confidential Lender'],
  ])('keeps the saved name if %s', async (_label, mandate, savedName) => {
    const records = hireRecords(mandate, savedName);

    expectOnly(savedName, await candidateSees(records));
    // Later records for the same hire follow the letter, not the edited job
    for (const record of [await createBgv([], records.offer), await createJoining(records.offer)]) {
      expect(record).toMatchObject({ employerDisplayName: savedName });
    }
  });

  it('uses the offer name for older background checks and joining records without their own', async () => {
    const { offer, bgv, joining } = hireRecords(renamed(visibleMandate), 'Morag Finserve');
    const withoutName = { employerDisplayName: null };
    const service = new BgvService(
      { bgvProfile: prismaTable([{ ...bgv, ...withoutName, offer }]) } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const joiningService = new JoiningService(
      { candidateJoining: prismaTable([{ ...joining, ...withoutName, offer }]) } as any,
      {} as any,
    );

    expectOnly('Morag Finserve', {
      consent: await service.findByConsentToken('bgv-token'),
      joining: await joiningService.findByToken('joining-token'),
    });
  });
});

it('saves the name on an older offer when its letter is generated again, but never replaces one', async () => {
  const older = await renderLetter(hireRecords(visibleMandate, null).offer);
  expect(older.saved.employerDisplayName).toBe('Morag Finserve');

  const named = await renderLetter(hireRecords(visibleMandate, 'Morag Finserve').offer);
  expect(named.saved).toHaveProperty('generatedDocUrl');
  expect(named.saved).not.toHaveProperty('employerDisplayName');
});

describe('when HR enters the legal employer for a confidential job', () => {
  const LEGAL_NAME = 'Bright Lending Pvt Ltd';
  /** Codes in the agency's own style, so only the saved values can give them away. */
  const codedMandate = {
    ...hiddenMandate,
    internalRefCode: 'REF2026-19',
    clientCompany: {
      ...hiddenMandate.clientCompany,
      internalCode: 'DN/4471',
      contactName: 'Ramesh Kumar',
    },
    partnerAgency: { ...hiddenMandate.partnerAgency, internalCode: 'VISMAY-88' },
  };

  it('saves the entered name, and the masked name if it is left blank', async () => {
    expect(await createOffer(hiddenMandate, `  ${LEGAL_NAME} `)).toMatchObject({
      employerDisplayName: LEGAL_NAME,
    });
    for (const blank of [undefined, '', '   ']) {
      expect(await createOffer(hiddenMandate, blank)).toMatchObject({
        employerDisplayName: 'Confidential Lender',
      });
    }
  });

  it('shows it to the candidate everywhere, and later records inherit it', async () => {
    const records = hireRecords(hiddenMandate, LEGAL_NAME);

    expectOnly(LEGAL_NAME, await candidateSees(records));
    for (const record of [await createBgv([], records.offer), await createJoining(records.offer)]) {
      expect(record).toMatchObject({ employerDisplayName: LEGAL_NAME });
    }
  });

  it('keeps the job masked for its scout and for other candidates', async () => {
    const { application, offer, joining, bgv } = hireRecords(hiddenMandate, LEGAL_NAME);
    const hired = {
      ...application,
      referralId: 'ref-1',
      candidate: { ...candidateRow, bgvProfiles: [bgv] },
      offer: { ...offer, joining, bgvProfile: bgv },
    };
    const other = applicationTo(hiddenMandate, {
      id: 'app-2',
      candidateProfileId: 'profile-2',
      candidate: { ...candidateRow, id: 'cand-2', name: 'Ravi Shah', email: 'ravi@example.com' },
    });
    const referral = {
      id: 'ref-1',
      recruiterId: 'scout-1',
      status: 'SELECTED',
      candidateProfile: { name: 'Asha Rao' },
      createdAt: at,
      updatedAt: at,
      mandate: { id: 'job-1', ...hiddenMandate },
    };
    const service = new NotificationsService(
      {
        candidateApplication: prismaTable([hired, other]),
        referral: prismaTable([referral]),
      } as any,
      {} as any,
    );

    for (const reader of [
      { id: 'scout-1', userType: 'RECRUITER' },
      { id: 'profile-2', userType: 'CANDIDATE' },
    ]) {
      const text = JSON.stringify(await service.findAll(reader, { limit: 100 }));
      expect(text).toContain('Confidential Lender');
      expect(text).not.toContain(LEGAL_NAME);
      expect(text).not.toMatch(SECRET);
    }
  });

  it.each([
    ['CLT-0005 SMFG', 'CLT-0005'],
    ['Bright Lending (DN/4471)', 'DN/4471'],
    ['vismay-88 Bright Lending', 'VISMAY-88'],
    ['Bright Lending REF2026-19', 'REF2026-19'],
  ])('rejects "%s", which contains an internal code', async (entered, code) => {
    await expect(createOffer(codedMandate, entered)).rejects.toThrow(
      `Legal employer on this letter contains the internal code "${code}".`,
    );
  });

  it("accepts the hidden client's own name, and a firm named after its contact person", async () => {
    for (const entered of ['QZCLIENT Finance', 'Ramesh Kumar & Sons']) {
      expect(await createOffer(codedMandate, entered)).toMatchObject({ employerDisplayName: entered });
    }
  });
});

it.each([
  ['a hidden client', hiddenMandate, { defaultName: 'Confidential Lender', isConfidential: true, hiddenClientName: 'QZCLIENT Finance' }],
  ['a visible client', visibleMandate, { defaultName: 'Morag Finserve', isConfidential: false, hiddenClientName: null }],
  ['a direct employer', directMandate, { defaultName: 'Neon Tech', isConfidential: false, hiddenClientName: null }],
])('tells HR what a new letter will say for %s', async (_label, mandate, employer) => {
  const service = new OffersService(
    { candidateApplication: prismaTable([applicationTo(mandate)]) } as any,
    {} as any,
    {} as any,
  );

  const [application] = await service.listEligibleApplications('org-1');

  expect(application.employer).toEqual(employer);
  expect(application).not.toHaveProperty('mandate');
  expect(application.hiringPlan).toMatchObject({ title: 'Area Manager', designation: 'Area Manager' });
});

it('tells HR which name is on the letter without changing the account name', async () => {
  const { offer } = hireRecords(hiddenMandate, null);
  const service = new OffersService({ offer: prismaTable([offer]) } as any, {} as any, {} as any);

  const result = await service.findOne('org-1', 'offer-1');

  expect(result.employerDisplayName).toBe('Confidential Lender');
  expect(result.organization.name).toBe('QZACCOUNT');
  expect(JSON.stringify(result)).not.toContain('QZCLIENT');
});

describe('the job title on an offer', () => {
  const titlesFor = async (application: any) => {
    const offer = { ...hireRecords(visibleMandate, 'Morag Finserve').offer, application };
    const prisma = { offer: prismaTable([offer]) } as any;
    const service = new OffersService(prisma, {} as any, {} as any);
    const { letter } = await renderLetter(offer);
    return {
      'letter heading': letter.roleTitle,
      'letter text': letter.bodyHtml,
      'HR page': (await service.findOne('org-1', 'offer-1')).application.hiringPlan,
      'candidate page': (await service.findByToken('offer-token')).application.hiringPlan,
    };
  };

  it('is the current one if the job was renamed after its pipeline opened', async () => {
    expect(await titlesFor(applicationTo(visibleMandate))).toEqual({
      'letter heading': 'Area Manager',
      'letter text': '<p>Join Morag Finserve as Area Manager.</p>',
      'HR page': { title: 'Area Manager', designation: 'Area Manager', department: 'Sales' },
      'candidate page': { designation: 'Area Manager', department: 'Sales' },
    });
  });

  it("is the hiring plan's own if there is no mandate", async () => {
    const plan = { title: 'Backend hiring 2026', designation: 'Staff Engineer', department: 'Engineering' };

    expect(await titlesFor({ ...applicationTo(visibleMandate), mandate: null, hiringPlan: plan })).toEqual({
      'letter heading': 'Staff Engineer',
      'letter text': '<p>Join Morag Finserve as Staff Engineer.</p>',
      'HR page': plan,
      'candidate page': { designation: 'Staff Engineer', department: 'Engineering' },
    });
  });
});

it('gives HR the current job title on the joining record', async () => {
  const { joining } = hireRecords(visibleMandate, 'Morag Finserve');
  const row = { ...joining, offer: { ...joining.offer, applicationId: 'app-1' } };
  const service = new JoiningService({ candidateJoining: prismaTable([row]) } as any, {} as any);

  for (const record of [
    await service.findOneForOrg('org-1', 'join-1'),
    await service.findByCandidateApp('org-1', 'app-1'),
  ]) {
    expect(record?.offer.application).toMatchObject({ mandate: { title: 'Area Manager' } });
  }
});

describe('a background check without an offer', () => {
  const open = (mandate: any, status = 'ACTIVE') => applicationTo(mandate, { status });
  const savedName = async (...applications: any[]) =>
    ((await createBgv(applications)) as any).employerDisplayName;

  it('names the employer that selected the candidate, or the only one still open', async () => {
    expect(await savedName(open(hiddenMandate), open(visibleMandate, 'SELECTED'))).toBe('Morag Finserve');
    expect(await savedName(open(hiddenMandate, 'REJECTED'), open(visibleMandate))).toBe('Morag Finserve');
  });

  it('does not guess when several employers are possible', async () => {
    expect(await savedName(open(hiddenMandate), open(visibleMandate))).toBe('The hiring company');
  });

  it('falls back to the account when the candidate has not applied for a job', async () => {
    expect(await savedName()).toBe('QZACCOUNT');
  });
});
