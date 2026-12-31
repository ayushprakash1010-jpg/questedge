import type { PublicContentReport } from "@/lib/marketplace-api";

// ── Edits made while AI was working ───────────────────────────────

/** The job form's fields that AI fills in, with the name each has on the form. */
const AI_FIELDS = {
  title: "Job Title",
  department: "Department",
  description: "Job Description",
  requiredExperience: "Required Experience",
  educationRequirement: "Education",
  mandatorySkills: "Mandatory Skills",
  preferredSkills: "Preferred Skills",
  numberOfOpenings: "Number of Openings",
  location: "Location",
  workModel: "Work Model",
  employmentType: "Employment Type",
  compensationMin: "Pay",
  compensationMax: "Pay",
  currency: "Pay",
  noticePeriodPref: "Notice Period",
  teamDescription: "Team Description",
} as const;

export type AiField = keyof typeof AI_FIELDS;
export type AiFormValues = Record<AiField, unknown>;

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isBlank = (value: unknown) =>
  value === "" || value === null || value === undefined || (Array.isArray(value) && !value.length);

/**
 * Applies AI's answer without replacing what the user typed while it was working.
 *
 * `aiVersion` holds AI's values for the fields that were left alone, so the user can still choose
 * them. Fields that are not in AI_FIELDS, such as the internal notes, are taken from `generated`:
 * the caller adds to those and never replaces them.
 */
export function keepUserEdits<T extends AiFormValues>(
  before: T,
  now: T,
  generated: T,
): { form: T; aiVersion: Partial<T> } {
  const form = { ...generated };
  const aiVersion: Partial<T> = {};

  // Fields that share a name are one statement: a pay range must not mix two sources.
  for (const label of Array.from(new Set(Object.values(AI_FIELDS)))) {
    const fields = (Object.keys(AI_FIELDS) as AiField[]).filter((f) => AI_FIELDS[f] === label);
    if (fields.every((field) => isSame(before[field], now[field]))) continue;
    const isOffered = fields.some(
      (field) =>
        field !== "currency" && !isBlank(generated[field]) && !isSame(generated[field], now[field]),
    );
    for (const field of fields) {
      form[field] = now[field];
      if (isOffered) aiVersion[field] = generated[field];
    }
  }
  return { form, aiVersion };
}

export function describeAiFields(values: Partial<AiFormValues>): string {
  const names = Array.from(
    new Set((Object.keys(values) as AiField[]).map((field) => AI_FIELDS[field])),
  );
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : names[0] ?? "";
}

// ── Benefits that AI wrote ────────────────────────────────────────

const OFFER_HEADING =
  /^(what we offer|what you['’]?(?:ll| will) get|why join us|benefits|perks|(?:perks|benefits) (?:&|and) (?:perks|benefits))$/i;
const SECTION_HEADING = /^[A-Z][A-Z0-9 &/,'’()-]{3,}$/;
const BULLET = /^\s*(?:[•*\-–▪●]|\d+[.)])\s+/;

const plainLine = (line: string) =>
  line.replace(BULLET, "").replace(/^#+\s*/, "").replace(/\*\*|__/g, "").trim();
const comparable = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The lines under "What we offer" or a similar heading. */
export function readOfferLines(description: string): string[] {
  const offers: string[] = [];
  let isInside = false;
  for (const line of description.split(/\r?\n/)) {
    const text = plainLine(line);
    const heading = text.replace(/:$/, "").trim();
    if (!text) continue;
    if (OFFER_HEADING.test(heading)) isInside = true;
    else if (!BULLET.test(line) && SECTION_HEADING.test(heading)) isInside = false;
    else if (isInside) offers.push(text);
  }
  return offers;
}

/** The benefits in AI's text that its source did not state in the same words. */
export function findAiOffers(aiDescription: string, source: string): string[] {
  const known = comparable(source);
  return readOfferLines(aiDescription).filter((line) => !known.includes(comparable(line)));
}

/** The benefits still in the description as AI wrote them. An edited line is the user's own. */
export function offersToReview(description: string, aiOffers: string[]): string[] {
  const written = new Set(aiOffers.map(comparable));
  return readOfferLines(description).filter((line) => written.has(comparable(line)));
}

// ── Problems in public text ───────────────────────────────────────

export type FormSection = "qualifications" | "hiringTeam" | "employer";

interface IssuePlace {
  field: string;
  /** Other fields that hold part of the same text. */
  alsoReads?: string[];
  /** The collapsed section the field is in. */
  section?: FormSection;
}

/** Where to fix each part of the public text, by the server's name for it. All are in step 1. */
const ISSUE_PLACES: Record<string, IssuePlace> = {
  "Job title": { field: "title" },
  Department: { field: "department" },
  Location: { field: "location" },
  Experience: { field: "requiredExperience" },
  Skills: { field: "mandatorySkills", alsoReads: ["preferredSkills"] },
  "Job description": { field: "description" },
  Education: { field: "educationRequirement", section: "qualifications" },
  "Notice period": { field: "noticePeriodPref", section: "qualifications" },
  "Team description": { field: "teamDescription", section: "hiringTeam" },
  "Public company name": { field: "displayCompanyName", section: "employer" },
  "Public company description": { field: "displayCompanyDescription", section: "employer" },
  '"Posted via" badge': { field: "showPostedVia", section: "employer" },
  Client: { field: "clientCompanyId", section: "employer" },
};

/** Changing any of these changes which names must stay hidden. */
const EMPLOYER_FIELDS = [
  "clientCompanyId",
  "partnerAgencyId",
  "hideClientIdentity",
  "displayCompanyName",
  "displayCompanyDescription",
  "showPostedVia",
];

export type PublicContentIssue = PublicContentReport["blockers"][number];

export function placeOfIssue(issue: PublicContentIssue): IssuePlace | null {
  return ISSUE_PLACES[issue.field] ?? null;
}

/**
 * The issues that still apply. One goes away as soon as its field is edited, and the server checks
 * the new text on the next save.
 */
export function openIssues<T extends object>(
  issues: PublicContentIssue[],
  checkedForm: T,
  form: T,
): PublicContentIssue[] {
  const isUnchanged = (field: string) =>
    isSame(checkedForm[field as keyof T], form[field as keyof T]);
  if (!EMPLOYER_FIELDS.every(isUnchanged)) return [];
  return issues.filter((issue) => {
    const place = placeOfIssue(issue);
    return !place || [place.field, ...(place.alsoReads ?? [])].every(isUnchanged);
  });
}
