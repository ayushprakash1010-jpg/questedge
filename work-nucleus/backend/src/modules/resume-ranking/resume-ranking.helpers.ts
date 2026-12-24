import { ScoringWeightsDto, ShortlistingRulesDto } from './dto/rank-resumes.dto';
import {
  JdCoverageStats,
  KnockoutCheck,
  KnockoutStatus,
  RankingVerdict,
} from './interfaces/ranking-result.interface';

/**
 * Calibrated default scoring dimensions (sum = 100):
 * Prioritizes JD skills evidence (35%), relevant experience (25%), and concrete projects/impact (20%),
 * while setting static-CV-unreliable Cultural Signals and Logistics to 0% by default
 * (handled instead as Verification / Knockout gates or customizable by slider).
 */
export const DEFAULT_DIMENSION_WEIGHTS: Record<string, number> = {
  skillsMatch: 35,
  experienceRelevance: 25,
  projectRelevance: 20,
  roleSeniorityFit: 10,
  domainIndustryFit: 5,
  educationCertifications: 5,
  culturalSoftSignals: 0,
  logisticsAvailability: 0,
};

export const DIMENSION_KEYS = Object.keys(DEFAULT_DIMENSION_WEIGHTS);

export const ZERO_WEIGHT_REASON_LABELS: Record<string, string> = {
  culturalSoftSignals: 'Excluded (0% default weight)',
  logisticsAvailability:
    'Excluded (0% default weight — check notice/location via intake or knockout)',
};

/**
 * Resolves effective scoring weights strictly bounded to [0, 100] and normalized to sum = 100.
 * Preserves explicit 0% allocations (unlike older fallbacks that forced Math.max(1, ...)).
 */
export function resolveAppliedWeights(
  customWeights?: ScoringWeightsDto | Record<string, number> | null,
): Record<string, number> {
  if (!customWeights || typeof customWeights !== 'object') {
    return { ...DEFAULT_DIMENSION_WEIGHTS };
  }

  const raw: Record<string, number> = {};
  let hasAnyCustomValue = false;

  for (const key of DIMENSION_KEYS) {
    const candidateVal = (customWeights as Record<string, unknown>)[key];
    if (
      typeof candidateVal === 'number' &&
      Number.isFinite(candidateVal) &&
      candidateVal >= 0
    ) {
      raw[key] = Math.min(100, Math.round(candidateVal));
      hasAnyCustomValue = true;
    } else {
      raw[key] = DEFAULT_DIMENSION_WEIGHTS[key];
    }
  }

  if (!hasAnyCustomValue) {
    return { ...DEFAULT_DIMENSION_WEIGHTS };
  }

  const sum = Object.values(raw).reduce((s, v) => s + v, 0);
  if (sum <= 0) {
    return { ...DEFAULT_DIMENSION_WEIGHTS };
  }

  if (sum === 100) {
    return raw;
  }

  // Proportionally normalize to exactly 100 while preserving zeroed dimensions
  const normalized: Record<string, number> = {};
  let assigned = 0;
  let largestKey = DIMENSION_KEYS[0];
  let largestVal = -1;

  for (const key of DIMENSION_KEYS) {
    if (raw[key] === 0) {
      normalized[key] = 0;
      continue;
    }
    const scaled = Math.round((raw[key] / sum) * 100);
    normalized[key] = scaled;
    assigned += scaled;
    if (scaled > largestVal) {
      largestVal = scaled;
      largestKey = key;
    }
  }

  const diff = 100 - assigned;
  if (diff !== 0) {
    normalized[largestKey] = Math.max(0, (normalized[largestKey] || 0) + diff);
  }
  return normalized;
}

/**
 * Strips prompt-injection delimiters, forged intake headers, and control chars from untrusted
 * JD/resume text in bounded O(N) time by slicing oversized inputs before sanitization.
 */
export function sanitizeUntrustedPromptText(
  value: unknown,
  maxLen: number,
): string {
  const preCollapsed = String(value ?? '')
    .trim()
    .slice(0, Math.max(maxLen * 12, 250_000))
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{4,}/g, '\n\n');
  let clean = preCollapsed.slice(0, Math.max(maxLen * 3, maxLen + 2000));
  // Bounded quantifiers guarantee linear O(N) runtime even on pathological whitespace/newline inputs
  const delimiterPattern =
    /<\/?(?:job_description|scoring_weights|shortlisting_rules|candidates|candidate_profile|candidate_resume|mandate_requirements)[^>]{0,120}>|---[ \t]{0,4}(?:END[ \t]{1,4})?CANDIDATE(?:[ \t]{1,4}\d{1,4})?[ \t]{0,4}---|(?:(?:VERIFIED|SELF[-_ ]DECLARED)[ \t]{1,4})?CANDIDATE PROFILE (?:INTAKE|DETAILS)[^:\n]{0,80}:/gi;

  // Bounded passes prevent quadratic behavior on pathological repeated-delimiter payloads
  for (let pass = 0; pass < 4; pass++) {
    const next = clean.replace(delimiterPattern, ' ');
    if (next === clean) break;
    clean = next;
  }

  return clean.replace(/[ \t]{2,}/g, ' ').replace(/\n{4,}/g, '\n\n').trim().slice(0, maxLen);
}

/**
 * Normalizes avgMustHaveCoverage to [0, 1] decimal even if an AI response returns 0..100 integer.
 */
export function normalizeCoverageRatio(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const ratio = num > 1 ? num / 100 : num;
  return Math.max(0, Math.min(1, Math.round(ratio * 100) / 100));
}

