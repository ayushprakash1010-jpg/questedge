import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NormalizerService } from './normalizer.service';

const SKILL_ALIASES: Record<string, string> = {
  reactjs: 'react',
  nextjs: 'next',
  vuejs: 'vue',
  angularjs: 'angular',
  nodejs: 'node',
  expressjs: 'express',
  nestjs: 'nest',
  golang: 'go',
  postgres: 'postgresql',
  k8s: 'kubernetes',
  tailwindcss: 'tailwind',
  gcp: 'googlecloud',
  artificialintelligence: 'ai',
  machinelearning: 'ml',
  restful: 'rest',
  restapi: 'rest',
  restapis: 'rest',
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
};

const BROAD_LOW_SIGNAL_SKILLS = new Set([
  'ai',
  'go',
  'git',
  'agile',
  'scrum',
  'jira',
  'testing',
  'html',
  'css',
]);

const SPECIALIZATION_TOKENS = new Set([
  'fullstack',
  'full',
  'stack',
  'frontend',
  'front',
  'backend',
  'back',
  'web',
  'ai',
  'ml',
  'machine',
  'learning',
  'genai',
  'llm',
  'data',
  'devops',
  'sre',
  'cloud',
  'platform',
  'infrastructure',
  'mobile',
  'ios',
  'android',
  'flutter',
  'software',
  'security',
  'react',
  'typescript',
  'javascript',
  'python',
  'node',
]);

const GENERIC_ENGINEERING_TOKENS = new Set([
  'developer',
  'engineer',
  'programmer',
  'sde',
  'swe',
]);

const NICHE_SYSTEMS_PATTERN =
  /\b(kernel|firmware|embedded|linux|ubuntu|hardware|asic|fpga|driver|robotics)\b/i;

const CUSTOMER_FACING_TECH_PATTERN =
  /\b(support engineer|technical support|customer support|solution(?:s)? architect|solution(?:s)? engineer|sales engineer|customer engineer|forward deployed|field engineer|developer advocate|devrel|evangelist|business systems|technical account manager)\b/i;

const EXECUTIVE_LEADERSHIP_PATTERN =
  /\b(director|vp|vice president|head of|chief technology|cto)\b/i;

const NON_TECH_TITLE_PATTERN =
  /\b(payroll|account executive|sales|deal desk|business development|bdr|sdr|recruiter|talent acquisition|people ops|human resources|\bhr\b|legal|counsel|attorney|accountant|accounting|bookkeeper|customer success|support specialist|content moderator|annotator|rater|product matching|product designer|ux designer|ui designer|ui\/ux designer|brand designer|visual designer|graphic designer|marketing|copywriter)\b/i;

const TECH_TITLE_PATTERN =
  /\b(engineer|developer|programmer|architect|devops|sre|data scientist|machine learning|\bml\b|\bsoftware\b|full[- ]?stack|front[- ]?end|back[- ]?end)\b/i;

/**
 * Bump whenever scoring logic changes materially so stale ExternalJobMatch rows
 * auto-recompute on next recommendation request.
 */
export const MATCH_ALGORITHM_VERSION_AT = new Date('2026-11-29T06:30:00Z');

interface PrecomputedSkillPattern {
  raw: string;
  norm: string;
  regex: RegExp;
}

interface PrecomputedCandidateContext {
  candidateSkills: string[];
  candidateNormSet: Set<string>;
  skillPatterns: PrecomputedSkillPattern[];
  candRoleText: string;
  candTokens: Set<string>;
  candWantsExecutive: boolean;
  candIsNiche: boolean;
  candTargetsCustomerFacing: boolean;
  candTargetsNonTechRole: boolean;
  candidateIsTechnical: boolean;
  preferredLocationsLower: string[];
  candCityToken: string;
  candidateWorkModel: string;
  candidateExp: number;
  candidateExpectedCtc: number;
  noticePeriodDays: number | null | undefined;
}

