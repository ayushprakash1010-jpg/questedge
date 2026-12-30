import { resolvePublicEmployer } from './organization-profile';

describe('a display name that replaces a visible client', () => {
  const client = {
    id: 'client-1',
    name: 'Bright Retail',
    industry: 'Retail',
    description: 'Bright Retail runs 40 stores.',
    website: 'https://bright-retail.example',
    location: 'Pune',
    companySize: '51-200 employees',
  };
  const mandate = {
    hideClientIdentity: false,
    clientCompany: client,
    organization: { id: 'org-1', name: 'Example Staffing' },
  };

  it('drops every client detail that would reveal the real name', () => {
    expect(resolvePublicEmployer({ ...mandate, displayCompanyName: 'Growth Partner' })).toEqual({
      id: '',
      name: 'Growth Partner',
      industry: 'Retail',
      description: null,
      website: null,
      location: null,
      companySize: null,
    });
  });

  it('keeps the description written for this job, and the "Posted via" badge', () => {
    const employer = resolvePublicEmployer({
      ...mandate,
      displayCompanyName: 'Growth Partner',
      displayCompanyDescription: 'A growing retail chain.',
      showPostedVia: true,
    });
    expect(employer).toMatchObject({
      description: 'A growing retail chain.',
      postedVia: 'Example Staffing',
    });
  });

  it.each([null, '', ' bright RETAIL '])('keeps the full profile when it is %j', (name) => {
    expect(resolvePublicEmployer({ ...mandate, displayCompanyName: name })).toEqual({
      ...client,
      name: name?.trim() || client.name,
    });
  });
});
