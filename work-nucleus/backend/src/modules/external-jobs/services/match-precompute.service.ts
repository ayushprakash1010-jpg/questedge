import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NormalizerService } from './normalizer.service';
import { jobsWithinReach } from './job-location.util';
import {
  CUSTOMER_FACING_TECH_PATTERN,
  ENTRY_TITLE_PATTERN,
  EXECUTIVE_LEADERSHIP_PATTERN,
  GENERIC_ENGINEERING_TOKENS,
  NICHE_SYSTEMS_PATTERN,
  NON_TECH_TITLE_PATTERN,
  SENIOR_TITLE_PATTERN,
  SPECIALIZATION_TOKENS,
  TECH_TITLE_PATTERN,
  expandRoleFamilyTokens,
  tokenizeRoleText,
} from '../../../common/matching/role-matching.util';
import {
  areCitiesCompatible,
  canonicalizeWorkModel,
  expandNormalizedSkillKeys,
  extractCertificationTechSkills,
  normalizeExpectedCtcForBudget,
  normalizeSkillToken,
  parseExperienceRange,
} from '../../../common/matching/matching-primitives.util';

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

/**
 * Bump whenever scoring logic changes materially so stale ExternalJobMatch rows
 * auto-recompute on next recommendation request. Never set it in the future: every
 * match would count as stale and be recomputed on each request.
 */
