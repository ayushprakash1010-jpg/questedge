import {
  publicApplicationEmployerName,
  resolvePublicEmployer,
  sanitizeMandateEmployer,
  sanitizeNestedMandateEmployer,
} from './organization-profile';

describe('organization-profile employer resolution', () => {
  const baseOrg = {
    id: 'org-example',
    name: 'Example Corp',
    industry: 'Recruiting & Staffing',
    description: 'Parent recruiting account',
    website: 'https://example-corp.example',
    location: 'Mumbai',
    companySize: '11-50 employees',
  };

  const visibleClient = {
    id: 'client-acme',
    name: 'Acme Holdings',
    industry: 'FinTech & Financial Services',
    description: 'Boutique wealth advisory firm in Mumbai.',
    website: 'https://acme.example',
    location: 'Mumbai - Central',
    companySize: '11-50 employees',
  };

  const clientSecret = {
    id: 'client-globex',
    name: 'Globex Credit Co',
    industry: 'FinTech & Financial Services',
    description: 'Globex internal description mentioning Globex Credit Co.',
    website: 'https://globex.example',
    location: 'Mumbai',
    companySize: '500+ employees',
  };

  it('preserves standard direct-hiring org profile identically when no client/override is set', () => {
    const resolved = resolvePublicEmployer({
      orgId: baseOrg.id,
      organization: baseOrg,
    });
    expect(resolved).toEqual(baseOrg);
    expect(resolved?.isConfidential).toBeUndefined();
    expect(resolved?.postedVia).toBeUndefined();
  });

  it('shows public client company profile and optional postedVia agency badge', () => {
    const sanitized = sanitizeMandateEmployer({
      id: 'mandate-1',
      orgId: baseOrg.id,
      title: 'Client Service Executive',
      organization: baseOrg,
      clientCompany: visibleClient,
      clientCompanyId: visibleClient.id,
      partnerAgency: { name: 'Sample Agency' },
      partnerAgencyId: 'agency-fi',
      hideClientIdentity: false,
      showPostedVia: true,
      internalRefCode: 'REF-005',
      internalNotes: 'SPOC Sample Contact',
    });

    expect(sanitized.organization).toEqual({
      ...visibleClient,
      postedVia: 'Sample Agency',
    });
    for (const forbidden of [
      'clientCompany',
      'partnerAgency',
      'clientCompanyId',
      'partnerAgencyId',
      'hideClientIdentity',
      'displayCompanyName',
      'displayCompanyDescription',
      'showPostedVia',
      'internalRefCode',
      'internalNotes',
    ]) {
      expect(forbidden in sanitized).toBe(false);
    }
  });

  it('masks real client identity, id, website, HQ, size, and internal description when hideClientIdentity is true', () => {
    const sanitized = sanitizeMandateEmployer({
      id: 'mandate-secret',
      orgId: baseOrg.id,
      title: 'Sales Manager LAP',
      organization: baseOrg,
      clientCompany: clientSecret,
      clientCompanyId: clientSecret.id,
      partnerAgency: { name: 'Initech Partners' },
      partnerAgencyId: 'agency-initech',
      hideClientIdentity: true,
      displayCompanyName: 'Confidential BFSI Client',
      displayCompanyDescription: 'Leading non-banking lender expanding in Western India.',
      showPostedVia: false,
      internalRefCode: 'REQ-104',
      internalNotes: 'Internal Remarks (vendors cannot see)',
    });

    expect(sanitized.organization).toEqual({
      id: '',
      name: 'Confidential BFSI Client',
      industry: 'FinTech & Financial Services',
      description: 'Leading non-banking lender expanding in Western India.',
      website: null,
      location: null,
      companySize: null,
      isConfidential: true,
    });

    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('Globex');
    expect(serialized).not.toContain('client-globex');
    expect(serialized).not.toContain('globex.example');
    expect(serialized).not.toContain('REQ-104');
    expect(serialized).not.toContain('Internal Remarks');
    expect(serialized).not.toContain('Initech Partners');
  });

  it('does not leak real description when hideClientIdentity is true and no blind description was provided', () => {
    const resolved = resolvePublicEmployer({
      orgId: baseOrg.id,
      organization: baseOrg,
      clientCompany: clientSecret,
      hideClientIdentity: true,
      displayCompanyName: null,
      displayCompanyDescription: null,
    });
    expect(resolved).toEqual({
      id: '',
      name: 'Confidential Client',
      industry: 'FinTech & Financial Services',
      description: null,
      website: null,
      location: null,
      companySize: null,
      isConfidential: true,
    });
  });

  it('omits agency Recruiting & Staffing industry on confidential mandates without a client record', () => {
    const resolved = resolvePublicEmployer({
      orgId: baseOrg.id,
      organization: baseOrg,
      hideClientIdentity: true,
    });
    expect(resolved).toEqual({
      id: '',
      name: 'Confidential Client',
      industry: null,
      description: null,
      website: null,
      location: null,
      companySize: null,
      isConfidential: true,
    });
  });

  it.each([undefined, null])(
    'masks a linked client when hideClientIdentity was not loaded (%s)',
    (hideClientIdentity) => {
      const sanitized = sanitizeMandateEmployer({
        orgId: baseOrg.id,
        organization: baseOrg,
        clientCompany: clientSecret,
        hiringManagerName: 'Globex Hiring Lead',
        hideClientIdentity,
      });
      expect(sanitized.organization).toMatchObject({
        id: '',
        name: 'Confidential Client',
        isConfidential: true,
      });
      expect(JSON.stringify(sanitized)).not.toContain('Globex');
    },
  );

  it('names the public employer of an application, then its plan organization, then the fallback', () => {
    const hiringPlan = { organization: baseOrg };
    const visible = { hideClientIdentity: false, organization: baseOrg, clientCompany: visibleClient };
    const hidden = { ...visible, hideClientIdentity: true };
    expect(publicApplicationEmployerName({ mandate: visible, hiringPlan }, 'us')).toBe('Acme Holdings');
    expect(publicApplicationEmployerName({ mandate: hidden, hiringPlan }, 'us')).toBe('Confidential Client');
    expect(publicApplicationEmployerName({ mandate: null, hiringPlan }, 'us')).toBe('Example Corp');
    expect(publicApplicationEmployerName(null, 'us')).toBe('us');
  });

  it('gives nothing that links a confidential role to the same poster\'s named role', () => {
    const poster = { id: 'org-poster', name: 'Example Staffing' };
    const named = sanitizeMandateEmployer({ orgId: poster.id, organization: poster });
    const confidential = sanitizeMandateEmployer({
      orgId: poster.id,
      organization: poster,
      hideClientIdentity: true,
    });

    expect(named).not.toHaveProperty('orgId');
    expect(named.organization?.id).toBe(poster.id);
    expect(confidential.organization?.id).toBe('');
    expect(JSON.stringify(confidential)).not.toContain(poster.id);
  });

  it('sanitizes nested mandate inside referrals, applications, and savedJobs', () => {
    const row = sanitizeNestedMandateEmployer({
      id: 'ref-1',
      status: 'INTERVIEW',
      mandate: {
        id: 'mandate-secret',
        orgId: baseOrg.id,
        title: 'Team Lead - B2B Inside Sales',
        organization: baseOrg,
        clientCompany: clientSecret,
        hideClientIdentity: true,
        displayCompanyName: 'Confidential B2B Trade Platform',
        internalNotes: 'Boolean string secret',
      },
    });
    expect(row.mandate.organization.name).toBe('Confidential B2B Trade Platform');
    expect(JSON.stringify(row)).not.toContain('Globex');
    expect(JSON.stringify(row)).not.toContain('Boolean string secret');
  });

  it.each(['organization', 'clientCompany'])(
    'shows only the industry of the %s behind a display name',
    (source) => {
      const employer = {
        id: 'real-id',
        name: 'Harbour Works',
        industry: 'Software',
        description: 'Harbour Works builds port software.',
        website: 'https://harbourworks.example',
        location: 'Pune',
        companySize: '51-200 employees',
      };
      const role = { hideClientIdentity: false, [source]: employer };

      expect(
        resolvePublicEmployer({ ...role, displayCompanyName: 'A logistics software company' }),
      ).toEqual({
        id: '',
        name: 'A logistics software company',
        industry: 'Software',
        description: null,
        website: null,
        location: null,
        companySize: null,
      });
      // Repeating the real name is not an alias
      expect(
        resolvePublicEmployer({ ...role, displayCompanyName: ' harbour works ' }),
      ).toMatchObject({ website: 'https://harbourworks.example', location: 'Pune' });
    },
  );
});
