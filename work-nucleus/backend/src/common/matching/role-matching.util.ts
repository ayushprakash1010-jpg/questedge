/** Shared role-family tokens and tech/non-tech title matchers used by AiMatchingService and MatchPrecomputeService. */

export const SPECIALIZATION_TOKENS = new Set([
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

export const GENERIC_ENGINEERING_TOKENS = new Set([
  'developer',
  'engineer',
  'programmer',
  'sde',
  'swe',
]);

export const NICHE_SYSTEMS_PATTERN =
  /\b(kernel|firmware|embedded|linux|ubuntu|hardware|asic|fpga|driver|robotics)\b/i;

export const CUSTOMER_FACING_TECH_PATTERN =
  /\b(support engineer|technical support|customer support|solution(?:s)? architect|solution(?:s)? engineer|sales engineer|customer engineer|forward deployed|field engineer|developer advocate|devrel|evangelist|business systems|technical account manager)\b/i;

export const EXECUTIVE_LEADERSHIP_PATTERN =
  /\b(director|vp|vice president|head of|chief technology|cto)\b/i;

export const SENIOR_TITLE_PATTERN =
  /\b(senior|sr\.?|lead|principal|staff|architect|manager|director|vp|vice president|head|chief)\b/i;

export const ENTRY_TITLE_PATTERN =
  /\b(intern|internship|trainee|apprentice|fresher|entry[\s-]*level|graduate)\b/i;

export const NON_TECH_TITLE_PATTERN =
  /\b(payroll|account executive|sales|deal desk|business development|bdr|sdr|recruiter|talent acquisition|people ops|human resources|\bhr\b|legal|counsel|attorney|accountant|accounting|bookkeeper|customer success|support specialist|content moderator|annotator|rater|product matching|product designer|ux designer|ui designer|ui\/ux designer|brand designer|visual designer|graphic designer|marketing|copywriter)\b/i;

export const TECH_TITLE_PATTERN =
  /\b(engineer|developer|programmer|architect|devops|sre|data scientist|machine learning|\bml\b|\bsoftware\b|full[- ]?stack|front[- ]?end|back[- ]?end)\b/i;

export const ROLE_FAMILIES: string[][] = [
  ['fullstack', 'web'],
  ['ai', 'ml', 'machine', 'learning', 'genai', 'llm'],
  ['devops', 'sre', 'cloud'],
  ['mobile', 'ios', 'android', 'flutter'],
];

export const ROLE_STOPWORDS = new Set([
  'senior',
  'junior',
  'lead',
  'principal',
  'staff',
  'associate',
  'intern',
  'internship',
  'trainee',
  'head',
  'chief',
  'and',
  'for',
  'the',
  'with',
  'from',
  'to',
  'is',
  'an',
  'as',
  'by',
  'or',
  'on',
  'of',
  'in',
  'at',
]);

/** Tokenizes a role title or department into lowercase words, dropping seniority and filler words. */
export function tokenizeRoleText(text: string): string[] {
  return Array.from(
    new Set(
      String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !ROLE_STOPWORDS.has(t)),
    ),
  );
}

/** Expands role tokens across equivalent engineering titles and domain families. */
export function expandRoleFamilyTokens(tokens: string[]): string[] {
  const expanded = new Set(tokens);
  if (tokens.some((t) => GENERIC_ENGINEERING_TOKENS.has(t))) {
    for (const member of GENERIC_ENGINEERING_TOKENS) {
      expanded.add(member);
    }
  }
  for (const group of ROLE_FAMILIES) {
    if (group.some((member) => expanded.has(member))) {
      for (const member of group) {
        expanded.add(member);
      }
    }
  }
  return Array.from(expanded);
}
