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

// ── Channel & LinkedIn Attribution Helpers (Zero-Migration Note Tag) ────────

const ATTRIBUTION_MARKER = '[Attribution]';
const MAX_CANDIDATE_NOTES_CHARS = 4000;

export interface ApplicationAttributionInput {
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  linkedinUrl?: string | null;
}

export interface ParsedApplicationAttribution {
  utmSource: string | null;
  channelLabel: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  linkedinUrl: string | null;
}

const KNOWN_CHANNEL_LABELS: Record<string, string> = {
  linkedin: 'LinkedIn',
  linkedin_easy_apply: 'LinkedIn Easy Apply',
  linkedin_dm: 'LinkedIn DM',
  whatsapp: 'WhatsApp',
  x: 'X',
  twitter: 'X',
  email: 'Email',
  qr_code: 'QR Code',
  social_post: 'Social Post',
  device_share: 'Share Sheet',
  questedge: 'Direct Link',
  direct: 'Direct',
  job_board: 'Job Board',
  referral: 'Referral',
  agency: 'Agency',
  internal: 'Internal',
};

/**
 * Sanitizes UTM/source tokens into safe, bounded, single-line lowercase keys
 * immune to note-tag delimiter injection.
 */
export function sanitizeUtmValue(raw: unknown, maxLength = 64): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[\r\n\t|]+/g, ' ')
    .replace(/[^a-z0-9._\-\s]/g, '')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength);
  return cleaned || null;
}

/**
 * Formats a sanitized channel/UTM key for human display in Kanban & exports.
 */
export function formatChannelLabel(raw: string | null | undefined): string | null {
  const key = sanitizeUtmValue(raw);
  if (!key) return null;
  if (KNOWN_CHANNEL_LABELS[key]) return KNOWN_CHANNEL_LABELS[key];
  return key
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Maps a sanitized channel key to the closest existing Prisma CandidateSource enum value.
 * Never maps public/UTM input to REFERRAL (reserved strictly for verified scout referrals).
 */
export function mapUtmToCandidateSource(
  raw: string | null | undefined,
): 'DIRECT' | 'JOB_BOARD' {
  const key = sanitizeUtmValue(raw);
  if (key === 'direct') return 'DIRECT';
  return 'JOB_BOARD';
}

/**
 * Validates and normalizes an optional LinkedIn profile URL.
 * Enforces https, linkedin.com (or subdomains), no credentials/port, and /in/ or /pub/ profile path.
 */
export function sanitizeLinkedinUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return null;
  if (/[\r\n|]/.test(trimmed)) return null;

  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    if (/^(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/[^\s]+$/i.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.username || parsed.password || parsed.port) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) {
      return null;
    }
    if (!/^\/(?:in|pub)\/[^/\s]+/i.test(parsed.pathname)) {
      return null;
    }
    parsed.protocol = 'https:';
    const normalized = parsed.toString();
    return normalized.length <= 300 ? normalized : null;
  } catch {
    return null;
  }
}

function sanitizeAttributionScopeId(scopeId?: string | null): string | null {
  if (typeof scopeId !== 'string') return null;
  const cleaned = scopeId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || null;
}

function getAttributionMarkerForScope(scopeId?: string | null): string {
  const safeScope = sanitizeAttributionScopeId(scopeId);
  return safeScope ? `[Attribution:${safeScope}]` : ATTRIBUTION_MARKER;
}

function parseAttributionLine(
  line: string,
  marker: string,
): ParsedApplicationAttribution {
  const body = line.slice(marker.length).trim();
  const parts = body.split('|').map((p) => p.trim());
  let utmSource: string | null = null;
  let utmMedium: string | null = null;
  let utmCampaign: string | null = null;
  let linkedinUrl: string | null = null;

  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key === 'source') utmSource = sanitizeUtmValue(val, 64);
    else if (key === 'medium') utmMedium = sanitizeUtmValue(val, 64);
    else if (key === 'campaign') utmCampaign = sanitizeUtmValue(val, 100);
    else if (key === 'linkedin') linkedinUrl = sanitizeLinkedinUrl(val);
  }

  return {
    utmSource,
    channelLabel: formatChannelLabel(utmSource),
    utmMedium,
    utmCampaign,
    linkedinUrl,
  };
}

/**
 * Extracts structured UTM/channel attribution and validated LinkedIn URL from Candidate.notes.
 * Prefers the per-mandate marker `[Attribution:<mandateId>]` and falls back to legacy `[Attribution]`.
 */
export function extractApplicationAttribution(
  notes: string | null | undefined,
  mandateId?: string | null,
): ParsedApplicationAttribution {
  const empty: ParsedApplicationAttribution = {
    utmSource: null,
    channelLabel: null,
    utmMedium: null,
    utmCampaign: null,
    linkedinUrl: null,
  };
  if (typeof notes !== 'string' || !notes) {
    return empty;
  }

  const lines = notes.split(/\r?\n/);
  const scopedMarker = mandateId ? getAttributionMarkerForScope(mandateId) : null;
  if (scopedMarker && scopedMarker !== ATTRIBUTION_MARKER) {
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith(`${scopedMarker} `)) {
        return parseAttributionLine(trimmed, scopedMarker);
      }
    }
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith(`${ATTRIBUTION_MARKER} `)) {
      return parseAttributionLine(trimmed, ATTRIBUTION_MARKER);
    }
  }

  return empty;
}