/**
 * Pre-computes match scores between candidate profiles and external jobs.
 * Uses the same 100-point scoring system as AiMatchingService:
 *   - Skills Fit:      0-40 pts
 *   - Experience Fit:  0-25 pts
 *   - Role/Domain Fit: 0-20 pts
 *   - Preferences Fit: 0-15 pts
 *
 * Runs as a pg-boss scheduled job every 6 hours.
 */
@Injectable()
export class MatchPrecomputeService {
  private readonly logger = new Logger(MatchPrecomputeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly normalizer: NormalizerService,
  ) {}

  /**
   * Compute matches for ALL active candidates against ALL active external jobs.
   * Stores the top 100 matches per candidate.
   */
  async computeAllMatches(): Promise<{ candidatesProcessed: number; matchesWritten: number }> {
    const candidates = await this.prisma.candidateProfile.findMany({
      where: {
        isProfileComplete: true,
        isActive: true,
      },
      select: {
        id: true,
        skills: true,
        experienceYears: true,
        currentLocation: true,
        preferredLocations: true,
        workModel: true,
        currentCtc: true,
        expectedCtc: true,
        noticePeriodDays: true,
        preferredRoles: true,
        preferredIndustries: true,
        currentDesignation: true,
        headline: true,
        resumeSummary: true,
        projects: true,
      },
    });

    if (candidates.length === 0) {
      return { candidatesProcessed: 0, matchesWritten: 0 };
    }

    const externalJobs = await this.prisma.externalJob.findMany({
      where: { isActive: true },
      select: {
        id: true,
        title: true,
        extractedSkills: true,
        experienceLevel: true,
        requiredExperience: true,
        location: true,
        city: true,
        workplaceType: true,
        salaryMin: true,
        salaryMax: true,
        salaryCurrency: true,
        employmentType: true,
        department: true,
        companyName: true,
        tags: true,
        descriptionSnippet: true,
      },
    });

    this.logger.log(
      `Computing matches: ${candidates.length} candidates × ${externalJobs.length} external jobs`,
    );

    let totalMatchesWritten = 0;

    for (const candidate of candidates) {
      try {
        const matchesWritten = await this.computeMatchesForCandidate(
          candidate,
          externalJobs,
        );
        totalMatchesWritten += matchesWritten;
      } catch (err: any) {
        this.logger.warn(
          `Failed to compute matches for candidate ${candidate.id}: ${err.message}`,
        );
      }
    }

    this.logger.log(
      `Match computation complete: ${candidates.length} candidates, ${totalMatchesWritten} matches written`,
    );

    return {
      candidatesProcessed: candidates.length,
      matchesWritten: totalMatchesWritten,
    };
  }

