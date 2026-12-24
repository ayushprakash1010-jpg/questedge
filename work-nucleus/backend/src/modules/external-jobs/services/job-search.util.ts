import { Prisma } from '@prisma/client';
import { canonicalizeCityNames } from './job-location.util';
import { storedSkillNames } from './normalizer.service';

/** Words people type around the ones that matter: "react jobs in pune". */
const FILLER_WORDS = new Set([
  'a', 'an', 'and', 'at', 'for', 'in', 'job', 'jobs', 'of', 'or', 'role', 'roles', 'the', 'with',
]);

/** Longer words that also occur inside others: "Internal Audit", "Scalability". */
const OTHER_WHOLE_WORDS = new Set(['intern', 'scala']);

/** Employers use these for the same work. */
const SAME_MEANING: Record<string, string[]> = {
  developer: ['engineer'],
  engineer: ['developer'],
  intern: ['internship'],
};

/** The parts of a job that a search looks at, besides its skills. Descriptions match nearly anything. */
const SEARCHED_FIELDS = ['title', 'companyName', 'department', 'location'] as const;

export interface SearchTerm {
  /** The word in lower case. */
  word: string;
  /** Other ways the same thing is written: "Bengaluru" for "bangalore", "full stack" for "fullstack". */
  alternatives: string[];
  /** Names under which a matching skill is stored. */
  skills: string[];
  /**
   * Set for words that also occur inside others, mostly short ones: "ai" in "Retail", "rust" in
   * "Trust". The database cannot check that, so `matchesWholeWords` does.
   */
  wholeWord?: RegExp;
}

type SearchableJob = { [field in (typeof SEARCHED_FIELDS)[number]]?: string | null } & {
  extractedSkills?: unknown;
};

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

function wholeWordPattern(word: string, isSkill: boolean): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // ".net" may follow a letter, as in "ASP.NET".
  const start = /^[a-z0-9]/.test(word) ? '(?<![a-z0-9])' : '';
  // "java" must not find "JavaScript", but "dev" and "test" may find "Developer" and "Testing".
  const end = isSkill || word.length <= 2 || word.length > 4 ? '(?![a-z0-9])' : '';
  return new RegExp(`${start}${escaped}${end}`, 'i');
}

/** Splits what someone typed into at most four useful words. */
export function readSearch(text?: string | null): SearchTerm[] {
  const typed = (text || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const useful = typed.filter((word) => !FILLER_WORDS.has(word));
  const words = (useful.length > 0 ? useful : typed).slice(0, 4);

  return words.map((word, i) => {
    const needsWholeWord = word.length <= 4 || OTHER_WHOLE_WORDS.has(word);
    const ownSkills = storedSkillNames(word);
    // Two words can be one skill or one longer word: "machine learning", "front end".
    const pairs = [words.slice(i - 1, i + 1), words.slice(i, i + 2)].filter((p) => p.length === 2);
    const skills = [word, capitalize(word), ...ownSkills, ...pairs.flatMap((p) => storedSkillNames(p.join(' ')))];

    const city = canonicalizeCityNames(word);
    const compound = word.match(/^(front|back|full)-?(end|stack)$/);
    const alternatives = [
      ...(city.toLowerCase() !== word ? [city] : []),
      ...(compound ? ['', ' ', '-'].map((join) => compound[1] + join + compound[2]) : []),
      ...(needsWholeWord ? pairs.map((p) => p.join('')) : []),
      ...(SAME_MEANING[word] ?? []),
    ];
    return {
      word,
      alternatives,
      skills: [...new Set(skills)],
      ...(needsWholeWord && { wholeWord: wholeWordPattern(word, ownSkills.length > 0) }),
    };
  });
}

/** Database conditions for one word; a job has to meet at least one of them. */
export function searchTermClauses(term: SearchTerm): Prisma.ExternalJobWhereInput[] {
  return [
    ...[term.word, ...term.alternatives].flatMap((contains) =>
      SEARCHED_FIELDS.map((field) => ({ [field]: { contains, mode: 'insensitive' } })),
    ),
    // Most jobs in India name only the city.
    ...(term.word === 'india' ? [{ country: 'IN' }] : []),
    ...term.skills.map((skill) => ({ extractedSkills: { array_contains: [skill] } })),
  ];
}

export function hasSkill(job: SearchableJob, term: SearchTerm): boolean {
  return Array.isArray(job.extractedSkills) && job.extractedSkills.some((s) => term.skills.includes(s));
}

export function textHasTerm(text: string | null | undefined, term: SearchTerm): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return (
    (term.wholeWord ? term.wholeWord.test(lower) : lower.includes(term.word)) ||
    term.alternatives.some((other) => lower.includes(other.toLowerCase()))
  );
}

/** False for a job that the database only found because a word is part of a longer one. */
export function matchesWholeWords(job: SearchableJob, terms: SearchTerm[]): boolean {
  return terms.every(
    (term) =>
      !term.wholeWord ||
      hasSkill(job, term) ||
      SEARCHED_FIELDS.some((field) => textHasTerm(job[field], term)),
  );
}
