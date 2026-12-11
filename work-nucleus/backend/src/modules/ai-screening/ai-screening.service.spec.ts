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
});