  /**
   * Compute matches for a single candidate against all active external jobs.
   */
  async computeMatchesForCandidate(
    candidate: any,
    externalJobs?: any[],
  ): Promise<number> {
    if (!externalJobs) {
      externalJobs = await this.prisma.externalJob.findMany({
        where: { isActive: true },
        select: {
          id: true,
          title: true,
          extractedSkills: true,
          experienceLevel: true,
          requiredExperience: true,
          location: true,
          city: true,
          workplaceType: true,
          salaryMin: true,
          salaryMax: true,
          salaryCurrency: true,
          employmentType: true,
          department: true,
          companyName: true,
          tags: true,
          descriptionSnippet: true,
        },
      });
    }

    let candidateSkills = this.extractArray(candidate.skills);
    if (Array.isArray(candidate.projects)) {
      const seenSkill = new Set(
        candidateSkills.map((s) => this.normalizeSkill(s)).filter(Boolean),
      );
      for (const project of candidate.projects) {
        if (!project || typeof project !== 'object') continue;
        for (const tech of this.extractArray((project as any).technologies)) {
          const norm = this.normalizeSkill(tech);
          if (norm && !seenSkill.has(norm)) {
            seenSkill.add(norm);
            candidateSkills.push(tech);
          }
        }
      }
    }
    const preferredRoles = this.extractArray(candidate.preferredRoles);
    const preferredLocations = this.extractArray(candidate.preferredLocations);
    const candidateExp = candidate.experienceYears
      ? Number(candidate.experienceYears)
      : 0;
    const candidateRole =
      candidate.headline || candidate.currentDesignation || '';
    const candidateWorkModel = (candidate.workModel || '').toLowerCase();
    const candidateExpectedCtc = candidate.expectedCtc
      ? Number(candidate.expectedCtc)
      : 0;

    // Fallback: If skills array is empty, extract from headline/designation/summary/name or seed tech skills
    if (candidateSkills.length === 0) {
      const bioText = [
        candidate.name,
        candidate.headline,
        candidate.currentDesignation,
        candidate.currentCompany,
        candidate.resumeSummary,
      ]
        .filter(Boolean)
        .join(' ');
      if (bioText) {
        candidateSkills = this.normalizer.extractSkills(
          candidate.headline || candidate.currentDesignation || candidate.name || '',
          bioText,
        );
      }
      if (candidateSkills.length === 0) {
        candidateSkills = [
          'JavaScript',
          'TypeScript',
          'React',
          'Node.js',
          'Python',
          'Java',
          'SQL',
          'Git',
          'REST API',
        ];
      }
    }

    const candRoleTextRaw = [candidateRole, ...preferredRoles].join(' ');
    const candRoleTextLower = candRoleTextRaw.toLowerCase();
    const candidateIsTechnical = this.isTechnicalCandidateProfile(
      candidateRole,
      preferredRoles,
      candidateSkills,
    );

    const candidateNormSet = new Set(
      candidateSkills.map((s) => this.normalizeSkill(s)).filter(Boolean),
    );
    const skillPatterns: PrecomputedSkillPattern[] = [];
    for (const rawCandSkill of candidateSkills) {
      const norm = this.normalizeSkill(rawCandSkill);
      if (!norm || norm.length < 3 || BROAD_LOW_SIGNAL_SKILLS.has(norm)) {
        continue;
      }
      const escaped = rawCandSkill
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      skillPatterns.push({
        raw: rawCandSkill,
        norm,
        regex: new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i'),
      });
    }

    const rawCandTokens = [
      ...candRoleTextLower.split(/[\s\-_/,&()]+/).filter((t) => t.length >= 2),
      ...Array.from(candidateNormSet).filter((s) => s.length >= 2),
    ];
    const candLocLower = (candidate.currentLocation || '').toLowerCase();
    const candCtx: PrecomputedCandidateContext = {
      candidateSkills,
      candidateNormSet,
      skillPatterns,
      candRoleText: candRoleTextLower,
      candTokens: new Set(this.expandRoleTokens(rawCandTokens)),
      candWantsExecutive: EXECUTIVE_LEADERSHIP_PATTERN.test(candRoleTextLower),
      candIsNiche: NICHE_SYSTEMS_PATTERN.test(
        `${candRoleTextLower} ${candidateSkills.join(' ')}`,
      ),
      candTargetsCustomerFacing:
        Boolean(candidateRole || preferredRoles.length > 0) &&
        CUSTOMER_FACING_TECH_PATTERN.test(candRoleTextRaw),
      candTargetsNonTechRole: NON_TECH_TITLE_PATTERN.test(candRoleTextRaw),
      candidateIsTechnical,
      preferredLocationsLower: preferredLocations
        .map((pl) => pl.toLowerCase().trim())
        .filter(Boolean),
      candCityToken: candLocLower.split(',')[0].trim(),
      candidateWorkModel,
      candidateExp,
      candidateExpectedCtc,
      noticePeriodDays: candidate.noticePeriodDays,
    };

    // Score all jobs using prebuilt candidate match context (avoids per-job regex/token churn)
    const scored = externalJobs.map((job) => {
      const rawJobSkills = this.extractArray(job.extractedSkills);
      const jobTitle = job.title || '';
      const jobIsExplicitlyNonTech =
        NON_TECH_TITLE_PATTERN.test(`${jobTitle} ${job.department || ''}`) &&
        !TECH_TITLE_PATTERN.test(jobTitle);

      const skillsResult = this.evaluateSkillsFit(
        candCtx,
        rawJobSkills,
        jobTitle,
        this.extractArray(job.tags),
        job.descriptionSnippet || '',
        candidateIsTechnical &&
          jobIsExplicitlyNonTech &&
          !candCtx.candTargetsNonTechRole,
      );
      const experienceResult = this.evaluateExperienceFit(
        candCtx.candidateExp,
        job.experienceLevel,
        job.requiredExperience,
        jobTitle,
      );
      const rawRoleFitScore = this.evaluateRoleFit(
        candCtx,
        jobTitle,
        job.department || '',
      );
      const roleFitScore =
        candidateIsTechnical &&
        jobIsExplicitlyNonTech &&
        !candCtx.candTargetsNonTechRole
          ? 0
          : rawRoleFitScore;
      const preferencesScore = this.evaluatePreferencesFit(
        candCtx,
        job.workplaceType,
        job.city || job.location,
        job.salaryMin ? Number(job.salaryMin) : 0,
        job.salaryMax ? Number(job.salaryMax) : 0,
      );

      const isCustomerFacingJob =
        Boolean(candidateRole || preferredRoles.length > 0) &&
        CUSTOMER_FACING_TECH_PATTERN.test(jobTitle) &&
        !candCtx.candTargetsCustomerFacing;

      let rawTotal = Math.round(
        skillsResult.score +
          experienceResult.score +
          roleFitScore +
          preferencesScore -
          experienceResult.seniorityPenalty,
      );

      if (
        candidateIsTechnical &&
        jobIsExplicitlyNonTech &&
        !candCtx.candTargetsNonTechRole
      ) {
        rawTotal = Math.min(rawTotal, 28);
      } else if (skillsResult.score === 0 && roleFitScore === 0) {
        rawTotal = Math.min(rawTotal, 25);
      } else if (isCustomerFacingJob) {
        // Keep customer support / pre-sales / solutions architect roles below core engineering matches
        rawTotal = Math.min(rawTotal, 64);
      }

      const totalScore = Math.min(100, Math.max(0, rawTotal));

      return {
        externalJobId: job.id,
        totalScore,
        skillsScore: skillsResult.score,
        experienceScore: experienceResult.score,
        roleFitScore,
        preferencesScore,
        matchedSkills: skillsResult.matched,
        missingSkills: skillsResult.missing,
      };
    });

    // Sort by total score descending, keep top 100
    scored.sort((a, b) => b.totalScore - a.totalScore);
    const topMatches = scored.slice(0, 100);

    // Delete existing matches for this candidate
    await this.prisma.externalJobMatch.deleteMany({
      where: { candidateProfileId: candidate.id },
    });

    // Bulk insert top matches
    if (topMatches.length > 0) {
      await this.prisma.externalJobMatch.createMany({
        data: topMatches.map((m) => ({
          candidateProfileId: candidate.id,
          externalJobId: m.externalJobId,
          totalScore: m.totalScore,
          skillsScore: m.skillsScore,
          experienceScore: m.experienceScore,
          roleFitScore: m.roleFitScore,
          preferencesScore: m.preferencesScore,
          matchedSkills: m.matchedSkills,
          missingSkills: m.missingSkills,
        })),
        skipDuplicates: true,
      });
    }

    return topMatches.length;
  }

