/** Pure deterministic primitives shared between AiMatchingService and MatchPrecomputeService. */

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

const KNOWN_CERT_TECH_KEYWORDS: Array<{ pattern: RegExp; skill: string }> = [
  { pattern: /\baws\b|amazon web services/i, skill: 'AWS' },
  { pattern: /\bazure\b/i, skill: 'Azure' },
  { pattern: /\bgcp\b|google cloud/i, skill: 'GCP' },
  { pattern: /\bkubernetes\b|\bcka\b|\bckad\b|\bcks\b/i, skill: 'Kubernetes' },
  { pattern: /\bdocker\b/i, skill: 'Docker' },
  { pattern: /\bterraform\b/i, skill: 'Terraform' },
  { pattern: /\bpython\b/i, skill: 'Python' },
  { pattern: /\breact\b/i, skill: 'React' },
  { pattern: /\btypescript\b/i, skill: 'TypeScript' },
  { pattern: /\bpostgres(?:ql)?\b/i, skill: 'PostgreSQL' },
  { pattern: /\bsnowflake\b/i, skill: 'Snowflake' },
  { pattern: /\bdatabricks\b/i, skill: 'Databricks' },
  { pattern: /\bsalesforce\b/i, skill: 'Salesforce' },
  { pattern: /\bscrum\b|\bcsm\b/i, skill: 'Scrum' },
  { pattern: /\bpmp\b/i, skill: 'Project Management' },
];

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

/** Parses required experience strings including decimals ("0.5-1 years") and caps ("Up to 2 years"). */
export function parseExperienceRange(requiredExpString?: string | null): {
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

/** Extracts recognized standalone technology keywords from certification names without adding generic noise. */
export function extractCertificationTechSkills(rawCerts: unknown): string[] {
  if (!Array.isArray(rawCerts) || rawCerts.length === 0) return [];
  const extracted = new Set<string>();
  for (const cert of rawCerts.slice(0, 15)) {
    const label =
      typeof cert === 'string'
        ? cert.trim()
        : String((cert as any)?.name || (cert as any)?.title || '').trim();
    if (!label) continue;
    for (const { pattern, skill } of KNOWN_CERT_TECH_KEYWORDS) {
      if (pattern.test(label)) {
        extracted.add(skill);
      }
    }
  }
  return Array.from(extracted);
}