export function deriveVerdictFromScore(totalScore: number): RankingVerdict {
  if (totalScore >= 85) return 'EXCELLENT_FIT';
  if (totalScore >= 70) return 'STRONG_FIT';
  if (totalScore >= 55) return 'PARTIAL_FIT';
  return 'WEAK_FIT';
}

export function derivePoolStrength(
  strongFitCount: number,
  candidateCount: number,
  avgMustHaveCoverage: number,
): JdCoverageStats['poolStrength'] {
  if (strongFitCount >= Math.max(2, Math.ceil(candidateCount * 0.4))) {
    return 'EXCELLENT';
  }
  if (strongFitCount >= 1) return 'GOOD';
  return avgMustHaveCoverage >= 0.45 ? 'FAIR' : 'WEAK';
}

export function isNeutralUnspecifiedLogistics(
  dimKey: string,
  score: number,
  maxScore: number,
  comment: string,
): boolean {
  if (dimKey !== 'logisticsAvailability' || maxScore <= 0 || score !== 0) {
    return false;
  }
  const c = (comment || '').trim().toLowerCase();
  const hasExplicitConflict =
    c.includes('conflict') ||
    c.includes('mismatch') ||
    c.includes('cannot') ||
    c.includes('unwilling') ||
    c.includes('refused') ||
    c.includes('unavailable') ||
    c.includes('requires relocation') ||
    c.includes('onsite mismatch');
  if (hasExplicitConflict) return false;

  return (
    c === '' ||
    c === 'neutral' ||
    c === 'neutral.' ||
    c.includes('not specified') ||
    c.includes('not mentioned') ||
    c.includes('unspecified') ||
    c.includes('no info') ||
    c.includes('omitted') ||
    c.includes('n/a')
  );
}

/**
 * Normalizes three-outcome knockout state (`PASS` / `FAIL` / `NEEDS_VERIFICATION`)
 * so missing static CV fields (e.g. unlisted visa/work authorization) trigger a screening
 * verification flag rather than silently disqualifying strong candidates.
 */
const OMISSION_ONLY_REASON_RX =
  /(?:not mentioned|not stated|not specified|no mention|not indicated|omitted|not listed|cannot be verified|unable to verify|unverified)/i;
const HARD_FAILURE_REASON_RX =
  /(?:below|under|fewer than|less than|missing (?:mandatory|core|required)|does not have|lacks|no experience|mismatch|outside|refused|cannot relocate|not authorized|requires visa sponsorship)/i;

function isOmissionOnlyText(text: string | null | undefined): boolean {
  const lower = (text || '').toLowerCase();
  return (
    Boolean(lower) &&
    OMISSION_ONLY_REASON_RX.test(lower) &&
    !HARD_FAILURE_REASON_RX.test(lower)
  );
}

const MACHINE_VERIFICATION_FLAG_MAP: Record<string, string> = {
  LOGISTICS_FAIL: 'Confirm location, work model & relocation alignment during screening',
  WORK_AUTH_FAIL: 'Confirm work authorization / visa sponsorship eligibility during screening',
  VISA_REQUIRED: 'Confirm work authorization / visa sponsorship eligibility during screening',
  LOCATION_MISMATCH: 'Confirm location & hybrid/on-site commute feasibility during screening',
  EXPERIENCE_MISMATCH: 'Verify relevant years of experience against JD threshold during screening',
  EDUCATION_UNVERIFIED: 'Confirm degree/qualification alignment during screening',
  SECURITY_ALERT: 'Suspicious prompt-injection text in resume was ignored during evaluation',
  PROMPT_INJECTION: 'Suspicious prompt-injection text in resume was ignored during evaluation',
};