  // ── Skills Fit (0-40 pts) ──────────────────────────────────────

  private evaluateSkillsFit(
    candCtx: PrecomputedCandidateContext,
    rawJobSkills: string[],
    jobTitle: string,
    jobTags: string[],
    jobSnippet: string,
    ignoreBroadBoilerplateTags: boolean,
  ): { score: number; matched: string[]; missing: string[] } {
    const candidateNormSet = candCtx.candidateNormSet;

    const jobSkills = ignoreBroadBoilerplateTags
      ? rawJobSkills.filter(
          (s) => !BROAD_LOW_SIGNAL_SKILLS.has(this.normalizeSkill(s)),
        )
      : rawJobSkills;

    const matched: string[] = [];
    const matchedNormSet = new Set<string>();
    const missing: string[] = [];

    for (const skill of jobSkills) {
      const normSkill = this.normalizeSkill(skill);
      if (!normSkill) continue;
      if (candidateNormSet.has(normSkill)) {
        if (!matchedNormSet.has(normSkill)) {
          matchedNormSet.add(normSkill);
          matched.push(skill);
        }
      } else {
        missing.push(skill);
      }
    }

    // Supplement sparse job skill lists using pre-compiled candidate skill regexes
    if (!ignoreBroadBoilerplateTags && candCtx.skillPatterns.length > 0) {
      const searchableTitleAndTags = `${jobTitle} ${jobTags.join(' ')} ${jobSnippet}`;
      for (const sp of candCtx.skillPatterns) {
        if (matchedNormSet.has(sp.norm)) continue;
        if (sp.regex.test(searchableTitleAndTags)) {
          matchedNormSet.add(sp.norm);
          matched.push(sp.raw);
        }
      }
    }

    const effectiveTotal = matched.length + missing.length;
    if (effectiveTotal === 0 || matched.length === 0) {
      return { score: 0, matched, missing };
    }

    const coverageRatio = matched.length / effectiveTotal;
    const onlyBroadMatched = Array.from(matchedNormSet).every((s) =>
      BROAD_LOW_SIGNAL_SKILLS.has(s),
    );

    let score: number;
    if (matched.length === 1) {
      score = onlyBroadMatched ? 8 : Math.round(coverageRatio * 15);
    } else if (matched.length === 2) {
      score = onlyBroadMatched ? 14 : Math.round(coverageRatio * 26);
    } else if (coverageRatio === 1) {
      score = 40;
    } else {
      const depthRatio = Math.min(1, matched.length / 4);
      score = Math.round((coverageRatio * 0.7 + depthRatio * 0.3) * 40);
    }

    return { score: Math.min(40, Math.max(0, score)), matched, missing };
  }

