import {
  checkPublicMandateContent,
  GuardedMandate,
  publicSlugRevealsInternalDetails,
} from './public-content-guard';

const JD = [
  'Role Overview',
  'We are looking for a Sales Manager with strong experience in secured lending.',
  'Key Responsibilities',
  'Lead the team and drive conversions every month.',
].join('\n');

const client = {
  name: 'Northwind Credit India Pvt. Ltd.',
  website: 'https://www.northwindcredit.example/about',
  internalCode: 'NWC-0042',
  contactName: 'Test Contact',
  contactEmail: 'spoc@northwind.example',
  contactPhone: '+91 98765 43210',
};

const mandate = (overrides: Partial<GuardedMandate> = {}): GuardedMandate => ({
  orgId: 'org-1',
  title: 'Sales Manager',
  description: JD,
  mandatorySkills: ['Sales'],
  organization: { name: 'Agency Account' },
  hideClientIdentity: false,
  ...overrides,
});
const hidden = (overrides: Partial<GuardedMandate> = {}) =>
  mandate({ hideClientIdentity: true, clientCompany: client, ...overrides });

const blockers = (m: GuardedMandate) => checkPublicMandateContent(m).blockers.map((b) => b.message);
const warnings = (m: GuardedMandate) => checkPublicMandateContent(m).warnings.map((w) => w.message);
const describedAs = (text: string) => mandate({ description: `${JD}\n${text}` });