function humanizeVerificationFlag(
  flag: string,
  hasSpecificChecks: boolean,
): string | null {
  const trimmed = flag.trim().slice(0, 300);
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (upper === 'NEEDS_VERIFICATION' || upper === 'UNVERIFIED' || upper === 'VERIFY') {
    return hasSpecificChecks
      ? null
      : 'Confirm unlisted eligibility & logistics details during screening';
  }
  if (MACHINE_VERIFICATION_FLAG_MAP[upper]) {
    return MACHINE_VERIFICATION_FLAG_MAP[upper];
  }
  if (/^[A-Z][A-Z0-9_]{2,}$/.test(trimmed)) {
    const words = trimmed.toLowerCase().replace(/_/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return trimmed;
}

/**
 * Normalizes three-outcome knockout state (`PASS` / `FAIL` / `NEEDS_VERIFICATION`)
 * so missing static CV fields (e.g. unlisted visa/work authorization) trigger a screening
 * verification flag rather than silently disqualifying strong candidates, and blocks
 * hallucinated disqualifications when no REQUIRED shortlisting rules are active.
 */
export function normalizeKnockoutResult(
  raw: any,
  activeRules?: Record<string, string> | null,
): {
  isDisqualified: boolean;
  disqualificationReason: string | null;
  knockoutStatus: KnockoutStatus;
  verificationFlags: string[];
  knockoutChecks: KnockoutCheck[];
} {
  // undefined => legacy caller with unknown rules (keep FAIL check enforcement);
  // null or empty/all-RELAXED object => explicitly no REQUIRED rules active -> block AI disqualifications.
  const hasRequiredRule =
    activeRules === undefined
      ? true
      : Boolean(
          activeRules &&
            Object.values(activeRules).some(
              (v) => String(v || '').toUpperCase() === 'REQUIRED',
            ),
        );

  const checks: KnockoutCheck[] = Array.isArray(raw?.knockoutChecks)
    ? raw.knockoutChecks
        .filter((c: any) => c && typeof c === 'object' && typeof c.rule === 'string')
        .map((c: any) => {
          const stRaw = String(c.status || 'PASS').toUpperCase();
          const reasonStr = String(c.reason || '').trim().slice(0, 300);
          let status: KnockoutStatus =
            stRaw === 'FAIL'
              ? 'FAIL'
              : stRaw === 'NEEDS_VERIFICATION' || stRaw === 'UNVERIFIED'
                ? 'NEEDS_VERIFICATION'
                : 'PASS';

          // Downgrade omission-only FAIL checks (or any FAIL when no REQUIRED rule is active)
          if (status === 'FAIL' && (!hasRequiredRule || isOmissionOnlyText(reasonStr))) {
            status = 'NEEDS_VERIFICATION';
          }
          return {
            rule: String(c.rule).trim().slice(0, 80),
            status,
            reason: reasonStr,
          };
        })
        .slice(0, 10)
    : [];

  const failedChecks = checks.filter((c) => c.status === 'FAIL');
  const unverifiedChecks = checks.filter((c) => c.status === 'NEEDS_VERIFICATION');

  const rawVerificationFlags = Array.isArray(raw?.verificationFlags)
    ? raw.verificationFlags
        .filter((f: any) => typeof f === 'string' && f.trim().length > 0)
        .map((f: string) => humanizeVerificationFlag(f, unverifiedChecks.length > 0))
        .filter((f: string | null): f is string => Boolean(f))
    : [];

  const verificationFlags = Array.from(
    new Set([
      ...rawVerificationFlags,
      ...unverifiedChecks.map((c) =>
        c.reason ? `${c.rule}: ${c.reason}` : `Verify ${c.rule} during screening`,
      ),
    ]),
  ).slice(0, 8);

  const explicitStatus = String(raw?.knockoutStatus || '').toUpperCase();
  const rawDisq = hasRequiredRule ? Boolean(raw?.isDisqualified) : false;
  const rawDisqReason =
    typeof raw?.disqualificationReason === 'string' && raw.disqualificationReason.trim()
      ? raw.disqualificationReason.trim().slice(0, 500)
      : null;

  // Detect false-negative AI disqualifications phrased solely as "not mentioned / unspecified in CV"
  const isOmissionOnlyReason =
    rawDisq &&
    Boolean(rawDisqReason) &&
    failedChecks.length === 0 &&
    isOmissionOnlyText(rawDisqReason);

  if (isOmissionOnlyReason && rawDisqReason) {
    verificationFlags.unshift(rawDisqReason);
    return {
      isDisqualified: false,
      disqualificationReason: null,
      knockoutStatus: 'NEEDS_VERIFICATION',
      verificationFlags: Array.from(new Set(verificationFlags)).slice(0, 8),
      knockoutChecks: checks,
    };
  }

  const allChecksUnverifiedOrPass =
    checks.length > 0 && failedChecks.length === 0;

  const isDisqualified =
    hasRequiredRule &&
    (failedChecks.length > 0 ||
      (rawDisq && explicitStatus !== 'NEEDS_VERIFICATION' && !allChecksUnverifiedOrPass));

  const disqualificationReason = isDisqualified
    ? rawDisqReason ||
      failedChecks
        .map((c) => (c.reason ? `${c.rule}: ${c.reason}` : c.rule))
        .join('; ')
        .slice(0, 500) ||
      'Failed mandatory shortlisting requirement'
    : null;

  const knockoutStatus: KnockoutStatus = isDisqualified
    ? 'FAIL'
    : verificationFlags.length > 0 || explicitStatus === 'NEEDS_VERIFICATION'
      ? 'NEEDS_VERIFICATION'
      : 'PASS';

  return {
    isDisqualified,
    disqualificationReason,
    knockoutStatus,
    verificationFlags,
    knockoutChecks: checks,
  };
}

/**
 * Picks active shortlisting rules in a canonical plain JSON object (or null if all relaxed).
 */
export function pickActiveRules(
  rules?: ShortlistingRulesDto | Record<string, unknown> | null,
): Record<string, string> | null {
  if (!rules || typeof rules !== 'object') return null;
  const active: Record<string, string> = {};
  const keys = [
    'locationCompatibility',
    'mandatorySkills',
    'minimumExperience',
    'seniorityLevel',
    'requiredEducation',
    'requiredCertification',
    'workAuthorization',
  ];
  for (const k of keys) {
    const val = String((rules as any)[k] || '').toUpperCase();
    if (val === 'REQUIRED' || val === 'RELAXED') {
      active[k] = val;
    }
  }
  return Object.keys(active).length > 0 ? active : null;
}

/**
 * Strips internal caching/rules metadata from scoreBreakdown before sending API responses.
 */
export function stripInternalBreakdownMeta(scoreBreakdown: any): any {
  if (!scoreBreakdown || typeof scoreBreakdown !== 'object') {
    return scoreBreakdown;
  }
  const {
    _cachedResumeText: _ct,
    _cachedResumeSource: _cs,
    _shortlistingRules: _sr,
    ...publicBreakdown
  } = scoreBreakdown;
  return publicBreakdown;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSkillToken(skill: string): string {
  return skill.trim().toLowerCase().replace(/\s+/g, ' ');
}

const SKILL_ALIAS_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['node.js', 'nodejs', 'node js'],
  ['next.js', 'nextjs', 'next js'],
  ['react', 'react.js', 'reactjs'],
  ['vue', 'vue.js', 'vuejs', 'vue js'],
  ['angular', 'angularjs', 'angular.js'],
  ['typescript', 'ts'],
  ['javascript', 'js'],
  ['html', 'html5'],
  ['css', 'css3'],
  ['python', 'python3'],
  ['postgresql', 'postgres'],
  ['kubernetes', 'k8s'],
  ['.net', 'asp.net', 'dotnet'],
  ['rest api', 'rest apis', 'restful api', 'restful apis'],
  ['microservices', 'microservice', 'microservice architecture'],
];

const SKILL_ALIAS_LOOKUP = new Map<string, ReadonlyArray<string>>(
  SKILL_ALIAS_GROUPS.flatMap((group) => group.map((term) => [term, group] as const)),
);

function skillAppearsInText(skill: string, lowerText: string): boolean {
  const norm = normalizeSkillToken(skill);
  if (!norm) return false;
  const variants = new Set<string>([norm]);
  if (norm.includes(',') || norm.includes(';')) {
    const depunct = normalizeSkillToken(norm.replace(/[,;]+/g, ' '));
    if (depunct) variants.add(depunct);
  }
  if (norm.endsWith('.js')) {
    const base = norm.slice(0, -3);
    if (base && base !== 'next' && base.length >= 3) {
      variants.add(base);
    }
  }
  const aliasGroup = SKILL_ALIAS_LOOKUP.get(norm);
  if (aliasGroup) {
    for (const alias of aliasGroup) {
      variants.add(alias);
    }
  }

  for (const variant of variants) {
    // Disallow leading '.' so '.js' inside 'Node.js' never matches 'js'/'JavaScript'
    const rx = new RegExp(
      `(?:^|[^a-z0-9+#.])${escapeRegExp(variant)}(?:$|[^a-z0-9+#])`,
      'i',
    );
    if (rx.test(lowerText)) return true;
  }

  // Handle composite parenthesized comma lists like "Drafting (Resolutions, Minutes, Notices)"
  // requiring at least half (min 2) of the distinct inner terms to avoid false positives on generic outer words.
  const parensMatch = norm.match(/^([^(]+)\(([^)]+)\)$/);
  if (parensMatch) {
    const innerTerms = Array.from(
      new Set(
        parensMatch[2]
          .split(/[,;/]+/)
          .map((t) => normalizeSkillToken(t))
          .filter((t) => t.length >= 4),
      ),
    );
    if (innerTerms.length >= 2) {
      const requiredHits = Math.max(2, Math.ceil(innerTerms.length / 2));
      let hits = 0;
      for (const term of innerTerms) {
        const rx = new RegExp(
          `(?:^|[^a-z0-9+#.])${escapeRegExp(term)}(?:$|[^a-z0-9+#])`,
          'i',
        );
        if (rx.test(lowerText)) hits += 1;
        if (hits >= requiredHits) return true;
      }
    }
  }

  return false;
}

function normalizeEducationText(text: string, allowBareBe = false): string {
  let normalized = String(text || '')
    .replace(/\bb\.\s{0,2}e\.?(?=[\s,/();:-]|$)/gi, 'beng_degree')
    .replace(
      /\bbachelor(?:'s)?\s{1,3}(?:of|in)\s{1,3}engineering\b/gi,
      'bachelor of engineering beng_degree',
    );

  if (allowBareBe) {
    normalized = normalized.replace(/\bb\s{0,2}e\b/gi, 'beng_degree');
  } else {
    // Require uppercase BE / B E paired with degree delimiters/branches so ordinary "be" ("to be promoted") never matches
    normalized = normalized.replace(
      /\bB\s{0,2}E\b(?=\s{0,2}(?:\/|\(|in\s{1,3}(?:cs|ce|cse|it|ece|eee|me|mech|civil|comp|computer|info|information|soft|software|elec|eng)|degree|hons))|\bb\s{1,2}e\b(?=\s{0,2}(?:\/|\(|in\s{1,3}(?:cs|cse|it|ece|eee|mech|civil|computer|software)))/g,
      'beng_degree',
    );
  }

  return normalized
    .toLowerCase()
    .replace(/\bb\.?\s{0,2}tech\b/g, 'btech')
    .replace(/\bm\.?\s{0,2}tech\b/g, 'mtech')
    .replace(/\bm\.?\s{0,2}sc\b/g, 'msc')
    .replace(/\bb\.?\s{0,2}sc\b/g, 'bsc');
}

function parseMinExperienceYears(rawExp: unknown): number | null {
  if (typeof rawExp === 'number' && Number.isFinite(rawExp)) return rawExp;
  const match = String(rawExp || '')
    .slice(0, 80)
    .match(/(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractYearsFromCorpus(rawYears: unknown, lowerText: string): number | null {
  if (typeof rawYears === 'number' && Number.isFinite(rawYears)) return rawYears;
  // Bounded digit/space quantifiers prevent quadratic backtracking on 60k+ digit/space runs
  const textMatch = lowerText.match(
    /(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)\s{0,3}\+?\s{0,3}(?:years|yrs)\b/,
  );
  if (!textMatch) return null;
  const parsed = Number(textMatch[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

const DOMAIN_STOPWORDS = new Set([
  'with', 'and', 'for', 'the', 'that', 'this', 'from', 'will', 'have',
  'your', 'work', 'team', 'role', 'years', 'experience', 'using', 'build',
  'building', 'strong', 'skills', 'required', 'preferred', 'senior', 'engineer',
  'developer', 'manager', 'ability', 'good', 'looking', 'candidate', 'must',
]);

/**
 * Deterministic evidence-based fallback scorer used when all external Gemini models
 * are unavailable or rate/quota-exhausted. Preserves custom `appliedWeights`,
 * mandatory vs preferred skill distinction, project depth, and 3-outcome knockouts.
 */
export function scoreCandidatesDeterministically(payload: {
  jobDescription?: Record<string, any>;
  skills?: Array<{ name: string; priority?: string }>;
  candidates?: Array<Record<string, any>>;
  weights?: Record<string, number>;
  shortlistingRules?: ShortlistingRulesDto | Record<string, unknown> | null;
}) {
  const jd = payload.jobDescription || {};
  const weights = resolveAppliedWeights(payload.weights);
  const activeRules = pickActiveRules(payload.shortlistingRules);
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];

  const allSkills = Array.isArray(payload.skills) ? payload.skills : [];
  const isMandatoryPriority = (priority: unknown) => {
    const p = String(priority || '').toUpperCase();
    return p === 'MANDATORY' || p === 'MUST_HAVE' || p === 'REQUIRED';
  };
  const mandatorySkills = allSkills
    .filter((s) => isMandatoryPriority(s?.priority))
    .map((s) => String(s.name || '').trim())
    .filter(Boolean);
  const preferredSkills = allSkills
    .filter((s) => !isMandatoryPriority(s?.priority))
    .map((s) => String(s.name || '').trim())
    .filter(Boolean);

  const jdDomainTokens = Array.from(
    new Set(
      `${jd.title || ''} ${jd.department || ''} ${String(jd.summary || '').slice(0, 1200)}`
        .toLowerCase()
        .split(/[^a-z0-9+.#-]+/)
        .filter((tok) => tok.length >= 4 && !DOMAIN_STOPWORDS.has(tok)),
    ),
  ).slice(0, 16);

  const minReqYears = parseMinExperienceYears(jd.requiredExperience);
  const jdTitleLower = String(jd.title || '').toLowerCase();
  const jdSenior = /\b(senior|sr|lead|principal|staff|architect|head|director)\b/.test(
    jdTitleLower,
  );
  const eduNormalized = normalizeEducationText(jd.educationRequirement || '', true);
  const eduKeywords = eduNormalized
    .split(/[^a-z0-9_]+/)
    .filter(
      (t) =>
        t.length >= 2 &&
        !['in', 'of', 'or', 'and', 'degree', 'with', 'from'].includes(t),
    );

  let totalCoverageSum = 0;

  const scored = candidates.map((c) => {
    const resumeRaw = String(c.resumeText || '')
      .trim()
      .slice(0, 500_000)
      .replace(/[ \t]{3,}/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/\n{4,}/g, '\n\n')
      .slice(0, 100_000);
    const intakeRaw = String(c.structuredIntakeNote || '');
    const profileSkills = Array.isArray(c.skills) ? c.skills.join(' ') : '';
    const corpusRaw = `${resumeRaw}\n${intakeRaw}\n${c.currentRole || ''}\n${c.currentCompany || ''}\n${c.education || ''}\n${profileSkills}`;
    const corpusLower = corpusRaw.toLowerCase();
    const projectChunkLower = resumeRaw
      .split(/\r?\n/)
      .filter((line) =>
        /(project|built|architected|designed|developed|led|scaled|deployed|reduced|improved|(?<!\d)\d{1,4}%)/i.test(
          line,
        ),
      )
      .join(' ')
      .toLowerCase();

    const matchedMandatory = mandatorySkills.filter((sk) => skillAppearsInText(sk, corpusLower));
    const missingMandatory = mandatorySkills.filter((sk) => !matchedMandatory.includes(sk));
    const matchedPreferred = preferredSkills.filter((sk) => skillAppearsInText(sk, corpusLower));

    const mustCoverage =
      mandatorySkills.length > 0 ? matchedMandatory.length / mandatorySkills.length : 0.7;
    const prefCoverage =
      preferredSkills.length > 0 ? matchedPreferred.length / preferredSkills.length : 0.5;
    totalCoverageSum += mustCoverage;

    const candYears = extractYearsFromCorpus(c.experienceYears, corpusLower);

    const scoreDim = (ratio: number, dimKey: string) => {
      const maxScore = Math.max(0, Number(weights[dimKey] ?? 0));
      if (maxScore === 0) return { score: 0, maxScore };
      const bounded = Math.max(0, Math.min(1, ratio));
      return {
        score: Math.min(maxScore, Math.max(0, Math.round(maxScore * bounded))),
        maxScore,
      };
    };

    // 1. Skills Match
    const skillsRatio =
      mandatorySkills.length > 0
        ? mustCoverage * 0.8 + prefCoverage * 0.2
        : jdDomainTokens.length > 0
          ? jdDomainTokens.filter((t) => corpusLower.includes(t)).length /
            Math.min(6, jdDomainTokens.length)
          : 0.55;
    const skillsDim = scoreDim(skillsRatio, 'skillsMatch');

    // 2. Experience Relevance
    let expRatio = 0.55;
    if (minReqYears != null && candYears != null) {
      expRatio = candYears >= minReqYears ? Math.min(1, 0.82 + (candYears - minReqYears) * 0.04) : Math.max(0.15, (candYears / minReqYears) * 0.75);
    } else if (candYears != null) {
      expRatio = Math.min(1, 0.5 + Math.min(candYears, 10) * 0.04);
    }
    if (matchedMandatory.length === 0 && mandatorySkills.length >= 2) {
      expRatio = Math.min(expRatio, 0.45);
    }
    const expDim = scoreDim(expRatio, 'experienceRelevance');

    // 3. Project Relevance (verifies skills appear in concrete implementation/project lines)
    const projectSkillsHit = mandatorySkills.filter((sk) =>
      skillAppearsInText(sk, projectChunkLower),
    );
    const hasImpactLines = projectChunkLower.length > 40;
    const projectRatio =
      mandatorySkills.length > 0 && hasImpactLines
        ? 0.45 + 0.55 * (projectSkillsHit.length / mandatorySkills.length)
        : hasImpactLines
          ? 0.65
          : mustCoverage * 0.4;
    const projectDim = scoreDim(projectRatio, 'projectRelevance');

    // 4. Role & Seniority Fit
    const roleTextLower = `${c.currentRole || ''} ${resumeRaw.slice(0, 600)}`.toLowerCase();
    const candSenior = /\b(senior|sr|lead|principal|staff|architect|head|director)\b/.test(
      roleTextLower,
    );
    const candJunior = /\b(intern|trainee|fresher|junior|jr)\b/.test(roleTextLower);
    let seniorityRatio = 0.65;
    if (jdSenior && candSenior) seniorityRatio = 0.92;
    else if (jdSenior && candJunior && (candYears ?? 0) < 3) seniorityRatio = 0.3;
    else if (minReqYears != null && candYears != null && candYears >= minReqYears) seniorityRatio = 0.8;
    const seniorityDim = scoreDim(seniorityRatio, 'roleSeniorityFit');

    // 5. Domain / Industry Fit
    const domainHits = jdDomainTokens.filter((t) => corpusLower.includes(t));
    const domainRatio =
      jdDomainTokens.length > 0
        ? Math.min(1, domainHits.length / Math.max(3, Math.ceil(jdDomainTokens.length * 0.5)))
        : 0.6;
    const domainDim = scoreDim(domainRatio, 'domainIndustryFit');

    // 6. Education & Certifications
    const normalizedCorpusEdu = normalizeEducationText(corpusRaw, false);
    const hasEduText =
      Boolean(c.education) ||
      /\b(beng_degree|btech|b\.?tech|b\.?e|bachelor|master|mca|mtech|m\.?tech|mba|bsc|b\.?sc|msc|m\.?sc|phd)\b/.test(
        normalizedCorpusEdu,
      );
    const eduHits = eduKeywords.filter((k) =>
      new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(k)}(?:$|[^a-z0-9_])`, 'i').test(
        normalizedCorpusEdu,
      ),
    );
    const eduRatio =
      eduKeywords.length > 0 && eduHits.length > 0
        ? 0.95
        : hasEduText
          ? 0.72
          : 0.4;
    const eduDim = scoreDim(eduRatio, 'educationCertifications');

    // 7. Cultural / Soft Signals
    const hasSoftSignals = /\b(mentor|led|collaborat|stakeholder|cross-functional|ownership|agile)\b/.test(
      corpusLower,
    );
    const softDim = scoreDim(hasSoftSignals ? 0.75 : 0.45, 'culturalSoftSignals');

    // 8. Logistics & Availability (neutral 0 when omitted cleanly)
    const hasLogistics =
      /(?:notice period|work authorization|relocation|location:|work model:)/.test(
        corpusLower,
      );
    let logisticsDim = scoreDim(0, 'logisticsAvailability');
    let logisticsComment =
      weights.logisticsAvailability > 0
        ? 'Logistics not specified in CV — verify in screening'
        : ZERO_WEIGHT_REASON_LABELS.logisticsAvailability;
    if (weights.logisticsAvailability > 0 && hasLogistics) {
      const jdLoc = String(jd.location || '').toLowerCase();
      const locMatch = jdLoc && corpusLower.includes(jdLoc.split(',')[0].trim());
      logisticsDim = scoreDim(locMatch ? 0.9 : 0.7, 'logisticsAvailability');
      logisticsComment = locMatch
        ? 'Location/availability aligns with role requirements'
        : 'Availability/logistics details noted; confirm preferences in screening';
    }

    // Check three-outcome knockout rules if any are REQUIRED
    const knockoutChecks: KnockoutCheck[] = [];
    if (activeRules) {
      if (activeRules.mandatorySkills === 'REQUIRED') {
        const lowMatch = mandatorySkills.length > 0 && mustCoverage < 0.4;
        knockoutChecks.push({
          rule: 'mandatorySkills',
          // Keyword matching on fallback scorer cannot verify missing synonyms or acronyms — flag for review instead of disqualifying
          status: lowMatch ? 'NEEDS_VERIFICATION' : 'PASS',
          reason: lowMatch
            ? `Low keyword match on fallback scorer (${missingMandatory.slice(0, 4).join(', ')}) — verify in screening`
            : 'Meets core mandatory technical skill threshold',
        });
      }
      if (activeRules.minimumExperience === 'REQUIRED') {
        const status: KnockoutStatus =
          minReqYears == null || candYears == null
            ? 'NEEDS_VERIFICATION'
            : candYears + 0.5 < minReqYears
              ? 'FAIL'
              : 'PASS';
        knockoutChecks.push({
          rule: 'minimumExperience',
          status,
          reason:
            status === 'FAIL'
              ? `Has ${candYears} yrs vs required ${minReqYears}+ yrs`
              : status === 'NEEDS_VERIFICATION'
                ? minReqYears == null
                  ? 'Minimum experience target not specified in JD — verify in screening'
                  : 'Total experience years not clearly stated — verify in screening'
                : `Meets ${minReqYears}+ yrs requirement`,
        });
      }
      if (activeRules.workAuthorization === 'REQUIRED') {
        const explicitlyUnauthorized =
          /(?:not authorized|no work authorization|requires visa sponsorship)/i.test(
            corpusLower,
          );
        const explicitlyAuthorized =
          /(?:work authorization:\s*(?:authorized|citizen|permanent|yes)|authorized to work)/i.test(
            corpusLower,
          );
        knockoutChecks.push({
          rule: 'workAuthorization',
          status: explicitlyUnauthorized
            ? 'FAIL'
            : explicitlyAuthorized
              ? 'PASS'
              : 'NEEDS_VERIFICATION',
          reason: explicitlyUnauthorized
            ? 'Candidate profile indicates visa sponsorship/authorization constraint'
            : explicitlyAuthorized
              ? 'Work authorization confirmed in profile'
              : 'Work authorization not stated in CV — verify during screening',
        });
      }
      if (activeRules.locationCompatibility === 'REQUIRED') {
        const remoteRole = String(jd.workModel || '').toLowerCase() === 'remote';
        const jdCity = jd.location
          ? String(jd.location).split(',')[0].trim().toLowerCase()
          : '';
        const hasCity = Boolean(jdCity && corpusLower.includes(jdCity));
        const openRelocate = /relocation:\s*(?:yes|open|willing)/i.test(corpusLower);
        const passed = remoteRole || hasCity || (Boolean(jdCity) && openRelocate);
        knockoutChecks.push({
          rule: 'locationCompatibility',
          status: passed ? 'PASS' : 'NEEDS_VERIFICATION',
          reason: passed
            ? 'Location / relocation aligns with JD requirement'
            : jd.location
              ? `Location compatibility (${jd.location}) unconfirmed — verify during screening`
              : 'Target work location not specified in JD — verify during screening',
        });
      }
      if (activeRules.seniorityLevel === 'REQUIRED') {
        const status: KnockoutStatus =
          jdSenior && candSenior
            ? 'PASS'
            : jdSenior && candJunior && (candYears ?? 0) < 2
              ? 'FAIL'
              : 'NEEDS_VERIFICATION';
        knockoutChecks.push({
          rule: 'seniorityLevel',
          status,
          reason:
            status === 'FAIL'
              ? 'Junior role/title seniority is clearly below required senior level'
              : status === 'PASS'
                ? 'Seniority title matches JD level'
                : 'Verify seniority and scope alignment during screening',
        });
      }
      if (activeRules.requiredEducation === 'REQUIRED') {
        const hasExplicitMatch = eduKeywords.length > 0 && eduHits.length > 0;
        const status: KnockoutStatus = hasExplicitMatch
          ? 'PASS'
          : 'NEEDS_VERIFICATION';
        knockoutChecks.push({
          rule: 'requiredEducation',
          status,
          reason: hasExplicitMatch
            ? 'Education background aligns with JD requirement'
            : 'Required degree/education must be verified in screening',
        });
      }
      if (activeRules.requiredCertification === 'REQUIRED') {
        knockoutChecks.push({
          rule: 'requiredCertification',
          status: 'NEEDS_VERIFICATION',
          reason: 'Required certifications/licenses must be verified during screening',
        });
      }
    }

    const koNormalized = normalizeKnockoutResult({ knockoutChecks }, activeRules);

    const scoreBreakdown = {
      skillsMatch: {
        score: skillsDim.score,
        maxScore: skillsDim.maxScore,
        evidence: matchedMandatory.slice(0, 6),
        comment:
          skillsDim.maxScore === 0
            ? 'Excluded (0% custom weight)'
            : `Matched ${matchedMandatory.length}/${mandatorySkills.length || 1} mandatory skills (${matchedPreferred.length} preferred)`,
      },
      experienceRelevance: {
        score: expDim.score,
        maxScore: expDim.maxScore,
        evidence: candYears != null ? [`${candYears} years relevant experience`] : [],
        comment:
          expDim.maxScore === 0
            ? 'Excluded (0% custom weight)'
            : candYears != null
              ? `Candidate shows ~${candYears} yrs experience${minReqYears != null ? ` vs ${minReqYears}+ yrs target` : ''}`
              : 'Experience duration inferred from resume history',
      },
      projectRelevance: {
        score: projectDim.score,
        maxScore: projectDim.maxScore,
        evidence: projectSkillsHit.slice(0, 5),
        comment:
          projectDim.maxScore === 0
            ? 'Excluded (0% custom weight)'
            : hasImpactLines
              ? `Found project/delivery evidence mentioning ${projectSkillsHit.length} core skills`
              : 'Limited explicit project impact bullets in CV',
      },
      educationCertifications: {
        score: eduDim.score,
        maxScore: eduDim.maxScore,
        evidence: c.education ? [String(c.education).slice(0, 80)] : [],
        comment:
          eduDim.maxScore === 0
            ? 'Excluded (0% custom weight)'
            : hasEduText
              ? 'Academic/credential background aligns with requirement'
              : 'Education credentials not clearly highlighted',
      },
      domainIndustryFit: {
        score: domainDim.score,
        maxScore: domainDim.maxScore,
        evidence: domainHits.slice(0, 5),
        comment:
          domainDim.maxScore === 0
            ? 'Excluded (0% custom weight)'
            : `Matched ${domainHits.length} JD domain/role context signals`,
      },
      roleSeniorityFit: {
        score: seniorityDim.score,
        maxScore: seniorityDim.maxScore,
        evidence: c.currentRole ? [String(c.currentRole)] : [],
        comment:
          seniorityDim.maxScore === 0
            ? 'Excluded (0% custom weight)'
            : c.currentRole
              ? `Current/recent role (${c.currentRole}) compared against JD seniority`
              : 'Seniority evaluated from overall trajectory',
      },
      culturalSoftSignals: {
        score: softDim.score,
        maxScore: softDim.maxScore,
        evidence: [],
        comment:
          softDim.maxScore === 0
            ? ZERO_WEIGHT_REASON_LABELS.culturalSoftSignals
            : 'Collaboration/leadership signals assessed from resume text',
      },
      logisticsAvailability: {
        score: logisticsDim.score,
        maxScore: logisticsDim.maxScore,
        evidence: [],
        comment: logisticsComment,
      },
    };

    const rawTotal =
      skillsDim.score +
      expDim.score +
      projectDim.score +
      eduDim.score +
      domainDim.score +
      seniorityDim.score +
      softDim.score +
      logisticsDim.score;

    const totalScore = Math.max(0, Math.min(100, Math.round(rawTotal)));
    const verdict = koNormalized.isDisqualified
      ? ('DISQUALIFIED' as RankingVerdict)
      : deriveVerdictFromScore(totalScore);

    return {
      rank: 0,
      candidateId: String(c.candidateId || ''),
      candidateName: String(c.candidateName || 'Candidate'),
      totalScore,
      verdict,
      isDisqualified: koNormalized.isDisqualified,
      disqualificationReason: koNormalized.disqualificationReason,
      knockoutStatus: koNormalized.knockoutStatus,
      verificationFlags: koNormalized.verificationFlags,
      knockoutChecks: koNormalized.knockoutChecks,
      scoreBreakdown,
      strengths: [
        matchedMandatory.length > 0
          ? `Matched mandatory skills: ${matchedMandatory.slice(0, 5).join(', ')}`
          : null,
        projectSkillsHit.length > 0
          ? `Applied ${projectSkillsHit.slice(0, 3).join(', ')} in hands-on project work`
          : null,
        candYears != null ? `${candYears} years total experience` : null,
      ].filter((x): x is string => Boolean(x)),
      gaps:
        missingMandatory.length > 0
          ? missingMandatory.slice(0, 5).map((m) => `Missing mandatory skill evidence: ${m}`)
          : ['Confirm architectural depth and role nuances during live interview'],
      standoutFactors:
        matchedPreferred.length > 0
          ? [`Bonus preferred skills matched: ${matchedPreferred.slice(0, 4).join(', ')}`]
          : [],
      comparisonNote:
        matchedMandatory.length === mandatorySkills.length && mandatorySkills.length > 0
          ? 'Covers all mandatory skills on deterministic JD-evidence check.'
          : `Covers ${matchedMandatory.length}/${mandatorySkills.length || 1} mandatory JD skills (fallback rubric).`,
      recommendation: koNormalized.isDisqualified
        ? 'HOLD — failed required shortlisting rule'
        : totalScore >= 75
          ? 'Advance to technical screening'
          : totalScore >= 55
            ? 'Review manually or probe missing skills in screening'
            : 'Hold unless pool is constrained',
    };
  });

  scored.sort((a, b) => {
    if (Boolean(a.isDisqualified) !== Boolean(b.isDisqualified)) {
      return a.isDisqualified ? 1 : -1;
    }
    return b.totalScore - a.totalScore;
  });

  scored.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  const avgMustHaveCoverage =
    candidates.length > 0
      ? Math.round((totalCoverageSum / candidates.length) * 100) / 100
      : 0;
  const strongFitCount = scored.filter(
    (r) => !r.isDisqualified && r.totalScore >= 70,
  ).length;

  return {
    rankings: scored,
    summary: `Evaluated ${scored.length} candidates using the deterministic JD-evidence rubric (AI fallback active due to temporary Gemini quota/availability limits).`,
    jdCoverage: {
      totalMustHaveSkills: mandatorySkills.length,
      avgMustHaveCoverage,
      strongFitCount,
      poolStrength: derivePoolStrength(
        strongFitCount,
        scored.length,
        avgMustHaveCoverage,
      ),
    },
  };
}

/**
 * Filters out AI-hallucinated or duplicate candidate rows and recovers any submitted
 * candidates omitted by the LLM using the deterministic JD-evidence scorer.
 */
export function reconcileAiRankings<T extends { rankings?: any[] }>(params: {
  aiResult: T;
  candidates: Array<{
    id?: string;
    candidateId?: string;
    name?: string;
    candidateName?: string;
    resumeText?: string | null;
    structuredIntakeNote?: string | null;
    currentCompany?: string | null;
    currentRole?: string | null;
    experienceYears?: number | null;
    education?: string | null;
    skills?: string[] | null;
  }>;
  jobDescription?: Record<string, any>;
  skills?: Array<{ name: string; priority?: string }>;
  appliedWeights?: Record<string, number>;
  shortlistingRules?: ShortlistingRulesDto | Record<string, unknown> | null;
}): T {
  const {
    aiResult,
    candidates,
    jobDescription,
    skills,
    appliedWeights,
    shortlistingRules,
  } = params;

  const normalizedCandidates = candidates
    .map((c) => ({
      candidateId: String(c.candidateId || c.id || '').trim(),
      candidateName: String(c.candidateName || c.name || 'Candidate'),
      resumeText: String(c.resumeText || ''),
      structuredIntakeNote: c.structuredIntakeNote || null,
      currentCompany: c.currentCompany || null,
      currentRole: c.currentRole || null,
      experienceYears: c.experienceYears ?? null,
      education: c.education || null,
      skills: Array.isArray(c.skills) ? c.skills : undefined,
    }))
    .filter((c) => Boolean(c.candidateId));

  const expectedIds = new Set(normalizedCandidates.map((c) => c.candidateId));
  const seenReturnedIds = new Set<string>();
  const filteredRankings: any[] = [];

  for (const r of aiResult.rankings || []) {
    if (!r || typeof r !== 'object') continue;
    const cid = typeof r.candidateId === 'string' ? r.candidateId.trim() : '';
    if (!cid || !expectedIds.has(cid) || seenReturnedIds.has(cid)) continue;
    seenReturnedIds.add(cid);
    filteredRankings.push(r.candidateId === cid ? r : { ...r, candidateId: cid });
  }

  const omittedCandidates = normalizedCandidates.filter(
    (c) => !seenReturnedIds.has(c.candidateId),
  );
  if (omittedCandidates.length > 0) {
    const recovered = scoreCandidatesDeterministically({
      jobDescription,
      skills,
      weights: appliedWeights,
      shortlistingRules,
      candidates: omittedCandidates,
    });
    filteredRankings.push(...recovered.rankings);
  }

  return {
    ...aiResult,
    rankings: filteredRankings,
  };
}
