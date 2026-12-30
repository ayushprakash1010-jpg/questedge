/** Turns what a job description states into values the mandate form can save. */

/** Keep in step with DEPARTMENT_OPTIONS in frontend/src/lib/mandate-utils.ts. */
export const DEPARTMENTS = [
  'Engineering',
  'Data & AI',
  'Product',
  'Design',
  'Sales',
  'Marketing',
  'Finance & Accounting',
  'Legal & Compliance',
  'Corporate Secretarial',
  'Human Resources (HR)',
  'Operations',
  'Customer Success',
  'Administration',
] as const;

type Department = (typeof DEPARTMENTS)[number];

// First match wins, so a "Sales Engineer" is Sales and a "Data Engineer" is Data & AI.
const DEPARTMENT_RULES: Array<[RegExp, Department]> = [
  [/\bcustomer\s+(?:success|support|service|experience)\b/i, 'Customer Success'],
  [/\b(?:sales|business\s+development|account\s+(?:manager|executive))\b/i, 'Sales'],
  [/\b(?:secretarial|company\s+secretary)\b/i, 'Corporate Secretarial'],
  [/\b(?:hr|human\s+resources?|talent\s+acquisition|recruit(?:er|ment|ing))\b/i, 'Human Resources (HR)'],
  [/\b(?:marketing|seo)\b/i, 'Marketing'],
  [
    /\b(?:data\s+(?:scien\w+|engineer\w*|analy\w+)|analytics|machine\s+learning|artificial\s+intelligence|(?:ai|ml)\s+engineer)\b/i,
    'Data & AI',
  ],
  [/\b(?:ui|ux|(?:product|graphic|visual|web)\s+design(?:er)?)\b/i, 'Design'],
  [
    /\b(?:engineer(?:ing)?|developer|software|devops|cyber\s?security|information\s+(?:security|technology))\b/i,
    'Engineering',
  ],
  [/\bproduct\s+(?:manage(?:r|ment)|owner)\b/i, 'Product'],
  [/\b(?:financ(?:e|ial)|account(?:s|ing|ant)|audit(?:or|ing)?|tax(?:ation)?)\b/i, 'Finance & Accounting'],
  [/\b(?:legal|compliance|counsel)\b/i, 'Legal & Compliance'],
  [/\b(?:operations|logistics|supply\s+chain|procurement)\b/i, 'Operations'],
  [/\badministrat(?:ion|ive)\b/i, 'Administration'],
];

function departmentFor(text: string): Department | undefined {
  return (
    DEPARTMENTS.find((name) => name.toLowerCase() === text.toLowerCase()) ??
    DEPARTMENT_RULES.find(([pattern]) => pattern.test(text))?.[1]
  );
}

/** Uses the standard list where it fits, else the JD's own wording, else what the title says. */
export function normalizeDepartment(department: unknown, title: unknown = ''): string {
  const stated = typeof department === 'string' ? department.trim().slice(0, 100) : '';
  if (stated) return departmentFor(stated) ?? stated;
  return (typeof title === 'string' && departmentFor(title.trim())) || '';
}

const YEARS_OR_MONTHS = '(years?|yrs?|months?|mos?)';
const EXPERIENCE = new RegExp(
  `(?:^|[^\\d.])(\\d{1,2}(?:\\.\\d)?)\\s*\\+?\\s*${YEARS_OR_MONTHS}?\\s*` +
    `(?:(?:-|–|—|to)\\s*(\\d{1,2}(?:\\.\\d)?)\\s*(\\+)?\\s*)?${YEARS_OR_MONTHS}\\b`,
  'i',
);
const UPPER_LIMIT = /\b(?:up\s*to|max(?:imum)?|at\s+most|less\s+than|under)\b\D{0,12}$/i;

/**
 * Shortens a sentence to "3-5 years", "5+ years" or "Up to 2 years".
 * Keep in step with `normalizeExperience` in frontend/src/lib/mandate-utils.ts.
 */
export function normalizeExperience(value: unknown): string {
  const text = (typeof value === 'string' ? value.trim() : '').replace(
    /\bbetween\s+(\d[\d.]*)\s+and\s+(?=\d)/i,
    '$1-',
  );
  const match = text.match(EXPERIENCE);
  if (!match) return text.slice(0, 40);

  const [whole, first, firstUnit, second, plus = '', lastUnit] = match;
  const unitOf = (word: string) => (/^m/i.test(word) ? 'months' : 'years');
  const unit = unitOf(lastUnit);
  if (second) {
    return firstUnit && unitOf(firstUnit) !== unit
      ? whole.trim().slice(0, 40) // "6 months to 1 year"
      : `${first}-${second}${plus} ${unit}`;
  }
  const before = text.slice(0, (match.index ?? 0) + whole.indexOf(first));
  return UPPER_LIMIT.test(before) ? `Up to ${first} ${unit}` : `${first}+ ${unit}`;
}