export const MATCH_ALGORITHM_VERSION_AT = new Date('2026-12-24T17:19:00Z');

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
  prefRoleTokens: Set<string>;
  candWantsExecutive: boolean;
  candIsNiche: boolean;
  candTargetsCustomerFacing: boolean;
  candTargetsNonTechRole: boolean;
  candTargetsTechRole: boolean;
  candTargetsEntryRole: boolean;
  candIsSenior: boolean;
  candidateIsTechnical: boolean;
  candidateLocation: string;
  preferredLocations: string[];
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
 * Runs purely deterministically (zero LLM/Gemini cost) via pg-boss every 12 hours
 * or lazily per candidate when MATCH_ALGORITHM_VERSION_AT is bumped.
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
        certifications: true,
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
        country: true,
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
   * Compute matches for a single candidate against all active external jobs they can take.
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
          country: true,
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
    const seenSkill = new Set(
      candidateSkills.flatMap((s) => expandNormalizedSkillKeys(s)),
    );

    if (Array.isArray(candidate.projects)) {
      for (const project of candidate.projects) {
        if (!project || typeof project !== 'object') continue;
        for (const tech of this.extractArray((project as any).technologies)) {
          const keys = expandNormalizedSkillKeys(tech);
          if (keys.length > 0 && keys.some((k) => !seenSkill.has(k))) {
            keys.forEach((k) => seenSkill.add(k));
            candidateSkills.push(tech);
          }
        }
      }
    }

    for (const tech of extractCertificationTechSkills(candidate.certifications)) {
      const keys = expandNormalizedSkillKeys(tech);
      if (keys.length > 0 && keys.some((k) => !seenSkill.has(k))) {
        keys.forEach((k) => seenSkill.add(k));
        candidateSkills.push(tech);
      }
    }

    const preferredRoles = this.extractArray(candidate.preferredRoles);
    const preferredLocations = this.extractArray(candidate.preferredLocations);
    const candidateExp = candidate.experienceYears
      ? Number(candidate.experienceYears)
      : 0;
    const primaryRoleContext = [
      candidate.headline,
      candidate.currentDesignation,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    const candidateWorkModel = canonicalizeWorkModel(candidate.workModel);
    const candidateExpectedCtc = candidate.expectedCtc
      ? Number(candidate.expectedCtc)
      : 0;

    const candRoleTextRaw = [primaryRoleContext, ...preferredRoles]
      .filter(Boolean)
      .join(' ')
      .trim();

    // Fallback: extract skills from bio when structured skills are missing,
    // without inventing engineering skills for explicitly non-tech profiles.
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
          primaryRoleContext || candidate.name || '',
          bioText,
        );
      }
      const roleLooksNonTech =
        NON_TECH_TITLE_PATTERN.test(candRoleTextRaw) &&
        !TECH_TITLE_PATTERN.test(candRoleTextRaw);
      const roleLooksTechOrBlank =
        candRoleTextRaw.length === 0 ||
        TECH_TITLE_PATTERN.test(candRoleTextRaw);
      if (
        candidateSkills.length === 0 &&
        !roleLooksNonTech &&
        roleLooksTechOrBlank
      ) {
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

    const candRoleTextLower = candRoleTextRaw.toLowerCase();
    const candidateIsTechnical = this.isTechnicalCandidateProfile(
      primaryRoleContext,
      preferredRoles,
      candidateSkills,
    );

    const candidateNormSet = new Set(
      candidateSkills.flatMap((s) => expandNormalizedSkillKeys(s)),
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

    const roleTokenInputs = tokenizeRoleText(candRoleTextRaw);
    const prefRoleTokenInputs = tokenizeRoleText(preferredRoles.join(' '));
    const rawCandTokens = [
      ...roleTokenInputs,
      ...Array.from(candidateNormSet).filter((s) => s.length >= 2),
    ];
    const candCtx: PrecomputedCandidateContext = {
      candidateSkills,
      candidateNormSet,
      skillPatterns,
      candRoleText: candRoleTextLower,
      candTokens: new Set(this.expandRoleTokens(rawCandTokens)),
      prefRoleTokens: new Set(this.expandRoleTokens(prefRoleTokenInputs)),
      candWantsExecutive: EXECUTIVE_LEADERSHIP_PATTERN.test(candRoleTextLower),
      candIsNiche: NICHE_SYSTEMS_PATTERN.test(
        `${candRoleTextLower} ${candidateSkills.join(' ')}`,
      ),
      candTargetsCustomerFacing:
        Boolean(candRoleTextRaw) &&
        CUSTOMER_FACING_TECH_PATTERN.test(candRoleTextRaw),
      candTargetsNonTechRole: NON_TECH_TITLE_PATTERN.test(candRoleTextRaw),
      candTargetsTechRole: TECH_TITLE_PATTERN.test(candRoleTextRaw),
      candTargetsEntryRole: ENTRY_TITLE_PATTERN.test(candRoleTextRaw),
      candIsSenior:
        SENIOR_TITLE_PATTERN.test(primaryRoleContext) || candidateExp >= 4,
      candidateIsTechnical,
      candidateLocation: String(candidate.currentLocation || '').trim(),
      preferredLocations,
      candidateWorkModel,
      candidateExp,
      candidateExpectedCtc,
      noticePeriodDays: candidate.noticePeriodDays,
    };

    const candIsExplicitlyNonTech =
      !candidateIsTechnical && Boolean(candRoleTextRaw);

    const reachableJobs = jobsWithinReach(externalJobs, [
      candCtx.candidateLocation,
      ...preferredLocations,
    ]);

    // Score jobs using prebuilt candidate match context (avoids per-job regex/token churn)
    const scored = reachableJobs.map((job) => {
      const rawJobSkills = this.extractArray(job.extractedSkills);
      const jobTitle = job.title || '';
      const jobDept = job.department || '';

      const jobIsExplicitlyNonTech =
        NON_TECH_TITLE_PATTERN.test(`${jobTitle} ${jobDept}`) &&
        !TECH_TITLE_PATTERN.test(jobTitle);
      const jobIsExplicitlyTech =
        TECH_TITLE_PATTERN.test(jobTitle) &&
        !NON_TECH_TITLE_PATTERN.test(jobTitle);

      const jobTitleTokens = new Set(
        this.expandRoleTokens(tokenizeRoleText(jobTitle)),
      );
      const preferredRoleMatches =
        candCtx.prefRoleTokens.size > 0 &&
        Array.from(candCtx.prefRoleTokens).some((t) => jobTitleTokens.has(t));

      const isCrossDomainMismatch =
        (candidateIsTechnical &&
          jobIsExplicitlyNonTech &&
          !candCtx.candTargetsNonTechRole) ||
        (candIsExplicitlyNonTech &&
          jobIsExplicitlyTech &&
          !candCtx.candTargetsTechRole);
      const effectivePreferredRoleMatches =
        preferredRoleMatches && !isCrossDomainMismatch;

      const skillsResult = this.evaluateSkillsFit(
        candCtx,
        rawJobSkills,
        jobTitle,
        this.extractArray(job.tags),
        job.descriptionSnippet || '',
        isCrossDomainMismatch,
      );
      const experienceResult = this.evaluateExperienceFit(
        candCtx.candidateExp,
        job.experienceLevel,
        job.requiredExperience,
        jobTitle,
        job.employmentType,
      );
      const rawRoleFitScore = this.evaluateRoleFit(
        candCtx,
        jobTitle,
        jobDept,
        job.employmentType,
        effectivePreferredRoleMatches,
      );
      const roleFitScore = isCrossDomainMismatch ? 0 : rawRoleFitScore;
      let preferencesScore = this.evaluatePreferencesFit(
        candCtx,
        job.workplaceType,
        // A job can list several cities, and `city` only holds the first one.
        [job.city, job.location].filter(Boolean).join(' / '),
        job.salaryMax ? Number(job.salaryMax) : 0,
        job.salaryCurrency,
      );

      let experienceScore = experienceResult.score;
      const isCustomerFacingJob =
        Boolean(candRoleTextRaw) &&
        CUSTOMER_FACING_TECH_PATTERN.test(jobTitle) &&
        !candCtx.candTargetsCustomerFacing;

      // Apply field-relevance gate so unrelated 0-skill mismatches drop to <= 3%
      const hasCandidateSignal =
        Boolean(candCtx.candRoleText.trim()) ||
        candCtx.candidateSkills.length > 0;
      const isUnrelatedField =
        skillsResult.score === 0 &&
        roleFitScore === 0 &&
        (rawJobSkills.length > 0 || isCrossDomainMismatch) &&
        hasCandidateSignal &&
        !effectivePreferredRoleMatches;

      let totalScore: number;
      if (isUnrelatedField) {
        experienceScore = Math.min(experienceScore, 3);
        preferencesScore = 0;
        totalScore = Math.min(
          100,
          Math.max(
            0,
            skillsResult.score +
              experienceScore +
              roleFitScore +
              preferencesScore,
          ),
        );
      } else {
        let rawTotal = Math.round(
          skillsResult.score +
            experienceScore +
            roleFitScore +
            preferencesScore -
            experienceResult.seniorityPenalty,
        );

        if (isCrossDomainMismatch) {
          rawTotal = Math.min(rawTotal, 28);
        } else if (skillsResult.score === 0 && roleFitScore === 0) {
          rawTotal = Math.min(rawTotal, 25);
        } else if (isCustomerFacingJob) {
          // Keep customer support / pre-sales / solutions architect roles below core engineering matches
          rawTotal = Math.min(rawTotal, 64);
        }

        totalScore = Math.min(100, Math.max(0, rawTotal));
      }

      return {
        externalJobId: job.id,
        totalScore,
        skillsScore: skillsResult.score,
        experienceScore,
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
      const targetKeys = expandNormalizedSkillKeys(skill);
      if (targetKeys.length === 0) continue;
      if (targetKeys.some((k) => candidateNormSet.has(k))) {
        if (targetKeys.some((k) => !matchedNormSet.has(k))) {
          targetKeys.forEach((k) => matchedNormSet.add(k));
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

  private evaluateExperienceFit(
    candidateYears: number,
    experienceLevel?: string | null,
    requiredExperience?: string | null,
    jobTitle = '',
    employmentType?: string | null,
  ): { score: number; seniorityPenalty: number } {
    const parsedRange = parseExperienceRange(requiredExperience);
    const hasExplicitRange = Boolean(
      requiredExperience &&
        (parsedRange.minExp > 0 || parsedRange.maxExp !== null),
    );
    const titleLower = jobTitle.toLowerCase();

    let titleMinExp: number | null = null;
    let titleMaxExp = 99;
    const isExecutiveTitle = EXECUTIVE_LEADERSHIP_PATTERN.test(titleLower);
    const isStaffPrincipalTitle =
      /\b(staff|principal|distinguished|fellow)\b/i.test(titleLower);
    const isInternRole =
      /\b(intern|internship)\b/i.test(titleLower) ||
      /\bintern(?:ship)?\b/i.test(employmentType || '');

    if (isExecutiveTitle) {
      titleMinExp = 10;
      titleMaxExp = 25;
    } else if (isStaffPrincipalTitle) {
      titleMinExp = 7;
      titleMaxExp = 18;
    } else if (!experienceLevel && /\b(senior|sr\.?|lead)\b/i.test(titleLower)) {
      titleMinExp = 5;
      titleMaxExp = 15;
    } else if (!experienceLevel && isInternRole) {
      titleMinExp = 0;
      titleMaxExp = 1;
    } else if (
      !experienceLevel &&
      /\b(fresher|entry.?level|graduate|junior|jr\.?)\b/i.test(titleLower)
    ) {
      titleMinExp = 0;
      titleMaxExp = 3;
    }

    if (!experienceLevel && !hasExplicitRange && titleMinExp === null) {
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

    if (hasExplicitRange) {
      minExp = Math.max(minExp, parsedRange.minExp);
      if (parsedRange.maxExp !== null) {
        maxExp =
          maxExp === 99
            ? parsedRange.maxExp
            : Math.min(maxExp, parsedRange.maxExp);
      } else {
        maxExp = Math.max(maxExp, parsedRange.minExp + 5);
      }
    }
    if (titleMinExp !== null) {
      minExp = Math.max(minExp, titleMinExp);
      if (maxExp === 99) maxExp = titleMaxExp;
    }

    // Overqualification curve on bounded entry/intern roles
    if (maxExp <= 2 && candidateYears > maxExp + 0.5) {
      if (candidateYears > maxExp + 2.5) {
        return { score: 10, seniorityPenalty: 0 };
      }
      if (candidateYears > maxExp + 1.5) {
        return { score: 14, seniorityPenalty: 0 };
      }
      return { score: 18, seniorityPenalty: 0 };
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
    employmentType?: string | null,
    preferredRoleMatches = false,
  ): number {
    const jobText = `${jobTitle} ${jobDepartment}`;
    const rawJobTokens = tokenizeRoleText(jobText);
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

    let roleScore = 0;
    if (specMatches.size >= 2) roleScore = 20;
    else if (specMatches.size === 1) {
      roleScore = genericMatches.size > 0 ? 20 : 18;
    } else if (genericMatches.size > 0) {
      roleScore = 10;
    } else if (preferredRoleMatches) {
      roleScore = 14;
    }

    const isJobEntry =
      ENTRY_TITLE_PATTERN.test(jobTitle) ||
      /\bintern(?:ship)?\b/i.test(employmentType || '');
    if (
      isJobEntry &&
      candCtx.candIsSenior &&
      !candCtx.candTargetsEntryRole &&
      roleScore > 12
    ) {
      roleScore = 12;
    }

    return roleScore;
  }

  // ── Preferences Fit (0-15 pts) ────────────────────────────────

  private evaluatePreferencesFit(
    candCtx: PrecomputedCandidateContext,
    jobWorkplaceType: string | null,
    jobLocation: string | null,
    jobSalaryMax: number,
    jobSalaryCurrency?: string | null,
  ): number {
    let score = 0;
    const candidateWorkModel = candCtx.candidateWorkModel;

    // Work model fit (max 5 pts)
    const jModel = canonicalizeWorkModel(jobWorkplaceType);
    if (
      !candidateWorkModel ||
      !jModel ||
      candidateWorkModel === jModel ||
      candidateWorkModel === 'flexible' ||
      jModel === 'flexible'
    ) {
      score += 5;
    } else if (jModel === 'remote') {
      score += 4;
    } else if (
      (candidateWorkModel === 'hybrid' && jModel === 'on-site') ||
      (candidateWorkModel === 'remote' && jModel === 'hybrid')
    ) {
      score += 3;
    } else {
      score += 1;
    }

    // Location fit (max 5 pts)
    const cleanJobLoc = String(jobLocation || '').trim();
    if (!cleanJobLoc || jModel === 'remote') {
      score += 5;
    } else if (
      candCtx.candidateLocation &&
      areCitiesCompatible(candCtx.candidateLocation, cleanJobLoc)
    ) {
      score += 5;
    } else if (
      candCtx.preferredLocations.some((pl) =>
        areCitiesCompatible(pl, cleanJobLoc),
      )
    ) {
      score += 4;
    } else if (
      !candCtx.candidateLocation &&
      candCtx.preferredLocations.length === 0
    ) {
      score += 3;
    } else {
      score += 1;
    }

    // Salary fit (max 3 pts)
    const normalizedExpected = normalizeExpectedCtcForBudget(
      candCtx.candidateExpectedCtc,
      jobSalaryMax,
      jobSalaryCurrency,
    );
    if (normalizedExpected !== null && jobSalaryMax > 0) {
      if (normalizedExpected <= jobSalaryMax) score += 3;
      else if (normalizedExpected <= jobSalaryMax * 1.2) score += 2;
      else score += 0;
    } else {
      score += 1; // Neutral when salary unknown or currencies differ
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
    return expandRoleFamilyTokens(tokens);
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
    return normalizeSkillToken(skill);
  }
}
