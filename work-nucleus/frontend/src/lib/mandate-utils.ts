export interface MandateDeadlineState {
  isDeadlinePassed: boolean;
  deadlineText: string | null;
  formattedDeadline: string | null;
}

export interface CandidateApplyState {
  disabled: boolean;
  label: string;
  title?: string;
  isDeadlinePassed: boolean;
  isClosed: boolean;
  isReferralOnly: boolean;
}

/**
 * Evaluates whether a mandate application deadline has passed.
 *
 * A date picked in the form is saved as the end of that day in India (older ones as midnight UTC).
 * It closes when that day is over both in India and where the visitor is, so nobody west of India
 * loses part of the last day. The server accepts applications until the day is over everywhere (see
 * backend/src/common/application-deadline.ts). A deadline with any other time closes at that time.
 */
export function getMandateDeadlineState(
  applicationDeadline?: string | Date | null,
): MandateDeadlineState {
  if (!applicationDeadline) {
    return { isDeadlinePassed: false, deadlineText: null, formattedDeadline: null };
  }

  const deadlineDate = new Date(applicationDeadline);
  if (Number.isNaN(deadlineDate.getTime())) {
    return { isDeadlinePassed: false, deadlineText: null, formattedDeadline: null };
  }

  const lastDay = deadlineDate.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const endOfDayInIndia = Date.parse(`${lastDay}T23:59:59.999+05:30`);
  const isMidnight =
    deadlineDate.getUTCHours() === 0 && deadlineDate.getUTCMinutes() === 0;
  const isDateOnly = isMidnight || deadlineDate.getTime() === endOfDayInIndia;
  // The server doesn't know where the visitor is, so there the day ends in India
  const endOfDayHere =
    typeof window === "undefined" ? endOfDayInIndia : Date.parse(`${lastDay}T23:59:59.999`);
  const effectiveDeadlineMs = isDateOnly
    ? Math.max(endOfDayInIndia, endOfDayHere)
    : deadlineDate.getTime();

  const isDeadlinePassed = effectiveDeadlineMs < Date.now();
  const formattedDeadline = deadlineDate.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  });

  return {
    isDeadlinePassed,
    formattedDeadline,
    deadlineText: isDeadlinePassed
      ? `Deadline passed (${formattedDeadline})`
      : `Deadline: ${formattedDeadline}`,
  };
}

/** The same job, open or closed by the visitor's own date. The server worked it out by India's. */
export function withVisitorDeadline<
  T extends {
    status: string;
    applicationDeadline?: string | null;
    isDeadlinePassed: boolean;
    isClosed: boolean;
  },
>(job: T): T {
  const { isDeadlinePassed } = getMandateDeadlineState(job.applicationDeadline);
  if (isDeadlinePassed === job.isDeadlinePassed) return job;
  return { ...job, isDeadlinePassed, isClosed: job.status !== "ACTIVE" || isDeadlinePassed };
}

/** Computes consistent disabled state and label for candidate direct-apply actions across cards and modals. */
export function getCandidateApplyState(params: {
  status?: string;
  applicationDeadline?: string | Date | null;
  acceptsDirectApply?: boolean;
  isApplied?: boolean;
  appliedLabel?: string;
  defaultLabel?: string;
}): CandidateApplyState {
  const { isDeadlinePassed } = getMandateDeadlineState(params.applicationDeadline);
  const isClosed =
    isDeadlinePassed || (params.status !== undefined && params.status !== "ACTIVE");
  const isReferralOnly = params.acceptsDirectApply === false;

  if (params.isApplied) {
    return {
      disabled: true,
      label: params.appliedLabel ?? "Applied ✓",
      isDeadlinePassed,
      isClosed,
      isReferralOnly,
    };
  }

  if (isClosed) {
    return {
      disabled: true,
      label: "Closed",
      title: isDeadlinePassed
        ? "Application deadline has passed"
        : "This mandate is closed",
      isDeadlinePassed,
      isClosed,
      isReferralOnly,
    };
  }

  if (isReferralOnly) {
    return {
      disabled: true,
      label: "Referral Only",
      title: "This role accepts candidates via talent scout referrals only",
      isDeadlinePassed,
      isClosed,
      isReferralOnly,
    };
  }

  return {
    disabled: false,
    label: params.defaultLabel ?? "Apply Now",
    isDeadlinePassed,
    isClosed,
    isReferralOnly,
  };
}