/**
 * Non-destructively appends structured UTM/LinkedIn attribution (scoped per mandate ID
 * when supplied) and an optional manual HR note into Candidate.notes.
 * Never truncates existing HR notes or rewrites line endings when nothing changes.
 */
export function appendApplicationAttributionNote(
  existingNotes: string | null | undefined,
  attribution: ApplicationAttributionInput,
  extraNote?: string | null,
  options?: { mandateId?: string | null },
): string | null {
  const incomingSource = sanitizeUtmValue(attribution.source, 64);
  const incomingMedium = sanitizeUtmValue(attribution.medium, 64);
  const incomingCampaign = sanitizeUtmValue(attribution.campaign, 100);
  const incomingLinkedin = sanitizeLinkedinUrl(attribution.linkedinUrl);

  const safeExtra =
    typeof extraNote === 'string'
      ? extraNote
          .replace(/\[Attribution(?::[^\]]*)?\]/gi, 'Attribution')
          .trim()
          .slice(0, 2000)
      : '';

  const marker = getAttributionMarkerForScope(options?.mandateId);
  const hasExistingText = typeof existingNotes === 'string' && existingNotes.length > 0;
  const baseText = hasExistingText ? existingNotes : '';
  const lineEnding = baseText.includes('\r\n') ? '\r\n' : '\n';
  const baseLines = baseText.length > 0 ? baseText.split(/\r?\n/) : [];
  const normalizedExistingLines = new Set(
    baseLines.map((line) => line.trim().toLowerCase()).filter(Boolean),
  );

  const existingAttrIdx = baseLines.findIndex((line) =>
    line.trim().startsWith(`${marker} `),
  );

  const additions: string[] = [];
  let updatedLines: string[] | null = null;

  const hasIncomingAttribution = Boolean(
    incomingSource || incomingMedium || incomingCampaign || incomingLinkedin,
  );
  if (hasIncomingAttribution) {
    if (existingAttrIdx < 0) {
      const segments: string[] = [];
      if (incomingSource) segments.push(`Source: ${incomingSource}`);
      if (incomingMedium) segments.push(`Medium: ${incomingMedium}`);
      if (incomingCampaign) segments.push(`Campaign: ${incomingCampaign}`);
      if (incomingLinkedin) segments.push(`LinkedIn: ${incomingLinkedin}`);
      if (segments.length > 0) {
        additions.push(`${marker} ${segments.join(' | ')}`);
      }
    } else {
      // Keep the mandate's original channel intact; only backfill missing LinkedIn URL on the same scope
      const existingParsed = parseAttributionLine(
        baseLines[existingAttrIdx].trim(),
        marker,
      );
      if (!existingParsed.linkedinUrl && incomingLinkedin) {
        const segments: string[] = [];
        if (existingParsed.utmSource) segments.push(`Source: ${existingParsed.utmSource}`);
        if (existingParsed.utmMedium) segments.push(`Medium: ${existingParsed.utmMedium}`);
        if (existingParsed.utmCampaign) segments.push(`Campaign: ${existingParsed.utmCampaign}`);
        segments.push(`LinkedIn: ${incomingLinkedin}`);
        const replacementLine = `${marker} ${segments.join(' | ')}`;
        updatedLines = [...baseLines];
        updatedLines[existingAttrIdx] = replacementLine;
      }
    }
  }

  if (safeExtra) {
    const extraLines = safeExtra
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const missingExtraLines = extraLines.filter(
      (l) => !normalizedExistingLines.has(l.toLowerCase()),
    );
    if (missingExtraLines.length > 0) {
      additions.push(missingExtraLines.join(lineEnding));
    }
  }

  if (!updatedLines && additions.length === 0) {
    return existingNotes ?? null;
  }

  let candidateText = updatedLines ? updatedLines.join(lineEnding) : baseText;
  if (updatedLines && candidateText.length > MAX_CANDIDATE_NOTES_CHARS) {
    // Do not modify or truncate an already-oversized note
    candidateText = baseText;
  }

  let changed = updatedLines !== null && candidateText !== baseText;
  for (const chunk of additions) {
    const nextText = candidateText.trim().length > 0
      ? `${candidateText}${lineEnding}${chunk}`
      : chunk;
    if (nextText.length <= MAX_CANDIDATE_NOTES_CHARS) {
      candidateText = nextText;
      changed = true;
    }
  }

  return changed ? candidateText : existingNotes ?? null;
}

/**
 * Ensures PATCH updates to Candidate.notes never wipe out existing `[Attribution...]` lines.
 */
export function mergeNotesPreservingAttribution(
  existingNotes: string | null | undefined,
  incomingNotes: string | null | undefined,
): string | null {
  const existingLines =
    typeof existingNotes === 'string' && existingNotes.length > 0
      ? existingNotes.split(/\r?\n/)
      : [];
  const attributionLines = existingLines.filter((line) =>
    /^\[Attribution(?::[a-zA-Z0-9_-]{1,64})?\]\s/.test(line.trim()),
  );

  const incomingCleanLines =
    typeof incomingNotes === 'string'
      ? incomingNotes
          .split(/\r?\n/)
          .map((line) =>
            line.replace(/\[Attribution(?::[^\]]*)?\]/gi, 'Attribution').trimEnd(),
          )
          .filter((line) => line.trim().length > 0)
      : [];

  const combinedLines = [...attributionLines, ...incomingCleanLines];
  if (combinedLines.length === 0) {
    return null;
  }
  return combinedLines.join('\n').slice(0, MAX_CANDIDATE_NOTES_CHARS);
}