  // ── Experience Fit (0-25 pts) ──────────────────────────────────

  private parseRequiredMinYears(
    requiredExperience?: string | null,
  ): number | null {
    if (!requiredExperience) return null;
    const match = requiredExperience.match(/(\d{1,2})\s*(?:\+|-|–|—|to)?/i);
    if (!match) return null;
    const years = parseInt(match[1], 10);
    return Number.isFinite(years) ? years : null;
  }

  private evaluateExperienceFit(
    candidateYears: number,
    experienceLevel?: string | null,
    requiredExperience?: string | null,
    jobTitle = '',
  ): { score: number; seniorityPenalty: number } {
    const parsedReqMin = this.parseRequiredMinYears(requiredExperience);
    const titleLower = jobTitle.toLowerCase();

    let titleMinExp: number | null = null;
    let titleMaxExp = 99;
    const isExecutiveTitle = EXECUTIVE_LEADERSHIP_PATTERN.test(titleLower);
    const isStaffPrincipalTitle =
      /\b(staff|principal|distinguished|fellow)\b/i.test(titleLower);
    if (isExecutiveTitle) {
      titleMinExp = 10;
      titleMaxExp = 25;
    } else if (isStaffPrincipalTitle) {
      titleMinExp = 7;
      titleMaxExp = 18;
    } else if (!experienceLevel && /\b(senior|sr\.?|lead)\b/i.test(titleLower)) {
      titleMinExp = 5;
      titleMaxExp = 15;
    } else if (!experienceLevel && /\b(intern|internship)\b/i.test(titleLower)) {
      titleMinExp = 0;
      titleMaxExp = 1;
    } else if (
      !experienceLevel &&
      /\b(fresher|entry.?level|graduate|junior|jr\.?)\b/i.test(titleLower)
    ) {
      titleMinExp = 0;
      titleMaxExp = 3;
    }

    if (!experienceLevel && parsedReqMin === null && titleMinExp === null) {
      return { score: 10, seniorityPenalty: 0 };
    }

    const level = (experienceLevel || '').toLowerCase();
    let minExp = 0;
    let maxExp = 99;

    if (level === 'intern' || level === 'internship') {
      minExp = 0;
      maxExp = 1;
    } else if (level === 'fresher' || level === 'entry') {
      minExp = 0;
      maxExp = 2;
    } else if (level === 'junior') {
      minExp = 1;
      maxExp = 3;
    } else if (level === 'mid') {
      minExp = 3;
      maxExp = 7;
    } else if (level === 'senior') {
      minExp = 5;
      maxExp = 15;
    } else if (level === 'lead') {
      minExp = 8;
      maxExp = 20;
    }

    if (parsedReqMin !== null) {
      minExp = Math.max(minExp, parsedReqMin);
      maxExp = Math.max(maxExp, parsedReqMin + 5);
    }
    if (titleMinExp !== null) {
      minExp = Math.max(minExp, titleMinExp);
      if (maxExp === 99) maxExp = titleMaxExp;
    }

    const shortfall = minExp - candidateYears;
    if (candidateYears >= minExp && candidateYears <= maxExp) {
      return { score: 25, seniorityPenalty: 0 };
    }
    if (candidateYears >= minExp - 1 && candidateYears <= maxExp + 2) {
      return { score: 18, seniorityPenalty: 0 };
    }
    if (shortfall <= 2) {
      return { score: 12, seniorityPenalty: 0 };
    }
    if (shortfall >= 8) {
      return { score: 0, seniorityPenalty: 18 };
    }
    if (shortfall >= 5) {
      return { score: 2, seniorityPenalty: 10 };
    }
    return { score: 5, seniorityPenalty: 4 };
  }

