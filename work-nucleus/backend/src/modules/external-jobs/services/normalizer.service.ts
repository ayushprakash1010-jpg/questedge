import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { normalizeSkillToken } from '../../../common/matching/matching-primitives.util';
import { RawExternalJob } from '../connectors/connector.interface';
import { OPEN_REMOTE, findStatedLimit, resolveJobPlace } from './job-location.util';
import { findRepeatedBlocks, splitIntoBlocks } from './job-text.util';

export interface NormalizedJob {
  sourceName: string;
  sourceId: string;
  sourceCompanySlug?: string;
  title: string;
  companyName: string;
  companyLogoUrl?: string;
  location?: string;
  city?: string;
  state?: string;
  country: string;
  isRemote: boolean;
  workplaceType?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string;
  salaryRaw?: string;
  descriptionHtml?: string;
  descriptionPlain?: string;
  descriptionSnippet?: string;
  employmentType?: string;
  department?: string;
  team?: string;
  extractedSkills: string[];
  tags: string[];
  experienceLevel?: string;
  requiredExperience?: string;
  applyUrl: string;
  applyType: string;
  contentHash: string;
  urlHash: string;
  isActive: boolean;
  postedAt?: Date;
  expiresAt?: Date;
}

/** Raise this when the rules in this file change, so stored jobs are rewritten by the next sync. */
const NORMALIZER_VERSION = 2;

const SKILL_DICTIONARY = new Set([
  'javascript', 'typescript', 'python', 'java', 'go', 'golang', 'rust',
  'c++', 'c#', 'ruby', 'php', 'swift', 'kotlin', 'scala', 'elixir',
  'react', 'angular', 'vue', 'next.js', 'nextjs', 'nuxt', 'svelte',
  'node.js', 'nodejs', 'express', 'nestjs', 'django', 'flask', 'fastapi',
  'spring', 'spring boot', 'rails', 'laravel', '.net',
  'aws', 'azure', 'gcp', 'google cloud', 'docker', 'kubernetes', 'k8s',
  'terraform', 'ansible', 'jenkins', 'ci/cd', 'github actions',
  'postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'elasticsearch',
  'dynamodb', 'cassandra', 'sql server',
  'graphql', 'rest', 'grpc', 'websocket', 'kafka', 'rabbitmq',
  'html', 'css', 'sass', 'tailwind', 'tailwindcss', 'bootstrap',
  'git', 'linux', 'bash', 'devops', 'sre',
  'machine learning', 'ml', 'deep learning', 'ai',
  'nlp', 'computer vision', 'tensorflow', 'pytorch', 'pandas', 'numpy',
  'data science', 'data engineering', 'spark', 'hadoop',
  'figma', 'sketch', 'ui/ux',
  'product management', 'agile', 'scrum', 'jira',
  'solidity', 'blockchain', 'web3',
  'ios', 'android', 'react native', 'flutter', 'mobile',
  'cypress', 'jest', 'selenium', 'testing',
  'microservices', 'serverless', 'lambda',
  'nginx', 'prometheus', 'grafana', 'datadog',
  'prisma', 'typeorm', 'sequelize', 'mongoose',
]);

/** Turns a dictionary entry into the name that is stored: "machine learning" -> "Machine Learning". */
const skillLabel = (skill: string) =>
  skill
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/**
 * Every name under which a typed skill can be stored: "golang" -> "Go" and "Golang", "aws" -> "Aws"
 * and "AWS" (job boards write their tags in capitals). Empty for anything that is not in the list.
 */
export function storedSkillNames(typed: string): string[] {
  const key = normalizeSkillToken(typed);
  const skills =
    key === 'sql'
      ? ['postgresql', 'postgres', 'mysql', 'sql server']
      : [...SKILL_DICTIONARY].filter((skill) => normalizeSkillToken(skill) === key);
  return [
    ...new Set(
      skills.flatMap((s) => [skillLabel(s), s.charAt(0).toUpperCase() + s.slice(1), s.toUpperCase()]),
    ),
  ];
}

