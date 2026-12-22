import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { FileUploadService } from '../file-upload/file-upload.service';
import { AiScreeningService } from './ai-screening.service';

describe('AiScreeningService inline JD drafting', () => {
  const createService = () => {
    const configService = {
      get: jest.fn((key: string) => (key === 'GEMINI_API_KEY' ? '' : undefined)),
    } as unknown as ConfigService;
    return new AiScreeningService(
      {} as PrismaService,
      configService,
      {} as FileUploadService,
    );
  };

  it('drafts a structured plain-text JD from role context when no API key is configured', async () => {
    const service = createService();
    const res = await service.generateMandate(
      [
        '[QUESTEDGE_INLINE_JD_REQUEST]',
        'Write a clear job description.',
        '<role_context>',
        'Title: Senior Backend Engineer',
        'Department: Engineering',
        'Company: Acme Labs',
        'Work Model: Hybrid',
        'Location: Bengaluru',
        'Experience: 4-7 years',
        'Mandatory Skills: Node.js, PostgreSQL',
        'Preferred Skills: Redis, Docker',
        '</role_context>',
      ].join('\n'),
    );

    expect(res.title).toBe('Senior Backend Engineer');
    expect(res.description).toContain('ABOUT THE ROLE');
    expect(res.description).toContain('Acme Labs is looking for a Senior Backend Engineer');
    expect(res.description).toContain('KEY RESPONSIBILITIES');
    expect(res.description).toContain('Core Skills: Node.js, PostgreSQL');
    expect(res.description).toContain('NICE TO HAVE');
    expect(res.description).not.toContain('###');
    expect(res.description).not.toContain('**');
  });

  it('expands existing rough notes cleanly into bullet points', async () => {
    const service = createService();
    const res = await service.generateMandate(
      [
        '[QUESTEDGE_INLINE_JD_REQUEST]',
        '<role_context>',
        'Title: Staff Product Designer',
        '</role_context>',
        '<existing_notes>',
        '- Own design system components\n- Partner with engineering leads',
        '</existing_notes>',
      ].join('\n'),
    );

    expect(res.description).toContain('• Own design system components');
    expect(res.description).toContain('• Partner with engineering leads');
  });

  it('returns context-aware suggestedSkills when drafting inline JD or requesting skill suggestions', async () => {
    const service = createService();

    const inlineRes = await service.generateMandate(
      [
        '[QUESTEDGE_INLINE_JD_REQUEST]',
        '<role_context>',
        'Title: Assistant HR Manager',
        'Department: Human Resources',
        '</role_context>',
      ].join('\n'),
    );
    expect(inlineRes.suggestedSkills).toEqual(
      expect.arrayContaining(['Human Resources', 'Talent Acquisition', 'Employee Relations']),
    );

    const skillRes = await service.generateMandate(
      [
        '[QUESTEDGE_SKILL_SUGGESTIONS_REQUEST]',
        'Title: HR Executive',
        'Department: Human Resources',
        '<existing_notes>',
        'Manage campus recruitment, onboarding, payroll, and employee relations.',
        '</existing_notes>',
      ].join('\n'),
    );
    expect(skillRes.suggestedSkills).toEqual(
      expect.arrayContaining(['Human Resources', 'Talent Acquisition', 'Payroll & Compensation']),
    );
  });

  it('parses and evaluates a Talent Scout resume with domain focus and suggested niches', async () => {
    const service = createService();
    const res = await service.analyzeRecruiterResume(
      [
        'Priya Nair',
        'priya.nair@example.com | +91 9876543210',
        'https://linkedin.com/in/priyanair-talent',
        'Senior Technical Recruiter specializing in Full-Stack React, Node.js, AWS, and AI hiring across FinTech startups.',
        'Education: B.Tech Computer Science, NIT Trichy',
      ].join('\n'),
    );

    expect(res.parsedProfile).toBeDefined();
    expect(res.parsedProfile.name).toBe('Priya Nair');
    expect(res.parsedProfile.linkedin).toContain('linkedin.com/in/priyanair-talent');
    expect(res.scoutEvaluation).toBeDefined();
    expect(res.scoutEvaluation.readinessScore).toBeGreaterThanOrEqual(50);
    expect(res.scoutEvaluation.readinessScore).toBeLessThanOrEqual(100);
    expect(res.scoutEvaluation.suggestedNiches).toEqual(
      expect.arrayContaining(['Software Engineering']),
    );
    expect(res.scoutEvaluation.strengths.length).toBeGreaterThan(0);
    expect(res.scoutEvaluation.summary.length).toBeGreaterThan(10);
  });

  it('extracts role, company, experience, location, education, and bulleted projects via resume heuristics', async () => {
    const service = createService();
    const res = await service.parseResumeToProfile(
      [
        'ARJUN MEHTA',
        'Senior Full Stack Developer',
        'Email: arjun.mehta@example.com | Phone: +91 9876543210',
        'Location: Bengaluru, India',
        'LinkedIn: linkedin.com/in/arjunmehta | GitHub: github.com/arjunmehta',
        'SUMMARY',
        'Senior Full Stack Developer with 5+ years of experience building scalable web applications using React, Node.js, and TypeScript. Designed distributed systems and mentored teams on WebSockets and microservices.',
        'WORK EXPERIENCE',
        'Senior Software Engineer — Swiggy (Mar 2022 – Present)',
        '• Built high-throughput order tracking systems with Node.js and Redis',
        'Software Engineer — Freshworks (Jun 2019 – Feb 2022)',
        '• Led migration of core CRM modules to React and TypeScript',
        'Junior Developer — Zoho (Jul 2018 – May 2019)',
        'EDUCATION',
        'B.Tech in Computer Science — NIT Surathkal (2014–2018) — CGPA: 8.6/10',
        'CERTIFICATIONS',
        'AWS Solutions Architect Associate (2023)',
        'Google Cloud Professional Developer (2022)',
        'PROJECTS',
        '• E-commerce Platform: Full-stack Next.js + NestJS platform with Stripe payments, serving 1000+ daily orders',
        '• Real-time Analytics Dashboard: Built with React, D3.js, and WebSockets for live data visualization',
        '• Open Source: Contributed to Next.js and NestJS repositories (5 merged PRs)',
      ].join('\n'),
    );

    expect(res.name).toBe('ARJUN MEHTA');
    expect(res.currentDesignation).toBe('Senior Software Engineer');
    expect(res.currentCompany).toBe('Swiggy');
    expect(res.experienceYears).toBe(5);
    expect(res.currentLocation).toBe('Bengaluru, India');
    expect(res.linkedin).toBe('https://linkedin.com/in/arjunmehta');
    expect(res.github).toBe('https://github.com/arjunmehta');
    expect(res.education).toEqual([
      'B.Tech in Computer Science — NIT Surathkal (2014–2018) — CGPA: 8.6/10',
    ]);
    expect(res.certifications).toHaveLength(2);
    expect(res.projects).toEqual([
      {
        name: 'E-commerce Platform',
        description:
          'Full-stack Next.js + NestJS platform with Stripe payments, serving 1000+ daily orders',
        technologies: [],
        projectUrl: '',
      },
      {
        name: 'Real-time Analytics Dashboard',
        description:
          'Built with React, D3.js, and WebSockets for live data visualization',
        technologies: [],
        projectUrl: '',
      },
      {
        name: 'Open Source',
        description:
          'Contributed to Next.js and NestJS repositories (5 merged PRs)',
        technologies: [],
        projectUrl: '',
      },
    ]);
  });

  it('infers experience years from work date spans and avoids false-positive education matches in prose', async () => {
    const service = createService();
    const res = await service.parseResumeToProfile(
      [
        'Ananya Rao',
        'Staff Platform Engineer',
        'ananya.rao@example.com | +91 9123456780',
        'Designed resilient systems across distributed teams using WebSockets and microservices.',
        'EXPERIENCE',
        'Staff Engineer — Razorpay (2019 – Present)',
        '• Scaled payment processing systems serving millions of requests',
      ].join('\n'),
    );

    const expectedYears = new Date().getFullYear() - 2019;
    expect(res.currentDesignation).toBe('Staff Engineer');
    expect(res.currentCompany).toBe('Razorpay');
    expect(res.experienceYears).toBe(expectedYears);
    expect(res.education).toEqual([]);
  });

  it('falls back to the subtitle below the candidate name when no experience section exists', async () => {
    const service = createService();
    const res = await service.parseResumeToProfile(
      [
        'Vikram Sharma',
        'Frontend Engineer',
        'vikram@example.com',
        'Location: Pune, India • Remote',
      ].join('\n'),
    );

    expect(res.currentDesignation).toBe('Frontend Engineer');
    expect(res.currentCompany).toBe('');
    expect(res.currentLocation).toBe('Pune, India');
  });

  it('handles messy resume headers, swapped company/role, bullet years, career gaps, and large inputs safely', async () => {
    const service = createService();
    const res = await service.parseResumeToProfile(
      [
        'RESUME',
        'Ankit Verma',
        '+91 9876543210',
        'EXPERIENCE',
        'Swiggy — Senior Software Engineer (2020 – 2022)',
        '• Migrated 1998 COBOL mainframe module to Node.js',
        'Backend Developer — Freshworks (2010 – 2012)',
        'PROJECTS',
        'Smart Tracker',
        '• Frontend: React and Tailwind dashboard',
        '• Backend: NestJS and PostgreSQL API',
        '0'.repeat(180_000),
      ].join('\n'),
    );

    expect(res.name).toBe('Ankit Verma');
    expect(res.currentDesignation).toBe('Senior Software Engineer');
    expect(res.currentCompany).toBe('Swiggy');
    expect(res.experienceYears).toBe(4);
    expect(res.projects).toHaveLength(1);
  });

  it('supports MM/YYYY spans, strips trailing project separators, handles SDE II, and rejects city/phone subtitles while keeping role titles', async () => {
    const service = createService();

    const mmYyyy = await service.parseResumeToProfile(
      [
        'Ritu Jain',
        'Gurugram, Haryana',
        'EXPERIENCE',
        'Amazon — SDE II (01/2018 - 05/2021)',
        'Software Engineer — Zoho (06/2021 - 08/2023)',
        'PROJECTS',
        'Smart Tracker | https://github.com/ritu/smart-tracker',
      ].join('\n'),
    );
    expect(mmYyyy.currentDesignation).toBe('SDE II');
    expect(mmYyyy.currentCompany).toBe('Amazon');
    expect(mmYyyy.experienceYears).toBe(5);
    expect(mmYyyy.projects[0].name).toBe('Smart Tracker');
    expect(mmYyyy.projects[0].projectUrl).toBe('https://github.com/ritu/smart-tracker');

    const regionalMgr = await service.parseResumeToProfile(
      ['Neha Kapoor', 'Regional Manager, India', 'neha@example.com'].join('\n'),
    );
    expect(regionalMgr.currentDesignation).toBe('Regional Manager, India');

    const dashedPhone = await service.parseResumeToProfile(
      ['Dev Patel', '987-654-3210', 'dev@example.com'].join('\n'),
    );
    expect(dashedPhone.currentDesignation).toBe('');
  });
});