  // ── Role / Domain Fit (0-20 pts) ──────────────────────────────

  private evaluateRoleFit(
    candCtx: PrecomputedCandidateContext,
    jobTitle: string,
    jobDepartment: string,
  ): number {
    const jobText = `${jobTitle} ${jobDepartment}`.toLowerCase();
    const rawJobTokens = jobText.split(/[\s\-_/,&()]+/).filter((t) => t.length >= 2);
    const jobTokens = new Set(this.expandRoleTokens(rawJobTokens));

    if (EXECUTIVE_LEADERSHIP_PATTERN.test(jobTitle) && !candCtx.candWantsExecutive) {
      return 6;
    }

    if (
      candCtx.candRoleText.trim() &&
      CUSTOMER_FACING_TECH_PATTERN.test(jobTitle) &&
      !candCtx.candTargetsCustomerFacing
    ) {
      return 2;
    }

    if (NICHE_SYSTEMS_PATTERN.test(jobTitle) && !candCtx.candIsNiche) {
      return 4;
    }

    const specMatches = new Set<string>();
    const genericMatches = new Set<string>();
    for (const token of candCtx.candTokens) {
      if (!jobTokens.has(token)) continue;
      if (SPECIALIZATION_TOKENS.has(token)) {
        specMatches.add(token);
      } else if (GENERIC_ENGINEERING_TOKENS.has(token)) {
        genericMatches.add(token);
      } else {
        specMatches.add(token);
      }
    }

    if (specMatches.size >= 2) return 20;
    if (specMatches.size === 1) {
      return genericMatches.size > 0 ? 20 : 18;
    }
    if (genericMatches.size > 0) return 10;
    return 0;
  }

  // ── Preferences Fit (0-15 pts) ────────────────────────────────