/** Formats bare numeric experience values like "5" or "3-5" as "5 yrs" / "3–5 yrs". */
export function formatRequiredExperience(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\s*[-–—]\s*\d+)?\+?$/.test(trimmed)) {
    const normalized = trimmed.replace(/\s*[-–—]\s*/g, "–");
    return `${normalized} yrs`;
  }
  return trimmed;
}

/** Drops blanks and repeats, so a remote role isn't shown as "Remote · Remote". */
export function distinctValues(values: Array<string | null | undefined | false>): string[] {
  const seen: string[] = [];
  return values.filter((value): value is string => {
    const key = (value || "").trim().toLowerCase();
    if (!key || seen.includes(key)) return false;
    seen.push(key);
    return true;
  });
}

export function joinDistinct(values: Array<string | null | undefined | false>): string {
  return distinctValues(values).join(" · ");
}

const YEARS_OR_MONTHS = "(years?|yrs?|months?|mos?)";
const EXPERIENCE = new RegExp(
  `(?:^|[^\\d.])(\\d{1,2}(?:\\.\\d)?)\\s*\\+?\\s*${YEARS_OR_MONTHS}?\\s*` +
    `(?:(?:-|–|—|to)\\s*(\\d{1,2}(?:\\.\\d)?)\\s*(\\+)?\\s*)?${YEARS_OR_MONTHS}\\b`,
  "i",
);
const UPPER_LIMIT = /\b(?:up\s*to|max(?:imum)?|at\s+most|less\s+than|under)\b\D{0,12}$/i;

/**
 * Shortens a sentence to "3-5 years", "5+ years" or "Up to 2 years".
 * Keep in step with `normalizeExperience` in backend/src/common/jd-fields.util.ts.
 */
export function normalizeExperience(value: unknown): string {
  const text = (typeof value === "string" ? value.trim() : "").replace(
    /\bbetween\s+(\d[\d.]*)\s+and\s+(?=\d)/i,
    "$1-",
  );
  const match = text.match(EXPERIENCE);
  if (!match) return text.slice(0, 40);

  const [whole, first, firstUnit, second, plus = "", lastUnit] = match;
  const unitOf = (word: string) => (/^m/i.test(word) ? "months" : "years");
  const unit = unitOf(lastUnit);
  if (second) {
    return firstUnit && unitOf(firstUnit) !== unit
      ? whole.trim().slice(0, 40) // "6 months to 1 year"
      : `${first}-${second}${plus} ${unit}`;
  }
  const before = text.slice(0, (match.index ?? 0) + whole.indexOf(first));
  return UPPER_LIMIT.test(before) ? `Up to ${first} ${unit}` : `${first}+ ${unit}`;
}

export type WorkModel = "Remote" | "Hybrid" | "On-site";

/** The work model a JD describes, or "" when it doesn't say. */
export function inferWorkModel(source: string): WorkModel | "" {
  const label = source.match(
    /^[^\w\n]*(?:work(?:ing)?\s*(?:mode|model|type|arrangement)|mode\s+of\s+work)\s*[:–-]\s*(.+)$/im,
  );
  const labelled = label && label[1] !== source ? inferWorkModel(label[1]) : "";
  if (labelled) return labelled;

  const text = source
    .toLowerCase()
    // These say nothing about where this person works.
    .replace(/\b(?:not|no|non)[\s-]+(?:a\s+|fully\s+)?remote\b/g, "")
    .replace(
      /\bremote[\s-]+(?:monitoring|sites?|access|support|desktop|locations?|sensing|areas?|control|servers?|management|teams?|diagnostics|assistance)\b/g,
      "",
    )
    .replace(
      /\bhybrid[\s-]+(?:cloud|apps?|applications?|mobile|infrastructure|environments?|it|vehicles?|inverters?|systems?)\b/g,
      "",
    );
  const someDaysInOffice =
    /\b[1-4]\s+days?\s+(?:(?:a|per)\s+week\s+)?(?:in|from|at)\s+(?:the\s+)?office\b/;
  if (/\bhybrid\b/.test(text) || someDaysInOffice.test(text)) return "Hybrid";
  if (/\b(?:remote|wfh|work(?:ing)?\s+from\s+(?:home|anywhere))\b/.test(text)) return "Remote";
  if (/\b(?:on-?site|in-office|wfo|work(?:ing)?\s+from\s+(?:the\s+)?office)\b/.test(text)) {
    return "On-site";
  }
  return "";
}

