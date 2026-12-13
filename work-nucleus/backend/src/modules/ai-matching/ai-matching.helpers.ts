import { createHash } from 'crypto';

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
  googlecloudplatform: 'googlecloud',
  aws: 'amazonwebservices',
  aspnet: 'dotnet',
  dotnetcore: 'dotnet',
  artificialintelligence: 'ai',
  machinelearning: 'ml',
  restful: 'rest',
  restfulapi: 'rest',
  restfulapis: 'rest',
  restapi: 'rest',
  restapis: 'rest',
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  cicd: 'cicd',
};

const KEEP_SLASH_COMPOUNDS = new Set(['cicd', 'uiux', 'tcpip', 'plsql']);

const CITY_ALIASES: Record<string, string> = {
  bengaluru: 'bengaluru',
  bangalore: 'bengaluru',
  blr: 'bengaluru',
  gurugram: 'gurugram',
  gurgaon: 'gurugram',
  'new delhi': 'delhi',
  'delhi ncr': 'delhi_ncr',
  delhi: 'delhi',
  ncr: 'delhi_ncr',
  noida: 'noida',
  greater_noida: 'noida',
  'greater noida': 'noida',
  faridabad: 'faridabad',
  ghaziabad: 'ghaziabad',
  mumbai: 'mumbai',
  bombay: 'mumbai',
  'navi mumbai': 'mumbai',
  thane: 'mumbai',
  hyderabad: 'hyderabad',
  hyd: 'hyderabad',
  secunderabad: 'hyderabad',
  chennai: 'chennai',
  madras: 'chennai',
  kolkata: 'kolkata',
  calcutta: 'kolkata',
  pune: 'pune',
  ahmedabad: 'ahmedabad',
};

const NCR_CITIES = new Set([
  'delhi',
  'delhi_ncr',
  'gurugram',
  'noida',
  'faridabad',
  'ghaziabad',
]);

