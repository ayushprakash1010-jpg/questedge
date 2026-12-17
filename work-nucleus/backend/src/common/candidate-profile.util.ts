import * as zlib from 'zlib';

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

/**
 * Builds a sanitized resume download filename preserving .pdf, .docx, or .doc extension.
 */
export function buildResumeDownloadFilename(
  ownerName: string | null | undefined,
  resumeKey: string,
  fallbackPrefix = 'Candidate',
): string {
  const cleanName =
    (ownerName || fallbackPrefix).trim().replace(/[^a-zA-Z0-9_-]/g, '_') ||
    fallbackPrefix;
  const lowerKey = (resumeKey || '').toLowerCase();
  const ext = lowerKey.endsWith('.docx')
    ? 'docx'
    : lowerKey.endsWith('.doc')
      ? 'doc'
      : 'pdf';
  return `${cleanName}_Resume.${ext}`;
}

function decodeXmlEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  };
  return text.replace(
    /&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi,
    (full, token: string, dec?: string, hex?: string) => {
      if (dec !== undefined) {
        const code = Number(dec);
        return Number.isInteger(code) &&
          code > 0 &&
          code <= 0x10ffff &&
          (code < 0xd800 || code > 0xdfff)
          ? String.fromCodePoint(code)
          : '';
      }
      if (hex !== undefined) {
        const code = parseInt(hex, 16);
        return Number.isInteger(code) &&
          code > 0 &&
          code <= 0x10ffff &&
          (code < 0xd800 || code > 0xdfff)
          ? String.fromCodePoint(code)
          : '';
      }
      return named[token.toLowerCase()] ?? full;
    },
  );
}

/**
 * Extracts readable text from a .docx buffer using Node's built-in zlib without extra packages.
 * Deduplicates entry names and enforces total inflated-byte and text-length budgets to block zip bombs.
 */
export function extractDocxTextFromBuffer(buffer: Buffer): string {
  if (
    !buffer ||
    buffer.length < 22 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    return '';
  }

  // Locate ZIP End of Central Directory (PK\x05\x06)
  const minPos = Math.max(0, buffer.length - 65558);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minPos; i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return '';

  const totalEntries = Math.min(4096, buffer.readUInt16LE(eocdOffset + 10));
  let offset = buffer.readUInt32LE(eocdOffset + 16);
  const xmlSegments: Array<{ name: string; text: string }> = [];
  const seenEntries = new Set<string>();
  const seenOffsets = new Set<number>();
  const MAX_PART_XML_BYTES = 2 * 1024 * 1024;
  const MAX_TOTAL_INFLATED_BYTES = 4 * 1024 * 1024;
  const MAX_XML_PARTS = 12;
  const MAX_TEXT_CHARS = 50_000;
  let remainingInflateBudget = MAX_TOTAL_INFLATED_BYTES;
  let totalChars = 0;
  let xmlPartsAttempted = 0;

  for (
    let i = 0;
    i < totalEntries &&
    offset + 46 <= eocdOffset &&
    remainingInflateBudget > 0 &&
    totalChars < MAX_TEXT_CHARS &&
    xmlPartsAttempted < MAX_XML_PARTS;
    i++
  ) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const nextOffset = offset + 46 + nameLen + extraLen + commentLen;

    if (offset + 46 + nameLen > eocdOffset) break;
    const entryName = buffer
      .subarray(offset + 46, offset + 46 + nameLen)
      .toString('utf8');
    const normalizedName = entryName.toLowerCase();

    if (
      /^word\/(?:document|header\d*|footer\d*)\.xml$/i.test(entryName) &&
      !seenEntries.has(normalizedName) &&
      !seenOffsets.has(localHeaderOffset) &&
      uncompressedSize > 0 &&
      uncompressedSize <= MAX_PART_XML_BYTES &&
      localHeaderOffset + 30 <= buffer.length &&
      buffer.readUInt32LE(localHeaderOffset) === 0x04034b50
    ) {
      seenEntries.add(normalizedName);
      seenOffsets.add(localHeaderOffset);
      xmlPartsAttempted++;
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd <= buffer.length) {
        const partLimit = Math.min(MAX_PART_XML_BYTES, remainingInflateBudget);
        try {
          const rawSlice = buffer.subarray(dataStart, dataEnd);
          let xmlBuffer: Buffer | null = null;
          if (method === 0) {
            if (rawSlice.length <= partLimit) {
              xmlBuffer = rawSlice;
            }
          } else if (method === 8) {
            xmlBuffer = zlib.inflateRawSync(rawSlice, {
              maxOutputLength: partLimit,
            });
          }
          if (xmlBuffer) {
            remainingInflateBudget -= xmlBuffer.length;
            const plain = decodeXmlEntities(
              xmlBuffer
                .toString('utf8')
                .replace(/<\/(?:w:p|w:tr)>/gi, '\n')
                .replace(/<w:(?:br|tab)[^>]*\/>/gi, ' ')
                .replace(/<[^>]+>/g, ''),
            )
              .replace(/[ \t]+/g, ' ')
              .replace(/\n{3,}/g, '\n\n')
              .trim();
            if (plain) {
              const clipped = plain.slice(0, MAX_TEXT_CHARS - totalChars);
              xmlSegments.push({ name: normalizedName, text: clipped });
              totalChars += clipped.length;
            }
          }
        } catch {
          // Charge part limit on inflate errors so overflowing bombs exhaust budget immediately
          remainingInflateBudget -= partLimit;
        }
      }
    }

    offset = nextOffset;
  }

  xmlSegments.sort((a, b) =>
    a.name === 'word/document.xml' ? -1 : b.name === 'word/document.xml' ? 1 : 0,
  );
  return xmlSegments
    .map((s) => s.text)
    .join('\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

const DEMO_HEADLINE_MOJIBAKE_PATTERN =
  /\u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u20ac\u009d|\u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u20ac\u009c|\u00e2\u20ac\u0094|\u00e2\u20ac\u0093/g;

/**
 * Repairs legacy double-encoded UTF-8 dash mojibake in demo profile headlines
 * without modifying real user profiles.
 */
export function repairDemoHeadlineText(
  headline: string | null | undefined,
  isDemoAccount?: boolean | null,
): string | null | undefined {
  if (!isDemoAccount || typeof headline !== 'string') {
    return headline;
  }
  if (!DEMO_HEADLINE_MOJIBAKE_PATTERN.test(headline)) {
    return headline;
  }
  DEMO_HEADLINE_MOJIBAKE_PATTERN.lastIndex = 0;
  return headline
    .replace(DEMO_HEADLINE_MOJIBAKE_PATTERN, '\u2014')
    .replace(/[ \t]*\u2014[ \t]*/g, ' \u2014 ')
    .trim();
}

/**
 * Lazily persists repaired demo headline text when an existing mojibake demo row
 * is loaded, swallowing persistence errors so read paths remain resilient.
 */
export async function healDemoHeadlineRecord<
  T extends { id: string; headline?: string | null; isDemoAccount?: boolean | null },
>(
  record: T | null | undefined,
  persist: (id: string, headline: string) => Promise<unknown>,
): Promise<T | null | undefined> {
  if (!record) return record;
  const repaired = repairDemoHeadlineText(record.headline, record.isDemoAccount);
  if (typeof repaired === 'string' && repaired !== record.headline) {
    record.headline = repaired;
    await persist(record.id, repaired).catch(() => undefined);
  }
  return record;
}