/**
 * The location a new job starts with: the company's own. Blank for Recruiting & Staffing
 * agencies, whose open roles are typically at client sites.
 */
export function defaultJobLocation(
  organization?: { location?: string | null; industry?: string | null } | null,
): string {
  const isStaffingAgency =
    organization?.industry?.trim().toLowerCase() === "recruiting & staffing";
  return isStaffingAgency ? "" : organization?.location?.trim() || "";
}

/** Whether an "annual" INR salary is so low that it was probably entered per month or in lakhs. */
export function isUnusuallyLowAnnualPay(
  currency: string,
  ...amounts: Array<string | number>
): boolean {
  return (
    currency === "INR" &&
    amounts.map(Number).some((amount) => amount > 0 && amount < 100_000)
  );
}

function getSymbolForCurrency(currency?: string | null): string {
  switch ((currency || "INR").toUpperCase()) {
    case "USD":
      return "$";
    case "GBP":
      return "£";
    case "EUR":
      return "€";
    default:
      return "₹";
  }
}

/** At most 2 decimals, and none that are not needed: 8.4, 8.25, 12. */
function trimDecimals(value: number): string {
  return String(Number(value.toFixed(2)));
}

function formatCompactMoney(amount: number, currency?: string | null): string {
  const symbol = getSymbolForCurrency(currency);
  const code = (currency || "INR").toUpperCase();

  if (code === "INR" && amount >= 100000) {
    return `${symbol}${trimDecimals(amount / 100000)}L`;
  }
  if (code !== "INR" && amount >= 1000) {
    return `${symbol}${trimDecimals(amount / 1000)}k`;
  }
  return `${symbol}${amount.toLocaleString("en-IN")}`;
}

export function formatCompensationRange(
  min?: number | string | null,
  max?: number | string | null,
  currency?: string | null,
): string | null {
  const minVal = min != null ? Number(min) : 0;
  const maxVal = max != null ? Number(max) : 0;
  if (minVal > 0 && maxVal > 0) {
    const from = formatCompactMoney(minVal, currency);
    const to = formatCompactMoney(maxVal, currency);
    return from === to ? from : `${from}–${to}`;
  }
  if (minVal > 0) return `From ${formatCompactMoney(minVal, currency)}`;
  if (maxVal > 0) return `Up to ${formatCompactMoney(maxVal, currency)}`;
  return null;
}

/** Canonical domain filter tokens used on public job boards & mandate discovery filters (matched via case-insensitive substring). */
export const PUBLIC_DOMAIN_FILTERS = [
  "Engineering",
  "Product",
  "Design",
  "Sales",
  "Marketing",
  "Operations",
  "Finance",
  "HR",
  "Data",
  "Legal",
] as const;

/**
 * Preset department options shown when creating/editing mandates (aligned so substring filters match automatically).
 * Keep in step with DEPARTMENTS in backend/src/common/jd-fields.util.ts.
 */
export const DEPARTMENT_OPTIONS = [
  "Engineering",
  "Data & AI",
  "Product",
  "Design",
  "Sales",
  "Marketing",
  "Finance & Accounting",
  "Legal & Compliance",
  "Corporate Secretarial",
  "Human Resources (HR)",
  "Operations",
  "Customer Success",
  "Administration",
] as const;

/** Filter presets for internal mandate discovery (short canonical tokens so both "Finance" and "Finance & Accounting" match). */
export const MANDATE_FILTER_DEPARTMENTS = [
  ...PUBLIC_DOMAIN_FILTERS,
  "Corporate Secretarial",
  "Customer Success",
  "Administration",
] as const;