/** Normalizes a single skill token and maps common canonical aliases. */
export function normalizeSkillToken(skill: string): string {
  const lower = String(skill || '')
    .toLowerCase()
    .trim();
  if (!lower) return '';
  const compact = lower
    .replace(/\bc\+\+/g, 'cpp')
    .replace(/\bc#/g, 'csharp')
    .replace(/(?:^|[\s/,(])\.net\b/g, ' dotnet')
    .replace(/\.js\b/g, '')
    .replace(/[.\-_\s/()+]+/g, '')
    .trim();
  return SKILL_ALIASES[compact] || compact;
}

/** Expands composite labels (e.g. "React/Redux", "React / Redux", "SQL (PostgreSQL)") into normalized keys. */
export function expandNormalizedSkillKeys(rawSkill: string): string[] {
  const trimmed = String(rawSkill || '').trim();
  if (!trimmed) return [];
  const candidates = new Set<string>();
  const primary = normalizeSkillToken(trimmed);
  if (primary) candidates.add(primary);

  const compactAlphaNum = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
  const parts = KEEP_SLASH_COMPOUNDS.has(compactAlphaNum)
    ? [trimmed]
    : trimmed.split(/\s+\/\s+|(?<=[a-z0-9)])\/(?=[a-z0-9(])/i);

  for (const part of parts) {
    const parensMatch = part.match(/^([^(]+)\(([^)]+)\)$/);
    if (parensMatch) {
      const outerNorm = normalizeSkillToken(parensMatch[1]);
      if (outerNorm) candidates.add(outerNorm);
      for (const inner of parensMatch[2].split(/[,/]/)) {
        const innerNorm = normalizeSkillToken(inner);
        if (innerNorm && innerNorm.length >= 2) candidates.add(innerNorm);
      }
    } else if (parts.length > 1) {
      const partNorm = normalizeSkillToken(part);
      if (partNorm) candidates.add(partNorm);
    }
  }

  return Array.from(candidates);
}

/** Normalizes city names and compares regional equivalence (e.g. Bengaluru <-> Bangalore, New Delhi <-> Delhi NCR). */
export function canonicalizeCity(rawLocation?: string | null): string {
  if (!rawLocation) return '';
  const cleaned = String(rawLocation)
    .toLowerCase()
    .split('(')[0]
    .split(',')[0]
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (CITY_ALIASES[cleaned]) return CITY_ALIASES[cleaned];
  const noDistrictSuffix = cleaned
    .replace(/\s+(?:city|urban|metro|region)$/i, '')
    .trim();
  return CITY_ALIASES[noDistrictSuffix] || cleaned;
}

export function areCitiesCompatible(
  candidateLocation?: string | null,
  mandateLocation?: string | null,
): boolean {
  const splitAlternatives = (raw?: string | null): string[] =>
    String(raw || '')
      .split(/\s*(?:\/|\||;|\bor\b)\s*/i)
      .map((part) => canonicalizeCity(part))
      .filter((c) => c.length >= 2);

  const cCities = splitAlternatives(candidateLocation);
  const mCities = splitAlternatives(mandateLocation);
  if (cCities.length === 0 || mCities.length === 0) return true;

  const nationWide = new Set([
    'any',
    'remote',
    'india',
    'anywhere',
    'pan india',
    'across india',
    'multiple locations',
    'nationwide',
  ]);
  if (
    mCities.some((m) => nationWide.has(m)) ||
    cCities.some((c) => nationWide.has(c))
  ) {
    return true;
  }

  return cCities.some((cCity) =>
    mCities.some((mCity) => {
      if (cCity === mCity) return true;
      if (
        (mCity === 'delhi_ncr' && NCR_CITIES.has(cCity)) ||
        (cCity === 'delhi_ncr' && NCR_CITIES.has(mCity))
      ) {
        return true;
      }
      return cCity.includes(mCity) || mCity.includes(cCity);
    }),
  );
}

/** Normalizes work model spellings (`ON_SITE`, `Onsite`, `WFH`, etc.) into canonical lowercase values. */
export function canonicalizeWorkModel(rawModel?: string | null): string {
  const val = String(rawModel || '')
    .toLowerCase()
    .trim();
  if (!val) return '';
  const compact = val.replace(/[_\-\s]+/g, '');
  if (['onsite', 'office', 'inoffice'].includes(compact)) return 'on-site';
  if (['remote', 'wfh', 'workfromhome', 'anywhere'].includes(compact)) {
    return 'remote';
  }
  if (compact === 'hybrid') return 'hybrid';
  if (['flexible', 'any'].includes(compact)) return 'flexible';
  return val;
}

/** Validates whether an unknown value is a real finite decimal number (rejects whitespace, booleans, arrays, hex). */
export function isStrictFiniteNumber(rawValue: unknown): boolean {
  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue);
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed || !/^-?\d+(?:\.\d+)?$/.test(trimmed)) return false;
    return Number.isFinite(Number(trimmed));
  }
  return false;
}

export function parseBoundedScoreValue(
  rawValue: unknown,
  max: number,
  fallback: number,
): number {
  const safeFallback = Math.min(max, Math.max(0, Math.round(fallback)));
  if (!isStrictFiniteNumber(rawValue)) return safeFallback;
  const num =
    typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  return Math.min(max, Math.max(0, Math.round(num)));
}

/** Coerces LLM output string arrays safely so objects/primitives never reach React JSX children unstringified. */
export function coerceStringArray(
  raw: unknown,
  fallback: string[],
  options?: { allowEmpty?: boolean; maxItems?: number; maxLen?: number },
): string[] {
  const allowEmpty = options?.allowEmpty ?? true;
  const maxItems = options?.maxItems ?? 12;
  const maxLen = options?.maxLen ?? 200;
  if (!Array.isArray(raw)) return fallback;

  const cleaned = raw
    .slice(0, maxItems)
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        return String(
          obj.name || obj.skill || obj.text || obj.label || obj.title || '',
        );
      }
      if (typeof item === 'number' && Number.isFinite(item)) {
        return String(item);
      }
      return '';
    })
    .map((s) => s.replace(/\s+/g, ' ').trim().slice(0, maxLen))
    .filter(Boolean);

  if (cleaned.length === 0 && !allowEmpty) return fallback;
  return cleaned;
}