/** Pay exactly as the JD states it. The AI only copies these; the maths happens here. */
export interface StatedPay {
  minAmount?: unknown;
  maxAmount?: unknown;
  unit?: unknown;
  period?: unknown;
  currency?: unknown;
}

export interface AnnualPay {
  compensationMin: number | null;
  compensationMax: number | null;
  currency: string;
}

export const PAY_UNITS = ['absolute', 'thousand', 'lakh', 'LPA', 'million', 'crore'] as const;
export const PAY_PERIODS = ['year', 'month', 'week', 'day', 'hour'] as const;

const UNIT_VALUE: Record<string, number> = {
  absolute: 1,
  thousand: 1_000,
  lakh: 100_000,
  lpa: 100_000,
  million: 1_000_000,
  crore: 10_000_000,
};
const INDIAN_UNITS = ['lakh', 'lpa', 'crore'];
// Weekly, daily and hourly pay depend on days and hours worked, so they can't be converted.
const PERIODS_PER_YEAR: Record<string, number> = { year: 1, month: 12 };
const CURRENCIES = ['INR', 'USD', 'GBP', 'EUR'];
/** The largest value the database column holds. */
const MAX_PAY = 9_999_999_999;

/** Converts stated pay to annual amounts. Anything ambiguous is left blank, never guessed. */
export function toAnnualPay(stated: StatedPay | null | undefined): AnnualPay {
  const word = (value: unknown) => String(value ?? '').trim().toLowerCase();
  const unit = word(stated?.unit);
  const period = word(stated?.period);
  const isIndianUnit = INDIAN_UNITS.includes(unit);
  const currency =
    CURRENCIES.find((code) => code.toLowerCase() === word(stated?.currency)) ??
    (isIndianUnit ? 'INR' : '');

  const annual = (value: unknown): number | null => {
    const amount = Number(String(value ?? '').replace(/[,+\s₹$£€]/g, '') || NaN);
    if (!(amount > 0) || !UNIT_VALUE[unit]) return null;
    // Nobody is paid 1,00,000 lakh: the amount was already written out in rupees.
    const total = isIndianUnit && amount >= 100_000 ? amount : amount * UNIT_VALUE[unit];

    let perYear: number | undefined = PERIODS_PER_YEAR[period];
    if (unit === 'lpa') perYear = 1;
    if (!perYear && !(PAY_PERIODS as readonly string[]).includes(period)) {
      // No period given. Lakhs, and amounts far above any monthly salary, are annual.
      const isClearlyAnnual = total >= (currency === 'INR' ? 500_000 : 30_000);
      if (isIndianUnit || (currency && isClearlyAnnual)) perYear = 1;
    }
    const result = perYear ? Math.round(total * perYear) : NaN;
    return result <= MAX_PAY ? result : null;
  };

  const min = annual(stated?.minAmount);
  const max = annual(stated?.maxAmount);
  const isReversed = min !== null && max !== null && min > max;
  return {
    compensationMin: isReversed ? null : min,
    compensationMax: isReversed ? null : max,
    currency,
  };
}

const ROLE_WORD =
  /\b(?:engineer|developer|architect|manager|head|lead|director|president|analyst|designer|consultant|specialist|scientist|administrator|officer|coordinator|executive|representative|associate|intern|secretary|accountant|recruiter)\b/i;

/** The job title a JD states, or "" when no line is clearly one. */
export function findJobTitle(source: string): string {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const labelled = lines
    .map((line) => line.match(/^(?:job\s*title\s*[:–—-]?|(?:position|designation|role)\s*[:–—-])\s*(\S.*)$/i)?.[1])
    .find(Boolean);
  const title =
    labelled ??
    lines
      .slice(0, 10)
      .find(
        (line) =>
          line.length <= 100 &&
          ROLE_WORD.test(line) &&
          !/[.:]$|^(?:company|client|about|we\b|reporting|experience)/i.test(line),
      ) ??
    '';
  // What follows "|" or "at" is usually the company.
  return title.replace(/\s*\|.*$|\s+(?:at|@)\s+.*$/i, '').trim().slice(0, 100);
}

/** The required experience a JD states, or "". */
export function findExperience(source: string): string {
  const line = source
    .split(/\r?\n/)
    .find((text) => /experience/i.test(text) && EXPERIENCE.test(text));
  return line ? normalizeExperience(line) : '';
}

/** False for a draft that is only headings, or that drops most of the notes it had to keep. */
export function isUsableJobDescription(draft: unknown, notes = ''): draft is string {
  if (typeof draft !== 'string') return false;
  const body = draft
    .split('\n')
    .map((line) => line.replace(/^[\s•*#–-]+/, '').trim())
    .filter((line) => {
      const isHeading = line.endsWith(':') || (/[A-Z]/.test(line) && line === line.toUpperCase());
      return !isHeading && line.split(/\s+/).length >= 4;
    })
    .join(' ');
  if (body.length < 100) return false;
  return notes.length < 1_000 || draft.trim().length >= notes.length * 0.4;
}