export interface StripRecruiterSectionResult {
  cleaned: string;
  removedSection: boolean;
  removedLabel: string | null;
  /** What was cut, so it can be kept in the internal notes. */
  removedText: string;
}

// Bullets, numbering, emoji or markdown in front of a heading, e.g. "**3. ".
const LINE_DECORATION = /^[^A-Za-z0-9("“]*(?:\d{1,2}[.)]\s*)?[^A-Za-z0-9("“]*/;
// A heading ends there, or is followed by a separator, so sentences are not matched.
const HEADING_END = "\\s*(?:\\([^)]{0,80}\\)\\s*)?[*_]*\\s*(?:[:–—]|-\\s|$)";

/** Headings that are only ever internal. */
const INTERNAL_HEADING = new RegExp(
  "^(" +
    [
      "(?:internal\\s+)?recruiter\\s+(?:notes?|remarks?|information|search\\s+keywords?|(?:screening\\s+)?inputs?)",
      "internal\\s+(?:notes?|remarks?)",
      "agency\\s+screening\\s+(?:notes?|inputs?)",
      "vendor\\s+(?:notes?|remarks?)",
      "sourcing\\s+(?:notes?|remarks?)",
      "recruitment\\s+search\\s+details",
      "mandatory\\s+(?:screening|shortlisting)\\s+questions",
      "(?:screening|shortlisting)\\s+questions(?=\\s*[-:–—]\\s*prepared\\s+by)",
    ].join("|") +
    ")" +
    HEADING_END,
  "i",
);

/** Headings that could be public, so they need another internal cue in the lines below them. */
const POSSIBLE_HEADING = new RegExp(
  "^(search\\s+keywords|boolean\\s+(?:search(?:\\s+strings?)?|strings?)|(?:screening|shortlisting)\\s+questions|(?:the\\s+)?below\\s+items(?=\\s+(?:(?:are|were)\\s+)?prepared\\s+by).*)" +
    HEADING_END,
  "i",
);
const INTERNAL_CUE =
  /\bexcel\s+tracker\b|\bboolean\s+(?:search|strings?)\b|\bsearch\s+keywords\b|\b(?:answer|response)\s+type\s*:|\bshortlisting\s+(?:questions?|guidance)\b|["”]\s*\)?\s+(?:OR|AND)\s+\(?\s*["“]/;
const CUE_LINES = 25;

/**
 * Splits the agency's own block ("Recruiter Screening Inputs", Boolean strings, Excel tracker
 * questions) off the end of an uploaded JD, so it never reaches the public description or the AI.
 * Everything from the first internal heading on is cut. If that would leave no real JD, nothing is
 * cut and the content check at publish flags it instead. A lone "Prepared by" line is not a cut
 * point: it often sits above normal JD sections.
 */
export function stripInternalRecruiterSection(raw: string): StripRecruiterSectionResult {
  const source = String(raw ?? "");
  const unchanged = { cleaned: source, removedSection: false, removedLabel: null, removedText: "" };
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const headings = lines.map((line) => line.replace(LINE_DECORATION, "").trim());

  let label = "";
  const cutIndex = headings.findIndex((heading, index) => {
    const internal = heading.match(INTERNAL_HEADING);
    const possible = heading.match(POSSIBLE_HEADING);
    const below = lines.slice(index + 1, index + 1 + CUE_LINES).join("\n");
    // The cue is checked in lower case too, except for the Boolean operators.
    const hasCue = INTERNAL_CUE.test(below) || INTERNAL_CUE.test(below.toLowerCase());
    if (internal) label = internal[1].trim();
    else if (possible && hasCue) label = "Recruiter Screening Inputs";
    return Boolean(label);
  });
  if (cutIndex <= 0) return unchanged;

  const tidy = (part: string[]) => part.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const cleaned = tidy(lines.slice(0, cutIndex));
  if (cleaned.length < 80) return unchanged;
  return {
    cleaned,
    removedSection: true,
    removedLabel: label,
    removedText: tidy(lines.slice(cutIndex)),
  };
}

/** The most the backend accepts (see `internalNotes` in create-mandate.dto.ts). */
const MAX_INTERNAL_NOTES = 8_000;

/** Adds text below the existing notes, which are never changed. `cut` means it didn't all fit. */
export function appendInternalNotes(existing: string, text: string): { notes: string; cut: boolean } {
  const addition = text.trim();
  if (!addition || existing.includes(addition)) return { notes: existing, cut: false };
  const start = existing.trim() ? `${existing.trimEnd()}\n\n` : "";
  const room = Math.max(0, MAX_INTERNAL_NOTES - start.length);
  if (room === 0) return { notes: existing, cut: true };
  return { notes: start + addition.slice(0, room).trimEnd(), cut: addition.length > room };
}

/** The user's own notes: what is left without the block an earlier upload added. */
export function withoutImportedNotes(notes: string, imported: string): string {
  return imported ? notes.replace(imported, () => "").trim() : notes;
}

/** Returns whether a company user role can manage or delete unpublished DRAFT mandates. */
export function canManageCompanyMandates(
  profile?: { userType?: string | null; role?: string | null } | null,
): boolean {
  if (!profile) return true;
  const isCompanyType =
    profile.userType === "COMPANY_ADMIN" || profile.userType === "COMPANY_USER";
  const isAllowedRole =
    !profile.role || ["ADMIN", "HR", "HIRING_MANAGER"].includes(profile.role);
  return isCompanyType && isAllowedRole;
}

export interface MandateCompanyDisplayInput {
  organization?: { name?: string | null; isConfidential?: boolean | null } | string | null;
  clientCompany?: { name?: string | null } | null;
  clientCompanyId?: string | null;
  hideClientIdentity?: boolean | null;
  displayCompanyName?: string | null;
}

/** Whether a mandate's real employer must stay hidden (mirrors backend `isEmployerHidden`). */
export function isMandateCompanyHidden(mandate: MandateCompanyDisplayInput): boolean {
  const orgObj =
    mandate.organization && typeof mandate.organization === "object"
      ? mandate.organization
      : null;
  if (orgObj?.isConfidential) return true;
  if (mandate.clientCompany || mandate.clientCompanyId) {
    return mandate.hideClientIdentity !== false;
  }
  return Boolean(mandate.hideClientIdentity);
}

/**
 * What AI drafting may be told about the employer. The draft becomes public text, so when the
 * role shows another name (or none), the real employer's name and description stay out of it.
 */
export function getAiDraftEmployer(
  role: {
    hideClientIdentity: boolean;
    displayCompanyName: string;
    displayCompanyDescription: string;
  },
  employer?: { name?: string | null; description?: string | null } | null,
): { name: string; overview: string; isMasked: boolean } {
  const shownName = role.displayCompanyName.trim();
  const shownOverview = role.displayCompanyDescription.trim();
  const realName = employer?.name?.trim() || "";
  const isMasked =
    role.hideClientIdentity ||
    (shownName !== "" && shownName.toLowerCase() !== realName.toLowerCase());
  if (isMasked) {
    return { name: shownName || "Confidential Client", overview: shownOverview, isMasked };
  }
  return { name: realName, overview: shownOverview || employer?.description?.trim() || "", isMasked };
}

/**
 * Resolves the public-safe company name for cards and share copy, mirroring backend
 * `resolvePublicEmployer`. Fails closed when a client is linked without `hideClientIdentity: false`.
 */
export function resolveMandateDisplayCompany(
  mandate: MandateCompanyDisplayInput,
  fallback = "QuestEdge",
): string {
  const overrideName = mandate.displayCompanyName?.trim() || null;
  const orgObj =
    mandate.organization && typeof mandate.organization === "object"
      ? mandate.organization
      : null;
  const orgName =
    typeof mandate.organization === "string"
      ? mandate.organization.trim() || null
      : orgObj?.name?.trim() || null;

  if (orgObj?.isConfidential) {
    return overrideName || orgName || "Confidential Client";
  }

  if (isMandateCompanyHidden(mandate)) {
    return overrideName || "Confidential Client";
  }

  if (mandate.clientCompany?.name?.trim()) {
    return overrideName || mandate.clientCompany.name.trim();
  }

  return overrideName || orgName || fallback;
}
