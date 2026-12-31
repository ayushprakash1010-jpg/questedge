import { cleanParsedResume } from './parsed-resume.util';

const EMPTY = {
  name: '',
  email: '',
  phone: '',
  headline: '',
  summary: '',
  currentDesignation: '',
  currentCompany: '',
  experienceYears: 0,
  skills: [],
  education: [],
  certifications: [],
  projects: [],
  currentLocation: '',
  linkedin: '',
  github: '',
  portfolio: '',
};

describe('cleanParsedResume', () => {
  it('keeps a normal answer', () => {
    const answer = {
      ...EMPTY,
      name: 'Asha Rao',
      email: 'Asha@Example.com',
      phone: '+91 98765 43210',
      experienceYears: 4,
      skills: ['Excel', { name: 'Sales' }],
      education: ['BCom, Pune University (2018)', { degree: 'MBA', institution: 'XLRI', year: 2020 }],
      certifications: [{ name: 'CFA', credentialUrl: 'https://example.com/cfa' }],
      projects: [
        { name: 'Branch launch', description: 'Opened 3 branches', technologies: ['Excel'], projectUrl: '' },
      ],
      linkedin: 'linkedin.com/in/asha',
    };
    expect(cleanParsedResume(answer)).toEqual({
      ...answer,
      email: 'asha@example.com',
      skills: ['Excel', 'Sales'],
      education: ['BCom, Pune University (2018)', 'MBA, XLRI, 2020'],
      linkedin: 'https://linkedin.com/in/asha',
    });
  });

  it('returns the full set of fields whatever the AI answered', () => {
    for (const answer of [
      null,
      undefined,
      'text',
      [],
      { name: { $ne: '' }, email: 7, phone: 'call me', skills: 'Excel', projects: [null, {}], education: {} },
    ]) {
      const cleaned = cleanParsedResume(answer);
      expect(Object.keys(cleaned)).toEqual(Object.keys(EMPTY));
      expect(cleaned).toMatchObject({ name: '', phone: '', skills: [], projects: [], education: [] });
    }
  });

  it('drops extra fields, markup and links that could run code', () => {
    const cleaned = cleanParsedResume({
      name: '<img src=x onerror=alert(1)>Asha\u0000 Rao',
      isVerified: true,
      role: 'ADMIN',
      portfolio: 'javascript:alert(1)',
      github: 'https://github.com.evil.example/asha',
      linkedin: 'https://user:pass@linkedin.com/in/asha',
      certifications: [
        { name: 'CFA', credentialUrl: 'data:text/html,hi' },
        { name: 'FRM', credentialUrl: 'javascript://example.com/%0aalert(1)' },
      ],
      projects: [{ name: 'Site', projectUrl: 'vbscript:x' }],
    });
    expect(Object.keys(cleaned)).toEqual(Object.keys(EMPTY));
    expect(cleaned).toMatchObject({ name: 'Asha Rao', portfolio: '', github: '', linkedin: '' });
    expect(cleaned.certifications.map((c) => c.credentialUrl)).toEqual(['', '']);
    expect(cleaned.projects[0].projectUrl).toBe('');
  });

  it('limits lengths, list sizes and years', () => {
    const cleaned = cleanParsedResume({
      summary: 'a'.repeat(50_000),
      skills: Array.from({ length: 5_000 }, (_, i) => `Skill ${i}`),
      experienceYears: 1e9,
    });
    expect(cleaned.summary).toHaveLength(2_000);
    expect(cleaned.skills).toHaveLength(60);
    expect(cleaned.experienceYears).toBe(60);
    expect(cleanParsedResume({ experienceYears: -5 }).experienceYears).toBe(0);
    expect(cleanParsedResume({ experienceYears: 'NaN' }).experienceYears).toBe(0);
  });
});