/** Matches the skill as a whole word, in any letter case. */
const SKILL_PATTERNS = new Map(
  [...SKILL_DICTIONARY].map((skill): [string, RegExp] => {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return [skill, new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i')];
  }),
);

/** Names that can only mean a technology. A risky word listed next to one of them counts. */
const CLEAR_TECH =
  'javascript|typescript|python|java|golang|rust|c\\+\\+|c#|ruby|php|kotlin|scala|perl|bash|sql|' +
  'angular|next\\.?js|svelte|node(?:\\.?js)?|nest\\.?js|django|flask|fastapi|laravel|hibernate|' +
  'aws|azure|gcp|docker|kubernetes|terraform|postgres(?:ql)?|mysql|mongodb|redis|graphql|grpc|' +
  'soap|kafka|hadoop|flink|airflow|html5?|css3?|sass|tailwind|jquery|objective-c|figma';
const LIST_JOIN = '[\\s,/&|;+()]+(?:(?:and|or)\\s+)?';
const besideTech = (word: string, wordEnd = '(?![\\w-])') =>
  new RegExp(
    `(?<![\\w.-])(?:${CLEAR_TECH})${LIST_JOIN}${word}${wordEnd}|` +
      `(?<![\\w-])${word}${LIST_JOIN}(?:${CLEAR_TECH})(?![\\w-])`,
    'i',
  );

/** What follows "Go" in a list of languages, unlike "go to market" or "go deep". */
const LIST_END = '(?=\\s*(?:[,;/)|&+.\\n]|$)|\\s+(?:and|or|[-–])\\s)';
const EXPERIENCE_IN =
  '\\b(?:(?:experience|background|expertise|degree|career|skills) (?:in|with|of)|work(?:ed|ing) in) [\\w ,/&-]{0,60}';

/**
 * Skills that are also everyday words: "go-to-market", "the rest of the team", "express interest",
 * "global leader in AI". They only count in the forms below.
 */
const RISKY_SKILLS: Record<string, { title?: RegExp; text: RegExp[] }> = {
  go: {
    text: [
      /\bgolang\b/i,
      new RegExp(
        `(?:[,;:/(|]|\\s[-–]|\\b(?:in|with|using|as|like|of|or|and|languages?))\\s*Go${LIST_END}|` +
          '\\b(?:in|using) Go (?!to\\b)|' +
          '\\bGo (?:developers?|engineers?|experience|programming|language|services?|backend)\\b',
      ),
      besideTech('go', LIST_END),
    ],
  },
  rest: {
    text: [/(?<![\w-])REST(?!\w)/, /\brestful\b/i, /\brest[\s-]?(?:apis?|endpoints?)\b/i],
  },
  express: { text: [/\bexpress\.?js\b/i, besideTech('express')] },
  spring: {
    text: [/\bspring[\s-]?\(?(?:boot|framework|mvc|cloud|webflux)\b/i, besideTech('spring')],
  },
  swift: {
    title: /\bswift\b/i,
    text: [/\bSwift\b(?! (?:response|resolution|action)s?\b)/, besideTech('swift')],
  },
  sketch: { text: [besideTech('sketch')] },
  bootstrap: { text: [besideTech('bootstrap')] },
  spark: {
    title: /\bspark\b/i,
    text: [
      /\b(?:apache |py)spark\b/i,
      /\bSpark\b(?! (?:joy|interest|curiosity|conversations?|change|innovation|an?|the|new)\b)/,
      besideTech('spark'),
    ],
  },
  rails: {
    title: /\brails\b/i,
    text: [
      /\bruby[\s/]+(?:on[\s-]+)?rails\b/i,
      /\bRails (?:apps?|applications?|monolith|codebase|developers?|engineers?)\b/,
      besideTech('rails'),
    ],
  },
  react: {
    title: /\breact\b/i,
    text: [
      /\breact[\s.-]?(?:js|native|developers?|engineers?|hooks)\b/i,
      /\bReact\b(?! (?:to|quickly|promptly|appropriately)\b)/,
      besideTech('react'),
    ],
  },
  vue: { title: /\bvue\b/i, text: [/\bvue\.?js\b/i, /\bVue\b/, besideTech('vue')] },
  ai: {
    title: /\bai\b/i,
    text: [/\bai\s*(?:[/&+]|and)\s*ml\b|\bml\s*(?:[/&+]|and)\s*ai\b/i],
  },
  agile: {
    title: /\bagile\b/i,
    text: [
      /\bagile[\s/&-]+(?:and )?(?:scrum|kanban|waterfall|method|(?:software )?develop|process|project|practice|framework|deliver|sprint|ceremon|principle|planning|environment|teams\b|tools|coach)/i,
      /\b(?:scrum|kanban|sdlc|waterfall|pmp)[\s,/&()]+(?:(?:and|or)\s+)?agile\b/i,
    ],
  },
  devops: {
    title: /\bdevops\b/i,
    text: [
      /\bazure devops\b/i,
      /\bdevops (?:practices?|tool|pipelines?|experience|principles|method|workflows?|process|automation|skills|best practices|background|culture)/i,
      // "3 years in SRE or DevOps", but not "in the DevOps industry" or "selling to DevOps teams".
      /\b(?:experience|background|years|expertise)\b(?![^.\n]*\bsell)[^.\n]{0,60}\bdevops\b(?![^.\n]{0,40}\b(?:industry|market|space|sector|teams|products|groups)\b)/i,
      besideTech('devops'),
    ],
  },
  testing: {
    title: /\b(?:test(?:er|ing)?|qa|sdet)\b/i,
    text: [
      /\b(?:unit|integration|regression|automated|software|functional|manual|end[- ]to[- ]end|e2e) testing\b/i,
      /\btesting (?:automation|frameworks?)\b/i,
    ],
  },
  mobile: {
    title: /\bmobile\b/i,
    text: [/\bmobile (?:app(?:lication)?s? )?(?:develop|engineer)/i],
  },
  'product management': {
    title: /\bproduct manage(?:r|ment)\b/i,
    text: [/\bproduct management experience\b/i, new RegExp(`${EXPERIENCE_IN}product management\\b`, 'i')],
  },
  'data science': {
    title: /\bdata scien(?:ce|tist)\b/i,
    text: [new RegExp(`${EXPERIENCE_IN}data science\\b`, 'i')],
  },
};

const SENIOR_TITLE = /\b(?:senior|sr\.?|lead|principal|staff)\b/i;
const MANAGER_TITLE = /\b(?:manager|director|head of|vp|vice president)\b/i;

@Injectable()
export class NormalizerService {
  private readonly logger = new Logger(NormalizerService.name);

  /**
   * `repeatedBlocks` holds the paragraphs this company puts in most of its postings. They stay in
   * the stored description, but the card text, tags and level are taken from the rest.
   */
  normalize(
    raw: RawExternalJob,
    sourceName: string,
    repeatedBlocks?: Set<string>,
  ): NormalizedJob {
    const title = this.cleanText(raw.title);
    const companyName = this.normalizeCompanyName(raw.companyName);
    const blocks = this.splitDescription(raw);
    const descriptionPlain = raw.descriptionPlain || blocks.join(' ');
    const roleText = this.pickRoleText(blocks, repeatedBlocks);
    const descriptionSnippet = roleText.replace(/\n/g, ' ').substring(0, 200).trim();
    const extractedSkills = this.extractSkills(roleText, title, raw.tags, companyName);
    const experienceLevel = this.inferExperienceLevel(title, roleText);
    const requiredExperience = this.extractRequiredExperience(descriptionPlain);
    const workplaceType = this.normalizeWorkplaceType(
      raw.workplaceType,
      raw.isRemote,
      roleText,
    );
    const isRemote = workplaceType === 'Remote';
    const { location, city, state, country } = resolveJobPlace(raw, isRemote);
    const statedLimit = country === OPEN_REMOTE ? findStatedLimit(descriptionPlain) : undefined;
    const employmentType = this.normalizeEmploymentType(raw.employmentType, title);
    const salaryPeriod = this.normalizeSalaryPeriod(raw.salaryPeriod);
    const safeApplyUrl = this.sanitizeHttpUrl(raw.applyUrl);
    const safeLogoUrl = this.sanitizeHttpUrl(raw.companyLogoUrl);

    return {
      sourceName,
      sourceId: raw.sourceId,
      sourceCompanySlug: raw.companySlug,
      title,
      companyName,
      companyLogoUrl: safeLogoUrl,
      location,
      city,
      state,
      country: statedLimit ?? country,
      isRemote,
      workplaceType,
      salaryMin: raw.salaryMin,
      salaryMax: raw.salaryMax,
      salaryCurrency: raw.salaryCurrency,
      salaryPeriod,
      salaryRaw: raw.salaryRaw,
      descriptionHtml: raw.descriptionHtml,
      descriptionPlain,
      descriptionSnippet,
      employmentType,
      department: raw.department,
      team: raw.team,
      extractedSkills,
      tags: raw.tags || [],
      experienceLevel,
      requiredExperience,
      applyUrl: safeApplyUrl || '',
      applyType: 'redirect',
      contentHash: this.computeContentHash(
        title,
        companyName,
        location || '',
        JSON.stringify([
          descriptionPlain,
          raw.salaryMin,
          raw.salaryMax,
          raw.salaryCurrency,
          salaryPeriod,
          raw.salaryRaw,
          employmentType,
          workplaceType,
          // Some feeds add a new tracking code to the link on every fetch.
          safeApplyUrl?.split('?')[0],
          // Only added when set, so the sync rewrites just the jobs that this rule moves.
          ...(statedLimit ? [statedLimit] : []),
        ]),
      ),
      urlHash: this.computeUrlHash(safeApplyUrl || raw.applyUrl),
      isActive: Boolean(safeApplyUrl),
      postedAt: this.parsePostedAt(raw.postedAt),
      expiresAt: raw.expiresAt ? new Date(raw.expiresAt) : undefined,
    };
  }

  /** Text that one company puts in most of its postings, to pass to `normalize`. */
  findRepeatedText(jobs: RawExternalJob[], companyName: string): Set<string> {
    return findRepeatedBlocks(
      jobs.map((job) => ({ title: job.title, blocks: this.splitDescription(job) })),
      companyName,
    );
  }

  private sanitizeHttpUrl(url?: string): string | undefined {
    if (!url || typeof url !== 'string') return undefined;
    const trimmed = url.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return undefined;
      }
      return parsed.toString();
    } catch {
      return undefined;
    }
  }

  private parsePostedAt(value?: string): Date | undefined {
    if (!value?.trim()) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  private cleanText(text: string): string {
    return (text || '').trim().replace(/\s+/g, ' ');
  }

  private normalizeCompanyName(name: string): string {
    if (name && !name.includes(' ') && name === name.toLowerCase()) {
      return name.charAt(0).toUpperCase() + name.slice(1);
    }
    return name || 'Unknown';
  }

  private splitDescription(raw: RawExternalJob): string[] {
    if (raw.descriptionHtml) return splitIntoBlocks(this.repairMojibake(raw.descriptionHtml));
    return (raw.descriptionPlain || '')
      .split(/\n+/)
      .map((line) => this.cleanText(line))
      .filter(Boolean);
  }

  /** The description without the company's repeated text, unless almost nothing would be left. */
  private pickRoleText(blocks: string[], repeatedBlocks?: Set<string>): string {
    const roleText = blocks
      .filter((block) => !repeatedBlocks?.has(block.toLowerCase()))
      .join('\n');
    return roleText.length >= 200 ? roleText : blocks.join('\n');
  }

  private normalizeEmploymentType(type: string | undefined, title: string): string | undefined {
    if (/\bintern(?:ship)?\b/i.test(title) || /^intern/i.test(type || '')) return 'Internship';
    return /^temp/i.test(type || '') ? 'Contract' : type;
  }

  /** Feeds write the pay period in many ways: "yearly", "1 YEAR", "per-month-salary". */
  private normalizeSalaryPeriod(period?: string): string | undefined {
    const text = (period || '').toLowerCase();
    if (/year|annual/.test(text)) return 'YEAR';
    if (text.includes('month')) return 'MONTH';
    if (text.includes('week')) return 'WEEK';
    if (/day|dai/.test(text)) return 'DAY';
    if (text.includes('hour')) return 'HOUR';
    return undefined;
  }

  /** `ownCompany` is skipped as a skill: "Datadog" says nothing about a job at Datadog. */
  extractSkills(
    descriptionPlain: string,
    title: string,
    tags?: string[],
    ownCompany = '',
  ): string[] {
    const text = `${title} ${descriptionPlain}`;
    const lowerText = text.toLowerCase();
    const company = ownCompany.toLowerCase();
    const found = new Set<string>();

    for (const [skill, pattern] of SKILL_PATTERNS) {
      if (company === skill || company.startsWith(`${skill} `)) continue;
      const risky = RISKY_SKILLS[skill];
      const forms = risky ? risky.text : [pattern];
      if (
        risky?.title?.test(title) ||
        // The plain search is far cheaper and rules out most skills straight away.
        (lowerText.includes(skill) && forms.some((form) => form.test(text)))
      ) {
        found.add(skillLabel(skill));
      }
    }

    for (const tag of tags || []) {
      const skill = tag?.toLowerCase();
      // Job boards add risky words such as "devops" to unrelated jobs, so those need the text.
      if (skill && SKILL_DICTIONARY.has(skill) && !RISKY_SKILLS[skill]) {
        found.add(tag.charAt(0).toUpperCase() + tag.slice(1));
      }
    }

    // One skill can be found twice: "Go" and "Golang", or "Aws" in the text and "AWS" as a tag.
    const unique = new Map<string, string>();
    for (const skill of found) {
      const key = normalizeSkillToken(skill);
      if (!unique.has(key)) unique.set(key, skill);
    }
    return [...unique.values()].slice(0, 30);
  }

  /** The title decides first: a senior role may still ask for a "graduate degree". */
  private inferExperienceLevel(
    title: string,
    description: string,
  ): string | undefined {
    if (/\b(?:intern|internship|trainee|apprentice)\b/i.test(title)) return 'Intern';
    if (SENIOR_TITLE.test(title)) return 'Senior';
    if (/\b(?:fresher|entry.?level|graduate|new grad|junior|jr\.?)\b/i.test(title)) return 'Fresher';
    if (MANAGER_TITLE.test(title)) return 'Lead';
    if (/\b(?:freshers?|entry.?level|(?:fresh|recent|new) grad(?:uate)?s?)\b/i.test(description))
      return 'Fresher';
    if (
      /\b(mid.?level|mid.?senior|3.?5\s*years|4.?6\s*years|5.?8\s*years)\b/i.test(
        `${title} ${description}`,
      )
    )
      return 'Mid';
    return undefined;
  }

  private extractRequiredExperience(description: string): string | undefined {
    const text = description.replace(/\s+/g, ' ');
    const pattern = /\b(\d{1,2})\s*(?:(\+)|(?:-|–|—|to)\s*(\d{1,2}))?\s*(years?|yrs?|months?|mos?)\s*(?:(?:of|relevant|professional|hands-on|industry|work)\s+){0,3}experience\b/gi;
    const explicitRequirement = /\b(?:minimum|at least|required|requirement|qualification|must have|you (?:should|must|need to|have)|looking for)\b/i;

    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      const sentenceStart = Math.max(
        text.lastIndexOf('.', index),
        text.lastIndexOf('!', index),
        text.lastIndexOf('?', index),
      ) + 1;
      const sentenceEndCandidates = [
        text.indexOf('.', index + match[0].length),
        text.indexOf('!', index + match[0].length),
        text.indexOf('?', index + match[0].length),
      ].filter((position) => position >= 0);
      const sentenceEnd = sentenceEndCandidates.length
        ? Math.min(...sentenceEndCandidates)
        : text.length;
      const sentence = text.slice(sentenceStart, sentenceEnd);
      const isRangeOrMinimum = Boolean(match[2] || match[3]);
      const isExplicit = isRangeOrMinimum || explicitRequirement.test(sentence);
      const looksLikeCompanyHistory = /\b(?:our company|the company|organization|organisation|business)\b/i.test(sentence);

      if (!isExplicit || (looksLikeCompanyHistory && !explicitRequirement.test(sentence))) {
        continue;
      }

      const first = match[1];
      const second = match[3];
      const unit = /^(?:months?|mos?)$/i.test(match[4]) ? 'months' : 'years';
      if (second) return `${first}-${second} ${unit}`;
      return `${first}${match[2] ? '+' : ''} ${unit}`;
    }

    return undefined;
  }

  private normalizeWorkplaceType(
    type?: string,
    isRemote?: boolean,
    description?: string,
  ): string {
    if (type) {
      const lower = type.toLowerCase();
      if (lower.includes('remote')) return 'Remote';
      if (lower.includes('hybrid')) return 'Hybrid';
      if (
        lower.includes('onsite') ||
        lower.includes('on-site') ||
        lower.includes('office')
      )
        return 'OnSite';
    }
    if (isRemote) return 'Remote';
    if (description) {
      const lower = description.toLowerCase();
      if (/\bhybrid\b/.test(lower)) return 'Hybrid';
      if (/\bremote\b/.test(lower) && !/\bnot remote\b/.test(lower))
        return 'Remote';
    }
    return 'OnSite';
  }

  private repairMojibake(text: string): string {
    if (!/[Ãâð]/.test(text)) return text;
    try {
      const decoded = Buffer.from(text, 'latin1').toString('utf8');
      if (!decoded.includes('\uFFFD')) return decoded;
    } catch {
      // Fall back to original string on decode edge cases
    }
    return text;
  }

  /** Changes when anything shown to candidates changes, or when the rules above do. */
  computeContentHash(title: string, company: string, location: string, details = ''): string {
    const names = [title, company, location].map((part) => part.toLowerCase().trim());
    const normalized = [NORMALIZER_VERSION, ...names, details].join('|');
    return crypto
      .createHash('sha256')
      .update(normalized)
      .digest('hex')
      .substring(0, 32);
  }

  computeUrlHash(url: string): string {
    const normalized = url
      .toLowerCase()
      .trim()
      .replace(/\/$/, '')
      .replace(/^https?:\/\//, '');
    return crypto
      .createHash('sha256')
      .update(normalized)
      .digest('hex')
      .substring(0, 32);
  }
}

