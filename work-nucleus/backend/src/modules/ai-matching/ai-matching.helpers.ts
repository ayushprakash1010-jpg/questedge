import { createHash } from 'crypto';
import {
  areCitiesCompatible,
  canonicalizeCity,
  canonicalizeWorkModel,
  expandNormalizedSkillKeys,
  extractCertificationTechSkills,
  normalizeExpectedCtcForBudget,
  normalizeSkillToken,
  parseExperienceRange,
  parseNumericValue,
} from '../../common/matching/matching-primitives.util';

export {
  areCitiesCompatible,
  canonicalizeCity,
  canonicalizeWorkModel,
  expandNormalizedSkillKeys,
  extractCertificationTechSkills,
  normalizeExpectedCtcForBudget,
  normalizeSkillToken,
  parseExperienceRange,
  parseNumericValue,
};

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

const AMBIGUOUS_ENGLISH_SKILLS = new Set([
  'go',
  'react',
  'next',
  'express',
  'rust',
  'swift',
  'ruby',
  'scala',
  'spark',
  'dart',
  'flow',
  'chef',
  'puppet',
  'salt',
  'make',
  'ant',
  'sketch',
  'canva',
  'notion',
  'linear',
  'excel',
  'word',
  'access',
  'power',
  'project',
]);

/** Scans JD description for candidate skills strictly using whole-word boundaries (used only when no structured skills exist). */
export function scanDescriptionForCandidateSkills(
  description: unknown,
  candidateSkills: string[],
): string[] {
  const text = String(description || '').trim();
  if (text.length < 20 || candidateSkills.length === 0) return [];
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const skill of candidateSkills.slice(0, 50)) {
    const clean = String(skill || '').trim();
    const norm = normalizeSkillToken(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    if (clean.length < 2) continue;
    const isAmbiguousWord = AMBIGUOUS_ENGLISH_SKILLS.has(clean.toLowerCase());
    let rx: RegExp;
    if (isAmbiguousWord) {
      const properForm =
        clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
      const allCapsForm = clean.toUpperCase();
      const forms = Array.from(
        new Set([
          properForm,
          allCapsForm,
          ...(clean !== clean.toLowerCase() ? [clean] : []),
        ]),
      ).map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      rx = new RegExp(`(?<![a-z0-9])(?:${forms.join('|')})(?![a-z0-9])`);
    } else {
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      rx = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
    }
    if (rx.test(text)) {
      seen.add(norm);
      matched.push(clean);
    }
  }
  return matched;
}
