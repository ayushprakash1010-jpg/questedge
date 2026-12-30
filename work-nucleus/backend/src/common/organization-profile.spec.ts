import {
  publicApplicationEmployerName,
  resolvePublicEmployer,
  sanitizeMandateEmployer,
  sanitizeNestedMandateEmployer,
} from './organization-profile';

describe('organization-profile employer resolution', () => {
  const baseOrg = {
    id: 'org-ignova',
    name: 'Ignova',
    industry: 'Recruiting & Staffing',
    description: 'Parent recruiting account',
    website: 'https://ignova.example',
    location: 'Mumbai',
    companySize: '11-50 employees',
  };

  const clientMorag = {
    id: 'client-morag',
    name: 'Morag Finserve',
    industry: 'FinTech & Financial Services',
    description: 'Boutique wealth advisory firm in Mumbai.',
    website: 'https://morag.example',
    location: 'Mumbai - Kalbadevi',
    companySize: '11-50 employees',
  };

  const clientSecret = {
    id: 'client-smfg',
    name: 'SMFG India Credit Co',
    industry: 'FinTech & Financial Services',
    description: 'SMFG internal description mentioning SMFG India Credit Co.',
    website: 'https://smfg.example',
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
      clientCompany: clientMorag,
      clientCompanyId: clientMorag.id,
      partnerAgency: { name: 'FundsIndia' },
      partnerAgencyId: 'agency-fi',
      hideClientIdentity: false,
      showPostedVia: true,
      internalRefCode: 'FI-005',
      internalNotes: 'SPOC Aswini Narayanan',
    });

    expect(sanitized.organization).toEqual({
      ...clientMorag,
      postedVia: 'FundsIndia',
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
      partnerAgency: { name: 'DENSi Nexus' },
      partnerAgencyId: 'agency-densi',
      hideClientIdentity: true,
      displayCompanyName: 'Confidential BFSI Client',
      displayCompanyDescription: 'Leading non-banking lender expanding in Western India.',
      showPostedVia: false,
      internalRefCode: 'DNSYN263',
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
    expect(serialized).not.toContain('SMFG');
    expect(serialized).not.toContain('client-smfg');
    expect(serialized).not.toContain('smfg.example');
    expect(serialized).not.toContain('DNSYN263');
    expect(serialized).not.toContain('Internal Remarks');
    expect(serialized).not.toContain('DENSi Nexus');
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
        hiringManagerName: 'SMFG Hiring Lead',
        hideClientIdentity,
      });
      expect(sanitized.organization).toMatchObject({
        id: '',
        name: 'Confidential Client',
        isConfidential: true,
      });
      expect(JSON.stringify(sanitized)).not.toContain('SMFG');
    },
  );

  it('names the public employer of an application, then its plan organization, then the fallback', () => {
    const hiringPlan = { organization: baseOrg };
    const visible = { hideClientIdentity: false, organization: baseOrg, clientCompany: clientMorag };
    const hidden = { ...visible, hideClientIdentity: true };
    expect(publicApplicationEmployerName({ mandate: visible, hiringPlan }, 'us')).toBe('Morag Finserve');
    expect(publicApplicationEmployerName({ mandate: hidden, hiringPlan }, 'us')).toBe('Confidential Client');
    expect(publicApplicationEmployerName({ mandate: null, hiringPlan }, 'us')).toBe('Ignova');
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
    expect(JSON.stringify(row)).not.toContain('SMFG');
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