describe('checkPublicMandateContent', () => {
  it('passes a clean direct-hire job and a clean hidden job', () => {
    expect(checkPublicMandateContent(mandate())).toEqual({ blockers: [], warnings: [] });
    expect(checkPublicMandateContent(hidden())).toEqual({ blockers: [], warnings: [] });
  });

  it.each([
    'Internal Remarks (vendors cannot see)\nMargin is 40000',
    'Internal Notes:\nCall before submitting',
    '**3. Recruiter Information**\nSearch text',
    'RECRUITER INFORMATION – PREPARED BY A STAFFING FIRM',
    '🔴 Recruiter Notes',
    'Every month.Internal Remarks: lost line breaks',
    'This section should not be included in candidate-facing job advertisements.',
    'Do not share with candidates.',
    'Do not disclose the client name.',
    '("B2B Sales" OR "Inside Sales") AND (FMCG OR "Packaged Food")',
    'Boolean: (“SAP GRC” AND “S/4HANA”)',
    '(Java OR Kotlin) AND (Spring OR Micronaut)',
    'Client: CLT-0005',
    '2. RECRUITMENT SEARCH DETAILS',
    'Recruiter Search Keywords: B2B, SaaS',
    'Mandatory Screening Questions (Excel tracker)',
    'Answer Type: Yes/No',
    'Shortlisting Guidance – reject below 3 years',
  ])('blocks a clear internal marker: %s', (text) => {
    expect(blockers(describedAs(text))).toHaveLength(1);
  });

  it.each([
    'Maintain internal notes and records in the CRM.',
    'Internal communications and stakeholder management',
    'Build dashboards for internal use only by the finance team.',
    'Write Boolean search strings to source candidates on LinkedIn.',
    'Do not share candidate data with third parties.',
    "Bachelor's OR Master's degree AND 5+ years of experience",
    'Act as the SPOC for enterprise clients and vendors.',
    'Manage vendor payouts and commission reports.',
    'Certified in ISO 27001. Batch of 2024 may apply.',
  ])('leaves ordinary job text alone: %s', (text) => {
    expect(checkPublicMandateContent(describedAs(text))).toEqual({ blockers: [], warnings: [] });
  });

  it.each([
    'Prepared by A Staffing Firm',
    'Contact Person: Someone',
    'Payout (₹): 40,000',
    'Boolean Search String',
    'Call 98765 43210 to apply',
    'Gurgaon [Look for NCR Candidates]',
  ])('only warns about text that could be legitimate: %s', (text) => {
    const report = checkPublicMandateContent(describedAs(text));
    expect(report.blockers).toEqual([]);
    expect(report.warnings).toHaveLength(1);
  });

  it('names the field and the text to fix', () => {
    expect(blockers(mandate({ title: 'CLT-0005 – Credit – Sales Manager' }))).toEqual([
      'Job title contains the internal code "CLT-0005".',
    ]);
  });

  it('blocks saved codes and contact details even when the client is visible', () => {
    const visible = (text: string) =>
      mandate({ clientCompany: client, internalRefCode: 'DN278', description: `${JD}\n${text}` });
    expect(blockers(visible('Ref nwc-0042'))).toHaveLength(1);
    expect(blockers(visible('Ref DN278'))).toHaveLength(1);
    expect(blockers(visible('Ask for Test Contact'))).toHaveLength(1);
    expect(blockers(visible('Mail SPOC@northwind.example'))).toHaveLength(1);
    expect(blockers(visible('Call 9876543210'))).toHaveLength(1);
    expect(blockers(visible('Work at Northwind Credit India'))).toEqual([]);
  });

  it('ignores saved codes too ordinary to search for', () => {
    expect(blockers(mandate({ internalRefCode: '2024', title: 'Analyst 2024' }))).toEqual([]);
    expect(blockers(mandate({ internalRefCode: 'SALES', title: 'SALES Lead' }))).toEqual([]);
  });

  it('blocks the hidden client name anywhere public, with or without its legal suffix', () => {
    expect(blockers(hidden({ title: 'Northwind Credit India – Sales Manager' }))).toHaveLength(1);
    expect(blockers(hidden({ description: `${JD} NORTHWIND CREDIT INDIA` }))).toHaveLength(1);
    expect(blockers(hidden({ displayCompanyName: 'Northwind Credit India' }))).toHaveLength(1);
    expect(
      blockers(hidden({ displayCompanyDescription: 'See northwindcredit.example' })),
    ).toHaveLength(1);
  });

  it('only warns when the hidden name may be a coincidence', () => {
    const named = (name: string, text: string) =>
      hidden({ clientCompany: { name }, description: `${JD}\n${text}` });
    expect(blockers(named('Beyond Growth', 'Go beyond growth targets'))).toEqual([]);
    expect(warnings(named('Beyond Growth', 'Go beyond growth targets'))).toHaveLength(1);
    expect(blockers(named('SAP Labs', 'SAP GRC experience'))).toEqual([]);
    expect(warnings(named('SAP Labs', 'SAP GRC experience'))).toHaveLength(1);
  });

  it('treats the organization as the hidden company when no client is linked', () => {
    const direct = { hideClientIdentity: true, clientCompany: null };
    expect(blockers(mandate({ ...direct, title: 'Agency Account – Lead' }))).toHaveLength(1);
    expect(blockers(mandate({ ...direct, showPostedVia: true }))).toEqual([
      '"Posted via" badge mentions "Agency Account", but this job hides the company name.',
    ]);
    expect(blockers(hidden({ showPostedVia: true }))).toEqual([]);

    const organization = { name: 'Agency Account', website: 'https://agencyaccount.example' };
    const withLink = { organization, description: `${JD}\nApply at agencyaccount.example/jobs` };
    expect(blockers(mandate({ ...direct, ...withLink }))).toHaveLength(1);
    expect(blockers(mandate(withLink))).toEqual([]);
  });

  it("blocks the client's short name when it is clearly a name, and otherwise warns", () => {
    const named = (name: string, text: string) =>
      hidden({ clientCompany: { name }, description: `${JD}\n${text}` });
    expect(blockers(named('Farrow Technologies Pvt Ltd', 'Be part of Farrow’s growth'))).toEqual([
      'Job description mentions "Farrow", but this job hides "Farrow Technologies".',
    ]);
    expect(blockers(named('Q4x Systems', 'Q4x is growing'))).toHaveLength(1);
    expect(blockers(named('Farrow Technologies', 'About FARROW'))).toHaveLength(1);
    expect(warnings(named('Farrow Technologies', 'Farrow careers'))).toEqual([
      'Job description mentions "Farrow", which may identify the hidden company "Farrow Technologies".',
    ]);
    expect(blockers(hidden({ title: 'Northwind Sales Manager' }))).toHaveLength(1);
    expect(blockers(hidden({ displayCompanyName: 'Northwind' }))).toHaveLength(1);
    expect(warnings(named('Digital Harbour', 'Digital marketing'))).toEqual([]);
    expect(warnings(named('Farrow Technologies', 'Work on farrowing data'))).toEqual([]);
  });

  it('also hides an employer found in the JD, whoever is linked', () => {
    const detectedEmployer = { name: 'Farrow Technologies', website: 'www.farrow.example' };
    const job = (text: string, overrides: Partial<GuardedMandate> = {}) =>
      hidden({ detectedEmployer, description: `${JD}\n${text}`, ...overrides });
    for (const text of ['Join Farrow Technologies', 'See farrow.example/jobs', 'Join Farrow']) {
      expect(blockers(job(text))).toHaveLength(1);
      expect(blockers(job(text, { clientCompany: null }))).toHaveLength(1);
      expect(blockers(job(text, { hideClientIdentity: false }))).toEqual([]);
    }
    expect(blockers(job('Join us'))).toEqual([]);
    expect(blockers(job('Join us', { detectedEmployer: { name: '', website: '' } }))).toEqual([]);
  });

  describe('a hidden job with no client linked', () => {
    const agency = {
      kind: 'PARTNER_AGENCY',
      name: 'Eastgate Talent',
      internalCode: 'EGT-0007',
      contactName: 'Agency Person',
    };
    const unlinked = (overrides: Partial<GuardedMandate> = {}) =>
      hidden({
        clientCompany: null,
        savedCompanies: [{ kind: 'CLIENT_COMPANY', ...client }, agency],
        ...overrides,
      });
    const reminder = "No client linked. Confirm the text doesn't name an unnamed client.";

    it('can go live, with a reminder', () => {
      expect(checkPublicMandateContent(unlinked())).toEqual({
        blockers: [],
        warnings: [{ field: 'Client', message: reminder }],
      });
      expect(warnings(unlinked({ savedCompanies: undefined }))).toEqual([reminder]);
    });

    it.each<[string, Partial<GuardedMandate>]>([
      ['name', { description: `${JD}\nJoin Northwind Credit India today` }],
      ['name as the public company', { displayCompanyName: 'Northwind Credit India Pvt. Ltd.' }],
      ['website', { description: `${JD}\nSee northwindcredit.example` }],
      ['code', { title: 'Sales Manager NWC-0042' }],
      ['contact name', { description: `${JD}\nAsk for Test Contact` }],
      ['contact email', { description: `${JD}\nspoc@northwind.example` }],
      ['contact phone', { description: `${JD}\n98765 43210` }],
      ['agency code', { title: 'Sales Manager EGT-0007' }],
      ['agency contact', { description: `${JD}\nAsk for Agency Person` }],
    ])("is blocked by a saved company's %s", (_name, overrides) => {
      expect(blockers(unlinked(overrides))).toHaveLength(1);
    });

    it('only warns about the short name', () => {
      const job = unlinked({ description: `${JD}\nNorthwind’s sales team` });
      expect(blockers(job)).toEqual([]);
      expect(warnings(job)).toEqual([expect.stringContaining('mentions "Northwind"'), reminder]);
    });

    it('may still name its agency', () => {
      expect(blockers(unlinked({ description: `${JD}\nPosted by Eastgate Talent` }))).toEqual([]);
    });

    it('ignores saved companies once a client is linked or the job is not hidden', () => {
      const named = { description: `${JD}\nJoin Northwind Credit India today` };
      expect(blockers(unlinked({ ...named, clientCompany: { name: 'Other Client' } }))).toEqual([]);
      expect(checkPublicMandateContent(unlinked({ ...named, hideClientIdentity: false }))).toEqual({
        blockers: [],
        warnings: [],
      });
    });
  });

  it('treats a linked client as hidden when nothing says it may be shown', () => {
    const unknown = { hideClientIdentity: undefined, clientCompany: client };
    expect(blockers(mandate({ ...unknown, title: 'Northwind Credit India – Lead' }))).toHaveLength(1);
  });

  it('blocks a visible client that is only known by its code', () => {
    const coded = { name: 'CLT-0004', internalCode: 'CLT-0004' };
    expect(blockers(mandate({ clientCompany: coded }))).toEqual([
      'Public company name contains the internal code "CLT-0004".',
    ]);
    expect(blockers(mandate({ clientCompany: coded, hideClientIdentity: true }))).toEqual([]);
  });

  it('skips the team description only when it is hidden', () => {
    const teamDescription = 'Internal Notes: ask for the SPOC';
    expect(blockers(mandate({ teamDescription }))).toHaveLength(1);
    expect(blockers(hidden({ teamDescription }))).toEqual([]);
  });
});

describe('publicSlugRevealsInternalDetails', () => {
  it('flags codes and the hidden client name, but not a visible client', () => {
    expect(publicSlugRevealsInternalDetails('clt-0005-sales-manager-1234', mandate())).toBe(true);
    const slug = 'northwind-credit-india-sales-manager-1234';
    expect(publicSlugRevealsInternalDetails(slug, hidden())).toBe(true);
    expect(publicSlugRevealsInternalDetails(slug, mandate({ clientCompany: client }))).toBe(false);
    expect(publicSlugRevealsInternalDetails('sales-manager-1234', hidden())).toBe(false);

    expect(publicSlugRevealsInternalDetails('northwind-sales-1234', hidden())).toBe(true);

    const unlinked = hidden({ clientCompany: null, savedCompanies: [client] });
    expect(publicSlugRevealsInternalDetails('northwind-sales-1234', unlinked)).toBe(false);
    expect(publicSlugRevealsInternalDetails(slug, unlinked)).toBe(true);
    expect(publicSlugRevealsInternalDetails('sales-manager-nwc-0042', unlinked)).toBe(true);
    expect(publicSlugRevealsInternalDetails('sales-manager-1234', unlinked)).toBe(false);
  });
});
