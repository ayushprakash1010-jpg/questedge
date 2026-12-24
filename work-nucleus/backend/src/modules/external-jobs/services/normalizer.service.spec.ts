import { NormalizerService } from './normalizer.service';
import { RawExternalJob } from '../connectors/connector.interface';

describe('NormalizerService', () => {
  let service: NormalizerService;

  beforeEach(() => {
    service = new NormalizerService();
  });

  // ── Helper to create a minimal raw job ────────────────────────────
  function makeRawJob(overrides: Partial<RawExternalJob> = {}): RawExternalJob {
    return {
      sourceId: 'test-123',
      title: 'Software Engineer',
      companyName: 'TestCo',
      applyUrl: 'https://example.com/apply',
      isRemote: false,
      tags: [],
      ...overrides,
    } as RawExternalJob;
  }

  // ── normalize() ───────────────────────────────────────────────────

  describe('normalize()', () => {
    it('should return a valid NormalizedJob with all required fields', () => {
      const raw = makeRawJob();
      const result = service.normalize(raw, 'greenhouse');

      expect(result.sourceName).toBe('greenhouse');
      expect(result.sourceId).toBe('test-123');
      expect(result.title).toBe('Software Engineer');
      expect(result.companyName).toBe('TestCo');
      expect(result.applyUrl).toBe('https://example.com/apply');
      expect(result.applyType).toBe('redirect');
      expect(result.isActive).toBe(true);
      expect(result.contentHash).toBeDefined();
      expect(result.urlHash).toBeDefined();
      expect(Array.isArray(result.extractedSkills)).toBe(true);
      expect(Array.isArray(result.tags)).toBe(true);
    });

    it('should pass through salary fields', () => {
      const raw = makeRawJob({
        salaryMin: 1000000,
        salaryMax: 2000000,
        salaryCurrency: 'INR',
        salaryPeriod: 'yearly',
        salaryRaw: '₹10L - ₹20L',
      });
      const result = service.normalize(raw, 'lever');
      expect(result.salaryMin).toBe(1000000);
      expect(result.salaryMax).toBe(2000000);
      expect(result.salaryCurrency).toBe('INR');
    });

    it('should generate descriptionSnippet from HTML when no plain text', () => {
      const raw = makeRawJob({
        descriptionHtml: '<p>We are looking for a <strong>Node.js</strong> developer to join our team. Must have experience with React and TypeScript.</p>',
        descriptionPlain: undefined,
      });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.descriptionSnippet).toBeDefined();
      expect(result.descriptionSnippet!.length).toBeLessThanOrEqual(200);
      expect(result.descriptionPlain).toContain('Node.js');
    });
  });

  // ── Location Normalization ────────────────────────────────────────

  describe('location normalization', () => {
    it('should normalize Bangalore → Bengaluru', () => {
      const raw = makeRawJob({ locationRaw: 'Bangalore, India' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.city).toBe('Bengaluru');
      expect(result.state).toBe('Karnataka');
      expect(result.country).toBe('IN');
    });

    it('should normalize Bombay → Mumbai', () => {
      const raw = makeRawJob({ locationRaw: 'Bombay' });
      const result = service.normalize(raw, 'lever');
      expect(result.city).toBe('Mumbai');
      expect(result.state).toBe('Maharashtra');
    });

    it('should normalize Gurgaon → Gurugram', () => {
      const raw = makeRawJob({ locationRaw: 'Gurgaon, Haryana' });
      const result = service.normalize(raw, 'lever');
      expect(result.city).toBe('Gurugram');
      expect(result.state).toBe('Haryana');
    });

    it('should normalize Calcutta → Kolkata', () => {
      const raw = makeRawJob({ locationRaw: 'Calcutta' });
      const result = service.normalize(raw, 'lever');
      expect(result.city).toBe('Kolkata');
      expect(result.state).toBe('West Bengal');
    });

    it('should normalize Trivandrum → Thiruvananthapuram', () => {
      const raw = makeRawJob({ locationRaw: 'Trivandrum' });
      const result = service.normalize(raw, 'lever');
      expect(result.city).toBe('Thiruvananthapuram');
      expect(result.state).toBe('Kerala');
    });

    it('should normalize Vizag → Visakhapatnam', () => {
      const raw = makeRawJob({ locationRaw: 'Vizag, Andhra Pradesh' });
      const result = service.normalize(raw, 'lever');
      expect(result.city).toBe('Visakhapatnam');
      expect(result.state).toBe('Andhra Pradesh');
    });

    it('should use provided city directly if already canonical', () => {
      const raw = makeRawJob({ city: 'Pune', country: 'IN' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.city).toBe('Pune');
      expect(result.state).toBe('Maharashtra');
    });

    it('should detect US country from location string', () => {
      const raw = makeRawJob({ locationRaw: 'San Francisco, USA' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.country).toBe('US');
    });

    it('should detect UK country from location string', () => {
      const raw = makeRawJob({ locationRaw: 'London, United Kingdom' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.country).toBe('GB');
    });

    it('should build remote location string', () => {
      const raw = makeRawJob({ locationRaw: 'Pune, India', isRemote: true });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.location).toContain('Remote');
      expect(result.isRemote).toBe(true);
    });

    it('should return "Remote" when no location and isRemote', () => {
      const raw = makeRawJob({ isRemote: true });
      const result = service.normalize(raw, 'remotive');
      expect(result.location).toBe('Remote');
    });
  });

  // ── Skill Extraction ──────────────────────────────────────────────

  describe('extractSkills()', () => {
    it('should extract known skills from description text', () => {
      const skills = service.extractSkills(
        'We need a developer with React, Node.js, and TypeScript experience',
        'Full Stack Developer',
        [],
      );
      expect(skills).toContain('React');
      expect(skills).toContain('Typescript');
    });

    it('should extract skills from title', () => {
      const skills = service.extractSkills(
        'Build modern applications',
        'Python Django Developer',
        [],
      );
      expect(skills).toContain('Python');
      expect(skills).toContain('Django');
    });

    it('should extract skills from tags', () => {
      const skills = service.extractSkills(
        'Great opportunity',
        'Developer',
        ['python', 'aws', 'docker'],
      );
      expect(skills).toContain('Python');
      expect(skills).toContain('Aws');
      expect(skills).toContain('Docker');
    });

    it('should not exceed 30 skills', () => {
      const lotsOfSkills =
        'javascript typescript python java go rust ruby php react angular vue nextjs nodejs express nestjs django flask fastapi spring rails aws azure gcp docker kubernetes terraform postgresql mysql mongodb redis elasticsearch graphql kafka html css tailwind git linux devops';
      const skills = service.extractSkills(lotsOfSkills, 'Engineer', []);
      expect(skills.length).toBeLessThanOrEqual(30);
    });

    it('should return empty for irrelevant text', () => {
      const skills = service.extractSkills(
        'We are looking for a janitor',
        'Office Cleaner',
        [],
      );
      expect(skills.length).toBe(0);
    });

    it('should not extract Go from common English phrases in non-tech roles', () => {
      const skills = service.extractSkills(
        'Help enterprise customers go live and go beyond quarterly targets with go to market execution.',
        'Enterprise Account Executive',
        [],
      );
      expect(skills).not.toContain('Go');
    });

    it('should extract C++ and Go when genuinely listed as skills', () => {
      const skills = service.extractSkills(
        'Looking for backend engineers experienced in Go, Rust, and C++ services.',
        'Senior Backend Engineer',
        [],
      );
      expect(skills).toContain('Go');
      expect(skills).toContain('Rust');
      expect(skills).toContain('C++');
    });
  });

  // ── Experience Level Inference ────────────────────────────────────

  describe('experience level inference', () => {
    it('should detect Intern from title', () => {
      const raw = makeRawJob({ title: 'Software Engineer Intern' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.experienceLevel).toBe('Intern');
    });

    it('should detect Fresher from description', () => {
      const raw = makeRawJob({
        title: 'Developer',
        descriptionPlain: 'This is a fresher position',
      });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.experienceLevel).toBe('Fresher');
    });

    it('should detect Senior from title', () => {
      const raw = makeRawJob({ title: 'Senior Software Engineer' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.experienceLevel).toBe('Senior');
    });

    it('should detect Lead/Manager from title', () => {
      const raw = makeRawJob({ title: 'Engineering Manager' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.experienceLevel).toBe('Lead');
    });

    it('should return undefined for ambiguous title', () => {
      const raw = makeRawJob({ title: 'Software Engineer' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.experienceLevel).toBeUndefined();
    });
  });

  // ── Workplace Type Normalization ──────────────────────────────────

  describe('workplace type normalization', () => {
    it('should normalize "remote" type', () => {
      const raw = makeRawJob({ workplaceType: 'remote' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.workplaceType).toBe('Remote');
    });

    it('should normalize "hybrid" type', () => {
      const raw = makeRawJob({ workplaceType: 'hybrid' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.workplaceType).toBe('Hybrid');
    });

    it('should normalize "on-site" type', () => {
      const raw = makeRawJob({ workplaceType: 'on-site' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.workplaceType).toBe('OnSite');
    });

    it('should infer Remote from isRemote flag', () => {
      const raw = makeRawJob({ isRemote: true });
      const result = service.normalize(raw, 'remotive');
      expect(result.workplaceType).toBe('Remote');
      expect(result.isRemote).toBe(true);
    });

    it('should infer hybrid from description text', () => {
      const raw = makeRawJob({
        descriptionPlain: 'This role supports a hybrid work model',
      });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.workplaceType).toBe('Hybrid');
    });

    it('should default to OnSite', () => {
      const raw = makeRawJob();
      const result = service.normalize(raw, 'greenhouse');
      expect(result.workplaceType).toBe('OnSite');
    });
  });

  // ── Company Name Normalization ────────────────────────────────────

  describe('company name normalization', () => {
    it('should capitalize single-word lowercase name', () => {
      const raw = makeRawJob({ companyName: 'razorpay' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.companyName).toBe('Razorpay');
    });

    it('should preserve multi-word names', () => {
      const raw = makeRawJob({ companyName: 'Tata Consultancy Services' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.companyName).toBe('Tata Consultancy Services');
    });

    it('should use "Unknown" for empty name', () => {
      const raw = makeRawJob({ companyName: '' });
      const result = service.normalize(raw, 'greenhouse');
      expect(result.companyName).toBe('Unknown');
    });
  });

  // ── Content Hashing ───────────────────────────────────────────────

  describe('content hashing', () => {
    it('should produce consistent hash for same inputs', () => {
      const a = service.computeContentHash('Dev', 'Co', 'Mumbai');
      const b = service.computeContentHash('Dev', 'Co', 'Mumbai');
      expect(a).toBe(b);
    });

    it('should produce different hash for different inputs', () => {
      const a = service.computeContentHash('Dev', 'Co', 'Mumbai');
      const b = service.computeContentHash('PM', 'Co', 'Mumbai');
      expect(a).not.toBe(b);
    });

    it('should be case-insensitive', () => {
      const a = service.computeContentHash('Dev', 'Co', 'Mumbai');
      const b = service.computeContentHash('dev', 'co', 'mumbai');
      expect(a).toBe(b);
    });

    it('should return a 32-char hex string', () => {
      const hash = service.computeContentHash('A', 'B', 'C');
      expect(hash.length).toBe(32);
      expect(/^[0-9a-f]+$/.test(hash)).toBe(true);
    });
  });

  // ── Repeated company text and risky tags (wording from real postings) ──

  describe('role text and tags', () => {
    const tagsOf = (title: string, role: string[], company: string[] = []) => {
      const descriptionHtml = [...company, ...role].map((text) => `<p>${text}</p>`).join('');
      const repeated = new Set(company.map((text) => text.toLowerCase()));
      return service.normalize(makeRawJob({ title, descriptionHtml }), 'greenhouse', repeated)
        .extractedSkills;
    };

    it('gives the PagerDuty sales analyst no Go, Devops or Ai tag', () => {
      const tags = tagsOf(
        'Senior Sales and Strategy Operations Analyst',
        [
          'Shape the processes and go-to-market support model for a growing organization.',
          'Work with leaders on planning, reporting and quarterly business reviews with the rest of the team.',
          'Experience in the incident management, observability, DevOps, or IT operations industry',
        ],
        [
          'PagerDuty, Inc. is the global leader in AI-first digital operations.',
          'Go behind-the-scenes on our careers site',
        ],
      );
      expect(tags).toEqual([]);
    });

    it('keeps the genuine Agile tag of the GitLab marketing role and drops Ai', () => {
      const tags = tagsOf(
        'Senior Regional Marketing Manager',
        [
          "You'll own GitLab's marketing strategy and budget for the market, and work with the Korea sales team to reach senior technology and business leaders.",
          'Understanding of agile software development and how development teams work with enterprise tools.',
        ],
        ['We embrace AI as a core productivity multiplier in how our team works.'],
      );
      expect(tags).toEqual(['Agile']);
    });

    it('keeps Rest and React for the LangChain frontend role', () => {
      const tags = tagsOf('Frontend Engineer', [
        'Strong proficiency in React, JavaScript and TypeScript',
        'Familiarity with REST APIs and experience working closely with backend teams',
      ]);
      expect(tags).toEqual(expect.arrayContaining(['React', 'Rest', 'Typescript', 'Javascript']));
    });

    it('does not take everyday words for skills', () => {
      const tags = tagsOf('Partnerships Manager', [
        'Lead our Go-to-Market plan, Go To Market launches and Pay-As-You-Go pricing with the rest of the team.',
        'Express interest in payment rails, give swift answers, sketch ideas and spark conversations.',
        'Data is encrypted at rest. The programme starts in Spring 2027 and needs A/B testing on mobile devices.',
        'Bootstrap new markets, react to change and stay agile while using AI tools every day.',
      ]);
      expect(tags).toEqual([]);
    });

    it.each([
      ['Our gateways use Python and Go', 'Go'],
      ['Experience with Go or another systems language', 'Go'],
      ['Golang services in production', 'Go'],
      ['Design RESTful services', 'Rest'],
      ['Java, Spring and Hibernate', 'Spring'],
      ['Node.js, Express and Postgres', 'Express'],
      ['Ruby on Rails monolith', 'Rails'],
      ['Tune Apache Spark jobs', 'Spark'],
      ['Native apps in Swift and Kotlin', 'Swift'],
      ['Three years of experience in SRE or DevOps', 'Devops'],
      ['Production AI/ML systems', 'Ai'],
      ['Write unit testing suites', 'Testing'],
    ])('accepts the clear form "%s"', (text, tag) => {
      expect(service.extractSkills(text, 'Engineer')).toContain(tag);
    });

    it('does not tag a job with its own employer or with unconfirmed board tags', () => {
      const raw = makeRawJob({
        companyName: 'Datadog',
        title: 'Account Executive',
        descriptionHtml: '<p>Sell the Datadog platform. Python is a plus.</p>',
        tags: ['devops', 'testing', 'aws'],
      });
      expect(service.normalize(raw, 'remoteok').extractedSkills).toEqual(['Python', 'Aws']);
    });

    it('lists a skill once, however the text and the board tags spell it', () => {
      const skills = service.extractSkills(
        'You will write Golang and Go services on AWS and k8s (Kubernetes).',
        'Backend Engineer',
        ['AWS', 'golang', 'CSS', 'css'],
      );
      expect([...skills].sort()).toEqual(['Aws', 'CSS', 'Go', 'Kubernetes']);
    });

    it('starts the card text with the role and keeps the full description', () => {
      const about = 'Acme is the leading platform for everything.';
      const role = `You will run our India support team. ${'It covers planning and hiring. '.repeat(8)}`;
      const raw = makeRawJob({ descriptionHtml: `<p>${about}</p><p>${role}</p>` });
      const result = service.normalize(raw, 'greenhouse', new Set([about.toLowerCase()]));
      expect(result.descriptionSnippet).toMatch(/^You will run our India support team\./);
      expect(result.descriptionPlain).toContain(about);
    });

    it('falls back to the full text when almost nothing else is left', () => {
      const raw = makeRawJob({ descriptionHtml: '<p>Acme builds tools.</p><p>Apply now</p>' });
      const result = service.normalize(raw, 'greenhouse', new Set(['acme builds tools.']));
      expect(result.descriptionSnippet).toBe('Acme builds tools. Apply now');
    });
  });

  // ── Places ────────────────────────────────────────────────────────

  describe('real places', () => {
    it.each([
      ['Mexico', 'MX', 'Mexico'],
      ['San Francisco', 'US', 'San Francisco'],
      ['Indianapolis, IN', 'US', 'Indianapolis, IN'],
      ['Remote - US; USA', 'US', 'Remote - US; USA'],
    ])('stores "%s" as %s instead of India', (locationRaw, country, location) => {
      const isRemote = /remote/i.test(locationRaw);
      const result = service.normalize(makeRawJob({ locationRaw, isRemote }), 'greenhouse');
      expect(result).toMatchObject({ country, location });
    });

    it('does not call a hybrid job remote', () => {
      const raw = makeRawJob({ locationRaw: 'Bengaluru', isRemote: true, workplaceType: 'Hybrid' });
      expect(service.normalize(raw, 'ashby')).toMatchObject({
        isRemote: false,
        workplaceType: 'Hybrid',
        location: 'Bengaluru, Karnataka',
      });
    });
  });

  // ── Values the filters rely on ────────────────────────────────────

  describe('values used by the filters', () => {
    const levelOf = (title: string, descriptionPlain = '') =>
      service.normalize(makeRawJob({ title, descriptionPlain }), 'greenhouse').experienceLevel;

    it('lets the title decide the level before the description', () => {
      const text = 'A graduate degree is preferred. You will mentor junior engineers and interns.';
      expect(levelOf('Senior Data Engineer', text)).toBe('Senior');
      expect(levelOf('Marketing Manager', text)).toBe('Lead');
      expect(levelOf('Data Engineer', text)).toBeUndefined();
      expect(levelOf('Graduate Data Engineer', text)).toBe('Fresher');
      expect(levelOf('Data Engineer', 'Recent graduates are welcome')).toBe('Fresher');
    });

    it.each([
      ['Data Science Intern', undefined, 'Internship'],
      ['Data Analyst', 'Intern', 'Internship'],
      ['Data Analyst', 'Temporary', 'Contract'],
      ['Internal Auditor', 'FullTime', 'FullTime'],
      ['Data Analyst', undefined, undefined],
    ])('stores the employment type of "%s" (%s) as %s', (title, employmentType, expected) => {
      const result = service.normalize(makeRawJob({ title, employmentType }), 'ashby');
      expect(result.employmentType).toBe(expected);
    });

    it.each([
      ['yearly', 'YEAR'], ['1 YEAR', 'YEAR'], ['per-year-salary', 'YEAR'],
      ['monthly', 'MONTH'], ['per-month-salary', 'MONTH'], ['1 HOUR', 'HOUR'], [undefined, undefined],
    ])('stores the pay period "%s" as %s', (salaryPeriod, expected) => {
      expect(service.normalize(makeRawJob({ salaryPeriod }), 'ashby').salaryPeriod).toBe(expected);
    });
  });

  // ── Change check ──────────────────────────────────────────────────

  describe('change check', () => {
    const hashOf = (overrides: Partial<RawExternalJob>, repeated?: Set<string>) =>
      service.normalize(
        makeRawJob({ descriptionPlain: 'Build APIs in Python.', ...overrides }),
        'greenhouse',
        repeated,
      ).contentHash;

    it('notices an edited description, pay, employment type, workplace or link', () => {
      const before = hashOf({});
      expect(hashOf({ descriptionPlain: 'Build APIs in Java.' })).not.toBe(before);
      expect(hashOf({ salaryMax: 2500000 })).not.toBe(before);
      expect(hashOf({ employmentType: 'Contract' })).not.toBe(before);
      expect(hashOf({ workplaceType: 'Hybrid' })).not.toBe(before);
      expect(hashOf({ applyUrl: 'https://example.com/other' })).not.toBe(before);
    });

    it('ignores new tracking codes and changes in the text of other jobs', () => {
      const before = hashOf({ applyUrl: 'https://example.com/apply?t=1' });
      expect(hashOf({ applyUrl: 'https://example.com/apply?t=2' })).toBe(before);
      expect(
        hashOf({ applyUrl: 'https://example.com/apply?t=1' }, new Set(['build apis in python.'])),
      ).toBe(before);
    });
  });

  // ── URL Hashing ───────────────────────────────────────────────────

  describe('URL hashing', () => {
    it('should normalize trailing slashes', () => {
      const a = service.computeUrlHash('https://example.com/apply/');
      const b = service.computeUrlHash('https://example.com/apply');
      expect(a).toBe(b);
    });

    it('should normalize protocol', () => {
      const a = service.computeUrlHash('https://example.com/apply');
      const b = service.computeUrlHash('http://example.com/apply');
      expect(a).toBe(b);
    });

    it('should be case-insensitive', () => {
      const a = service.computeUrlHash('HTTPS://Example.Com/Apply');
      const b = service.computeUrlHash('https://example.com/apply');
      expect(a).toBe(b);
    });
  });

  // ── "Work from anywhere", but not really ──────────────────────────

  describe('a limit that is only written in the description', () => {
    const limit = 'DO NOT APPLY IF YOU ARE NOT LIVING IN THE UNITED STATES.';
    const normalize = (locationRaw: string, descriptionPlain: string) =>
      service.normalize(
        makeRawJob({ locationRaw, isRemote: true, workplaceType: 'Remote', descriptionPlain }),
        'remoteok',
      );

    it('takes the job out of the list for India', () => {
      expect(normalize('Worldwide', 'Answer calls from home.').country).toBe('WW');
      expect(normalize('Worldwide', limit).country).toBe('US');
    });

    it('never overrules a place that the job site gives', () => {
      expect(normalize('India', limit).country).toBe('IN');
      expect(normalize('Germany', limit).country).toBe('DE');
    });

    it('keeps the hash of all other jobs, so the sync does not rewrite them', () => {
      // Computed with the code before this rule existed.
      expect(normalize('Worldwide', 'Answer calls from home.').contentHash).toBe('00937d8084a8d33c98f6d32ddb41ede9');
    });
  });
});