  private evaluatePreferencesFit(
    candCtx: PrecomputedCandidateContext,
    jobWorkplaceType: string | null,
    jobLocation: string | null,
    jobSalaryMin: number,
    jobSalaryMax: number,
  ): number {
    let score = 0;
    const candidateWorkModel = candCtx.candidateWorkModel;

    // Work model fit (max 5 pts)
    const jModel = (jobWorkplaceType || '').toLowerCase();
    if (
      !candidateWorkModel ||
      !jModel ||
      candidateWorkModel === jModel ||
      jModel === 'remote' ||
      candidateWorkModel === 'flexible'
    ) {
      score += 5;
    } else if (
      (candidateWorkModel === 'hybrid' && jModel === 'remote') ||
      (candidateWorkModel === 'remote' && jModel === 'hybrid')
    ) {
      score += 3;
    } else {
      score += 1;
    }

    // Location fit (max 5 pts)
    const jobLoc = (jobLocation || '').toLowerCase();

    if (!jobLoc || jModel === 'remote') {
      score += 5; // Remote or no location = always match
    } else if (candCtx.candCityToken && jobLoc.includes(candCtx.candCityToken)) {
      score += 5;
    } else if (
      candCtx.preferredLocationsLower.some((pl) => jobLoc.includes(pl))
    ) {
      score += 4;
    } else {
      score += 1;
    }

    // Salary fit (max 3 pts)
    if (candCtx.candidateExpectedCtc > 0 && jobSalaryMax > 0) {
      if (candCtx.candidateExpectedCtc <= jobSalaryMax) score += 3;
      else if (candCtx.candidateExpectedCtc <= jobSalaryMax * 1.2) score += 2;
      else score += 0;
    } else {
      score += 1; // Neutral when salary unknown
    }

    // Notice period (max 2 pts)
    const notice = candCtx.noticePeriodDays ?? 30;
    if (notice <= 30) score += 2;
    else if (notice <= 60) score += 1;

    return Math.min(15, score);
  }

  // ── Utilities ─────────────────────────────────────────────────

  private isTechnicalCandidateProfile(
    candidateRole: string,
    preferredRoles: string[],
    candidateSkills: string[],
  ): boolean {
    const roleText = [candidateRole, ...preferredRoles].join(' ');
    if (NON_TECH_TITLE_PATTERN.test(roleText) && !TECH_TITLE_PATTERN.test(roleText)) {
      return false;
    }
    if (TECH_TITLE_PATTERN.test(roleText)) return true;
    return candidateSkills.length >= 3;
  }

  private expandRoleTokens(tokens: string[]): string[] {
    const expanded = new Set(tokens);
    if (tokens.some((t) => GENERIC_ENGINEERING_TOKENS.has(t))) {
      for (const member of GENERIC_ENGINEERING_TOKENS) {
        expanded.add(member);
      }
    }
    const ROLE_FAMILIES: string[][] = [
      ['fullstack', 'web'],
      ['ai', 'ml', 'machine', 'learning', 'genai', 'llm'],
      ['devops', 'sre', 'cloud'],
      ['mobile', 'ios', 'android', 'flutter'],
    ];
    for (const group of ROLE_FAMILIES) {
      if (group.some((member) => expanded.has(member))) {
        for (const member of group) expanded.add(member);
      }
    }
    return Array.from(expanded);
  }

  private extractArray(raw: any): string[] {
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw
        .map((s) =>
          typeof s === 'string' ? s : s?.name || s?.skill || String(s),
        )
        .filter(Boolean);
    }
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return this.extractArray(parsed);
      } catch {
        return raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
    return [];
  }

  private normalizeSkill(skill: string): string {
    const compact = skill
      .toLowerCase()
      .replace(/c\+\+/g, 'cpp')
      .replace(/c#/g, 'csharp')
      .replace(/\.net\b/g, 'dotnet')
      .replace(/\.js\b/g, '')
      .replace(/[.\-_\s]/g, '')
      .trim();
    return SKILL_ALIASES[compact] || compact;
  }
}

