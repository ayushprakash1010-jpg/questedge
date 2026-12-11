export interface CandidateBackgroundFields {
  currentRole?: string | null;
  currentCompany?: string | null;
  experienceYears?: unknown;
  education?: string | null;
  expectedCtc?: unknown;
  noticePeriodDays?: number | null;
}

export interface IncomingCandidateBackground {
  currentRole?: string | null;
  currentCompany?: string | null;
  experienceYears?: number | null;
  education?: string | null;
  expectedCtc?: number | null;
  noticePeriodDays?: number | null;
}

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function isMissingText(value: unknown): boolean {
  return typeof value !== 'string' || value.trim().length === 0;
}

function isMissingNumber(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  const num = Number(value);
  return !Number.isFinite(num);
}

/**
 * Formats free-form or structured education JSON (`string`, `string[]`, or object array)
 * into a concise single-line summary for ATS candidate profiles.
 */
export function formatEducationSummary(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return formatEducationSummary(JSON.parse(trimmed));
      } catch {
        // Treat non-JSON brackets as plain text
      }
    }
    return trimmed.replace(/\s+/g, ' ').slice(0, 300);
  }

  if (Array.isArray(raw)) {
    const parts = raw
      .map((entry) => formatEducationSummary(entry))
      .filter((entry): entry is string => Boolean(entry));
    if (parts.length === 0) return null;
    const summary = Array.from(new Set(parts)).join(' · ');
    return summary.slice(0, 300);
  }

  if (typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const degree = cleanText(rec.degree || rec.title || rec.qualification, 120);
    const field = cleanText(rec.field || rec.major || rec.specialization, 100);
    const institution = cleanText(
      rec.institution || rec.school || rec.university || rec.college,
      140,
    );
    const year = cleanText(
      rec.year !== undefined && rec.year !== null ? String(rec.year) : rec.graduationYear,
      20,
    );

    const head = [degree, field].filter(Boolean).join(' in ');
    const tail = [institution, year].filter(Boolean).join(', ');
    const combined = [head, tail].filter(Boolean).join(' — ');
    return combined ? combined.slice(0, 300) : null;
  }

  return null;
}

/**
 * Builds a non-destructive Prisma update payload containing only background fields
 * that are currently empty on the Candidate record and valid in the incoming payload.
 */
export function buildCandidateBackgroundPatch(
  existing: CandidateBackgroundFields,
  incoming: IncomingCandidateBackground,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  const nextRole = cleanText(incoming.currentRole, 160);
  if (isMissingText(existing.currentRole) && nextRole) {
    patch.currentRole = nextRole;
  }

  const nextCompany = cleanText(incoming.currentCompany, 160);
  if (isMissingText(existing.currentCompany) && nextCompany) {
    patch.currentCompany = nextCompany;
  }

  const nextEducation = formatEducationSummary(incoming.education);
  if (isMissingText(existing.education) && nextEducation) {
    patch.education = nextEducation;
  }

  if (
    isMissingNumber(existing.experienceYears) &&
    incoming.experienceYears !== null &&
    incoming.experienceYears !== undefined
  ) {
    const exp = Number(incoming.experienceYears);
    if (Number.isFinite(exp) && exp >= 0 && exp <= 70) {
      patch.experienceYears = Math.round(exp * 10) / 10;
    }
  }

  if (
    isMissingNumber(existing.noticePeriodDays) &&
    incoming.noticePeriodDays !== null &&
    incoming.noticePeriodDays !== undefined
  ) {
    const days = Math.round(Number(incoming.noticePeriodDays));
    if (Number.isFinite(days) && days >= 0 && days <= 365) {
      patch.noticePeriodDays = days;
    }
  }

  if (
    isMissingNumber(existing.expectedCtc) &&
    incoming.expectedCtc !== null &&
    incoming.expectedCtc !== undefined
  ) {
    const ctc = Number(incoming.expectedCtc);
    if (Number.isFinite(ctc) && ctc >= 0 && ctc <= 1_000_000_000) {
      patch.expectedCtc = ctc;
    }
  }

  return patch;
}
