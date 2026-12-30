import { isCompanyOverview, readEmployerHints, withoutEmployer } from './employer-hints.util';

const JD = [
  'Farrow Technologies Pvt. Ltd.',
  'www.farrowtech.example',
  'Job Code: FT-2041',
  'Senior Python Engineer, Pune',
  'Farrow is headquartered in Chennai and builds payment software.',
].join('\n');

describe('readEmployerHints', () => {
  it('keeps what the JD states', () => {
    const answer = {
      employerName: ' Farrow Technologies Pvt. Ltd. ',
      employerWebsite: 'https://www.farrowtech.example',
      employerLocation: 'Chennai, India',
      employerDescription: 'Builds payment software.',
      internalRefCode: 'FT-2041',
      isConfidential: false,
    };
    expect(readEmployerHints(JD, answer)).toEqual({
      ...answer,
      employerName: 'Farrow Technologies Pvt. Ltd.',
    });
  });

  it('drops anything the AI worked out or made up', () => {
    const guessed = readEmployerHints('Our client is a leading private bank in Mumbai.', {
      employerName: 'Harbour Bank',
      employerWebsite: 'https://harbourbank.example',
      employerLocation: 'Mumbai',
      employerDescription: 'A leading private bank.',
      internalRefCode: 'HB-1001',
      isConfidential: false,
    });
    expect(guessed).toEqual({
      employerName: '',
      employerWebsite: '',
      employerLocation: '',
      employerDescription: '',
      internalRefCode: '',
      isConfidential: true,
    });
  });

  it.each([
    ['a leading bank', 'Join a leading bank.'],
    ['The organisation', 'The organisation is growing.'],
    ['Confidential', 'Company: Confidential'],
    ['Our Client', 'Our Client needs a manager.'],
    [42, '42 openings'],
    [null, 'null'],
  ])('does not take %p for a name', (employerName, jd) => {
    expect(readEmployerHints(jd, { employerName }).employerName).toBe('');
  });

  it('keeps only the part of a name the JD states', () => {
    const read = (jd: string) =>
      readEmployerHints(jd, { employerName: 'Farrow Technologies' }).employerName;
    expect(read('Life at Farrow')).toBe('Farrow');
    expect(read('Experience with farrow pens')).toBe('');
    expect(read('Life at FarrowPay')).toBe('');
  });

  it('accepts a real name that starts with "The"', () => {
    const jd = 'The Farrow Group is hiring.';
    expect(readEmployerHints(jd, { employerName: 'The Farrow Group' }).employerName).toBe(
      'The Farrow Group',
    );
  });

  it.each([
    ['Client: Acme Labs | Location: Pune', 'Acme Labs'],
    ['• Company Name – Acme Labs', 'Acme Labs'],
    ['Company Acme Labs', 'Acme Labs'],
    ['Company Secretary', ''],
    ['Company Overview', ''],
    ['Client Location: Pune', ''],
    ['Company: Confidential', ''],
  ])('reads a label without AI: %s', (line, expected) => {
    expect(readEmployerHints(`Sales Manager\n${line}\nLead the team.`).employerName).toBe(expected);
  });

  it.each([
    ['Job ID: FT-2041', 'FT-2041'],
    ['Position: Senior Manager\nRef: AB/1234', 'AB/1234'],
    ['Title – CLT-0099 – Manager', 'CLT-0099'],
    ['Position: Senior Manager', ''],
    ['Experience: 10-15 years', ''],
  ])('reads a job code without AI: %s', (jd, expected) => {
    expect(readEmployerHints(jd).internalRefCode).toBe(expected);
  });

  it.each([
    ['Our client is a global bank.', true],
    ['We are hiring for one of the leading manufacturing companies: a leading steel company.', true],
    ['The organisation is a joint venture.', true],
    ['Acme Labs: the client name is confidential.', true],
    ['Lead the sales team and report to the CEO.', false],
    ['Company: Acme Labs\nThe company is a leading software company.', false],
  ])('notices an employer that is described but not named: %s', (jd, expected) => {
    expect(readEmployerHints(jd).isConfidential).toBe(expected);
  });

  it('only takes a real true from the AI, and never lets it overrule the text', () => {
    expect(readEmployerHints('Sales role.', { isConfidential: true }).isConfidential).toBe(true);
    expect(readEmployerHints('Sales role.', { isConfidential: 'false' }).isConfidential).toBe(false);
    expect(
      readEmployerHints('Our client is a bank.', { isConfidential: false }).isConfidential,
    ).toBe(true);
  });
});

describe('withoutEmployer', () => {
  const farrow = [{ employerName: 'Farrow Technologies Pvt Ltd', employerWebsite: 'farrow.example' }];
  const title = (text: string, isHidden = true) =>
    withoutEmployer({ title: text }, farrow, isHidden).title;

  it.each([
    'Farrow Technologies – Sales Manager',
    'Sales Manager at Farrow Technologies Pvt Ltd',
    'Sales Manager | FARROW TECHNOLOGIES | farrow.example',
    'Sales Manager (Farrow)',
    'Farrow’s Sales Manager',
  ])('keeps the rest of the title: %s', (text) => {
    expect(title(text)).toBe('Sales Manager');
  });

  it('clears other fields of a hidden role that name the employer', () => {
    const fields = {
      teamDescription: 'The Farrow sales team.',
      educationRequirement: 'MBA',
      noticePeriodPref: 'As per Farrow policy',
      mandatorySkills: ['Sales', 'Farrow CRM'],
      description: 'Lead the team. Join Farrow today.\n- Work at Farrow Technologies\n- Hit targets',
      numberOfOpenings: 2,
    };
    expect(withoutEmployer(fields, farrow, true)).toEqual({
      teamDescription: '',
      educationRequirement: 'MBA',
      noticePeriodPref: '',
      mandatorySkills: ['Sales'],
      description: 'Lead the team.\n- Hit targets',
      numberOfOpenings: 2,
    });
  });

  it('leaves skills and typed descriptions alone when the employer is public', () => {
    const fields = { mandatorySkills: ['Farrow Technologies CRM'], description: 'Join Farrow.' };
    expect(withoutEmployer(fields, farrow, false)).toEqual(fields);
    expect(title('Farrow Technologies – Sales Manager', false)).toBe('Sales Manager');
  });

  it('does nothing when no employer was found', () => {
    const fields = { title: 'Sales Manager', teamDescription: 'A team of five.' };
    expect(withoutEmployer(fields, [{ employerName: '', employerWebsite: '' }, {}], true)).toEqual(
      fields,
    );
  });
});

describe('isCompanyOverview', () => {
  it('tells the company from the team', () => {
    const overview = 'Farrow is a leading payments company founded in 2010.';
    expect(isCompanyOverview(overview, '')).toBe(true);
    expect(isCompanyOverview('Builds payment software.', 'Builds payment software.')).toBe(true);
    expect(isCompanyOverview('You will join a team of five and report to the CTO.', '')).toBe(false);
    expect(isCompanyOverview('', '')).toBe(false);
    expect(isCompanyOverview(null, '')).toBe(false);
  });
});