/** Parses required experience strings including decimals ("0.5-1 years") and caps ("Up to 2 years"). */
export function parseExperienceRange(requiredExpString?: string): {
  minExp: number;
  maxExp: number | null;
} {
  if (!requiredExpString) return { minExp: 0, maxExp: null };
  const raw = String(requiredExpString).trim();
  const capMatch = raw.match(
    /^(?:up\s*to|under|max(?:imum)?|less\s*than|<)\s*(\d+(?:\.\d+)?)/i,
  );
  if (capMatch) {
    const cap = Number(capMatch[1]);
    return {
      minExp: 0,
      maxExp: Number.isFinite(cap) ? cap : null,
    };
  }

  const numbers = (raw.match(/\d+(?:\.\d+)?/g) || [])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n));
  if (numbers.length === 0) {
    if (/\b(?:fresher|entry[\s-]*level|intern|trainee|graduate)\b/i.test(raw)) {
      return { minExp: 0, maxExp: 1 };
    }
    return { minExp: 0, maxExp: null };
  }
  const minExp = numbers[0];
  const maxExp = numbers.length > 1 && numbers[1] >= minExp ? numbers[1] : null;
  return { minExp, maxExp };
}

/** Parses numbers, numeric strings, and Prisma.Decimal objects safely (rejects arrays and plain objects). */
export function parseNumericValue(rawValue: unknown): number | null {
  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue) ? rawValue : null;
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed || !/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  if (rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
    const str = String(rawValue).trim();
    if (!str || !/^-?\d+(?:\.\d+)?$/.test(str)) return null;
    const num = Number(str);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/** Normalizes expected CTC (supporting Prisma.Decimal and INR LPA like 34 -> 3400000) against compatible currency budgets. */
export function normalizeExpectedCtcForBudget(
  expectedRaw: unknown,
  maxBudgetRaw: unknown,
  mandateCurrency?: string | null,
  candidateCurrency?: string | null,
): number | null {
  const expected = parseNumericValue(expectedRaw);
  const maxBudget = parseNumericValue(maxBudgetRaw);
  if (expected === null || maxBudget === null || expected <= 0 || maxBudget <= 0) {
    return null;
  }
  const mCur = (mandateCurrency || 'INR').toUpperCase();
  const cCur = (candidateCurrency || 'INR').toUpperCase();
  if (mCur !== cCur) {
    return null;
  }
  if (mCur === 'INR' && expected < 200 && maxBudget >= 100_000) {
    return expected * 100_000;
  }
  return expected;
}

/** Parses mandate notice preference (e.g. "Immediate", "2 months", "15-30 days") into day threshold (default 30). */
export function parseNoticePeriodPrefDays(rawPref?: string | null): number {
  if (!rawPref) return 30;
  const text = String(rawPref).toLowerCase().trim();
  if (!text) return 30;
  const nums = (text.match(/\d+(?:\.\d+)?/g) || [])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n));
  if (nums.length === 0) {
    return text.includes('immediate') ? 15 : 30;
  }
  const value = nums[nums.length - 1];
  if (value === 0) return 15;
  const multiplier = /\b(?:month|months|mo|mos)\b/.test(text)
    ? 30
    : /\b(?:week|weeks|wk|wks)\b/.test(text)
      ? 7
      : 1;
  return Math.min(180, Math.max(7, Math.round(value * multiplier)));
}

/** Builds an override hash when preflight inputs modify a stored candidate profile. */
export function computePreflightOverrideHash(
  payload: Record<string, unknown>,
): string {
  return createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 12);
}
