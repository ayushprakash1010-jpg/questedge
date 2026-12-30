import {
  isEmployerHidden,
  MandateEmployerLike,
  resolvePublicEmployer,
} from './organization-profile';

/**
 * Checks the text candidates and scouts can read on a mandate for internal details:
 * vendor remarks, Boolean strings, client codes, client contacts, and the name of a
 * client that is meant to be hidden.
 *
 * - `blockers` are clear internal markers. A mandate that has any cannot go live.
 * - `warnings` could be legitimate job text, so they are only shown to the company user.
 *
 * This only reports. It never edits or removes text.
 */
export interface PublicContentIssue {
  field: string;
  message: string;
}

export interface PublicContentReport {
  blockers: PublicContentIssue[];
  warnings: PublicContentIssue[];
}

export interface GuardedCompany {
  name?: string | null;
  website?: string | null;
  internalCode?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
}

export interface SavedCompany extends GuardedCompany {
  kind?: string | null;
}

export interface GuardedMandate
  extends Omit<MandateEmployerLike, 'organization' | 'clientCompany' | 'partnerAgency'> {
  title?: string | null;
  department?: string | null;
  description?: string | null;
  location?: string | null;
  requiredExperience?: string | null;
  educationRequirement?: string | null;
  noticePeriodPref?: string | null;
  expectedTimeline?: string | null;
  teamDescription?: string | null;
  mandatorySkills?: unknown;
  preferredSkills?: unknown;
  interviewProcess?: unknown;
  internalRefCode?: string | null;
  organization?: { name?: string | null; website?: string | null } | null;
  clientCompany?: GuardedCompany | null;
  partnerAgency?: GuardedCompany | null;
  /** Every client and agency the org has saved. Only used for a hidden job with no client linked. */
  savedCompanies?: SavedCompany[];
  /** An employer found in the uploaded JD that the user hasn't linked or dismissed yet. */
  detectedEmployer?: GuardedCompany | null;
}

// Bullets, numbering, emoji or markdown in front of a heading, e.g. "**3. ".
const LINE_DECORATION = /^[^\p{L}\p{N}("“]*(?:\d{1,2}[.)]\s*)?[^\p{L}\p{N}("“]*/u;

// Must be a heading (label alone, or followed by a separator), so sentences such as
// "Maintain internal notes in the CRM" are not matched.
const INTERNAL_HEADING =
  /^(internal\s+(?:remarks?|notes?|comments?)|(?:for\s+)?internal\s+use\s+only|(?:internal\s+)?recruiter\s+(?:notes?|remarks?|information|search\s+keywords?|(?:screening\s+)?inputs?)|recruitment\s+search\s+details|agency\s+screening\s+(?:notes?|inputs?)|vendor\s+(?:remarks?|notes?)|sourcing\s+(?:notes?|remarks?)|mandatory\s+(?:screening|shortlisting)\s+questions|(?:answer|response)\s+type|shortlisting\s+guidance)\s*(?:\([^)]{0,80}\)\s*)?[*_]*\s*(?:[:–—]|-\s|$)/i;

// Unambiguous wherever they appear, including when an upload has lost its line breaks.
const INTERNAL_PHRASES: RegExp[] = [
  /\binternal\s+remarks?\b/i,
  /\brecruiter\s+screening\s+inputs?\b/i,
  /\bvendors?\s+(?:cannot|can\s?not|can['’]t|should\s+not)\s+see\b/i,
  /\bnot\s+visible\s+to\s+(?:vendors?|candidates?)\b/i,
  /\bnot\s+be\s+included\s+in\s+candidate[-\s]facing\b/i,
  /\bdo\s+not\s+(?:share|disclose|reveal)\s+(?:this\s+|it\s+)?(?:to|with)\s+(?:the\s+)?candidates?\b/i,
  /\bdo\s+not\s+(?:share|disclose|reveal)\s+(?:the\s+)?client(?:['’]s)?\s+(?:name|identity)\b/i,
];

const QUOTED = '["“”][^"“”\\n]{1,60}["“”]';
const BOOLEAN_SEARCH: RegExp[] = [
  // "B2B Sales" OR "Inside Sales"
  new RegExp(`${QUOTED}\\s*\\)?\\s+(?:AND|OR|NOT)\\s+\\(?\\s*${QUOTED}`),
  // (Java OR Kotlin) AND (Spring OR Micronaut)
  /\([^()\n]{0,150}\sOR\s[^()\n]{0,150}\)\s+AND\s+\([^()\n]{0,150}\sOR\s[^()\n]{0,150}\)/,
];

// DENSi's client-code format, e.g. CLT-0005. Often pasted without filling the code field.
export const CLIENT_CODE = /(?<![\p{L}\p{N}])CLT[-–\s]?\d{3,6}(?!\p{N})/iu;

const WARNING_HEADINGS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /^prepared\s+by\s+\S/i, label: 'a "Prepared by" line' },
  { pattern: /^(?:spoc|contact\s+person)\b[^:\n]{0,20}:/i, label: 'a contact person line' },
  {
    pattern: /^(?:(?:vendor|agency)\s+)?(?:payout|commission)\b[^:\n]{0,20}:/i,
    label: 'a payout line',
  },
  {
    pattern:
      /^(?:boolean\s+(?:search(?:\s+strings?)?|strings?)|search\s+keywords)\s*(?:\([^)]{0,80}\)\s*)?[*_]*\s*(?::|$)/i,
    label: 'a sourcing keywords heading',
  },
  {
    pattern: /^(?:screening|shortlisting)\s+questions\s*(?:\([^)]{0,80}\)\s*)?[*_]*\s*(?:[:–—]|-\s|$)/i,
    label: 'a screening questions heading',
  },
];
const PHONE_NUMBER = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/;
const BRACKETED_CANDIDATE_HINT = /\[[^\]\n]{0,80}\bcandidates?\b[^\]\n]{0,80}\]/i;

const LEGAL_SUFFIX =
  /[\s,]+(?:private|pvt|limited|ltd|llp|llc|inc|plc|corp|corporation|co|company)\.?$/i;

// A client's "website" is sometimes a profile page; these hosts don't identify anyone.
const SHARED_HOSTS = /(?:^|\.)(?:linkedin|facebook|instagram|google|github|twitter|x)\.com$/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Matches `term` as whole words, allowing any run of whitespace between its words. */
export function wholeWords(term: string, flags = 'u'): RegExp {
  const body = term.trim().split(/\s+/).map(escapeRegExp).join('\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, flags);
}

/** The name as saved, plus the name without "Pvt Ltd", "LLP" and similar. */
export function nameVariants(name?: string | null): string[] {
  const full = (name ?? '').trim();
  let core = full;
  while (LEGAL_SUFFIX.test(core)) core = core.replace(LEGAL_SUFFIX, '').trim();
  return [...new Set([core, full])].filter((variant) => variant.length >= 3);
}

// First words too common to point at one company.
const GENERIC_FIRST_WORD =
  /^(?:the|new|first|next|one|all|india|indian|global|national|international|united|general|digital|smart|modern|advanced|data|cloud|tech|technology|software|sales|credit|finance|capital|health|human|talent|people|north|south|east|west|green|blue|great|prime)$/i;

/** The word people shorten a company name to: "Farrow" for "Farrow Technologies". */
export function shortName(name: string): string | null {
  const [first, ...rest] = name.split(/\s+/);
  if (rest.length === 0 || GENERIC_FIRST_WORD.test(first)) return null;
  const isAcronym = first.length === 3 && /^[A-Z][A-Za-z0-9]*[A-Z0-9][A-Za-z0-9]*$/.test(first);
  return first.length >= 4 || isAcronym ? first : null;
}

/**
 * Whether the short name is clearly used as a name. "Join Farrow" and "Farrow is hiring" are; a
 * word that only has a capital because it starts a line may be ordinary: "Beyond sales targets".
 */
function usesShortName(text: string, short: string): boolean {
  const words = [...new Set([short, short.toUpperCase()])].map(escapeRegExp).join('|');
  const name = `(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`;
  const midSentence = `(?<=[\\p{L}\\p{N},;&(/"“'’][ \\t]*)${name}`;
  const asSubject = `${name}(?=['’]s|\\s+(?:is|are|was|has|offers|provides|operates|builds|helps|serves|seeks|needs)\\s)`;
  return new RegExp(`${midSentence}|${asSubject}`, 'u').test(text);
}

/** Codes such as "FY24" or "2024" are too ordinary to search for safely. */
function isDistinctiveCode(code: string): boolean {
  const digits = code.replace(/\D/g, '').length;
  return code.length >= 5 && digits > 0 && (/\p{L}/u.test(code) || digits >= 6);
}

/** Saved companies that may be the one a hidden job forgot to link. */
function unlinkedCompanies(mandate: GuardedMandate): SavedCompany[] {
  return isEmployerHidden(mandate) && !mandate.clientCompany ? (mandate.savedCompanies ?? []) : [];
}

function internalCodes(mandate: GuardedMandate): string[] {
  return [
    mandate.internalRefCode,
    mandate.clientCompany?.internalCode,
    mandate.partnerAgency?.internalCode,
    ...unlinkedCompanies(mandate).map((company) => company.internalCode),
  ]
    .map((code) => (code ?? '').trim())
    .filter(isDistinctiveCode);
}

/** A hidden role's actual client: the one linked, or named in its JD. */
function hiddenClients(mandate: GuardedMandate): GuardedCompany[] {
  if (!isEmployerHidden(mandate)) return [];
  return [mandate.clientCompany, mandate.detectedEmployer].filter(
    (company): company is GuardedCompany => Boolean(company),
  );
}

/**
 * The companies a hidden role must not name: its client and, if none is linked, the org itself
 * and every saved client. Agencies are left out because the "Posted via" badge may name them.
 */
function hiddenCompanies(mandate: GuardedMandate): GuardedCompany[] {
  if (!isEmployerHidden(mandate)) return [];
  if (mandate.clientCompany) return hiddenClients(mandate);
  return [
    ...hiddenClients(mandate),
    ...(mandate.organization ? [mandate.organization] : []),
    ...unlinkedCompanies(mandate).filter((company) => company.kind !== 'PARTNER_AGENCY'),
  ];
}

export function websiteHost(website?: string | null): string | null {
  const value = (website ?? '').trim();
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    const host = url.hostname.replace(/^www\./i, '');
    return host.includes('.') && !SHARED_HOSTS.test(host) ? host : null;
  } catch {
    return null;
  }
}

function listText(value: unknown): string {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').join('\n')
    : '';
}

function publicFields(mandate: GuardedMandate): Array<[string, string]> {
  const hidden = isEmployerHidden(mandate);
  const fields: Array<[string, string | null | undefined]> = [
    ['Job title', mandate.title],
    ['Department', mandate.department],
    ['Location', mandate.location],
    ['Experience', mandate.requiredExperience],
    ['Education', mandate.educationRequirement],
    ['Skills', [listText(mandate.mandatorySkills), listText(mandate.preferredSkills)].join('\n')],
    ['Notice period', mandate.noticePeriodPref],
    ['Hiring timeline', mandate.expectedTimeline],
    ['Interview process', listText(mandate.interviewProcess)],
    ['Job description', mandate.description],
  ];
  // Hidden roles never show the team description (see `sanitizeMandateEmployer`).
  if (!hidden) {
    fields.push(['Team description', mandate.teamDescription]);
  }

  // The org's own profile is not per-job text, so it is only checked when this job changes it.
  const employer = resolvePublicEmployer(mandate as MandateEmployerLike);
  if (hidden || mandate.clientCompany || mandate.displayCompanyName) {
    fields.push(['Public company name', employer?.name]);
  }
  if (hidden || mandate.clientCompany || mandate.displayCompanyDescription) {
    fields.push(['Public company description', employer?.description]);
  }
  fields.push(['"Posted via" badge', employer?.postedVia]);

  return fields
    .map(([label, text]): [string, string] => [label, (text ?? '').trim()])
    .filter(([, text]) => text.length > 0);
}

function headings(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.replace(LINE_DECORATION, '').trim());
}

/** Fields so short that the hidden client's short name can't be an ordinary word there. */
const NAME_FIELDS = ['Job title', 'Public company name'];

function findBlockers(field: string, text: string, mandate: GuardedMandate): string[] {
  const found: string[] = [];

  const heading = headings(text)
    .map((line) => line.match(INTERNAL_HEADING)?.[1])
    .find(Boolean);
  const phrase = heading ?? INTERNAL_PHRASES.map((p) => text.match(p)?.[0]).find(Boolean);
  if (phrase) found.push(`contains an internal section or note ("${phrase}")`);

  if (BOOLEAN_SEARCH.some((pattern) => pattern.test(text))) {
    found.push('contains a Boolean search string');
  }

  const savedCode = internalCodes(mandate).find((code) => wholeWords(code, 'iu').test(text));
  const code = savedCode ?? text.match(CLIENT_CODE)?.[0];
  if (code) found.push(`contains the internal code "${code}"`);

  const digits = (text.match(/\+?\d[\d\s-]{8,}\d/g) ?? []).map((run) => run.replace(/\D/g, ''));
  for (const company of [
    mandate.clientCompany,
    mandate.partnerAgency,
    ...unlinkedCompanies(mandate),
  ]) {
    const name = (company?.contactName ?? '').trim();
    if (name.includes(' ') && wholeWords(name, 'iu').test(text)) {
      found.push(`names the internal contact "${name}"`);
    }
    const email = (company?.contactEmail ?? '').trim().toLowerCase();
    if (email && text.toLowerCase().includes(email)) {
      found.push(`contains the internal contact email "${email}"`);
    }
    const phone = (company?.contactPhone ?? '').replace(/\D/g, '').slice(-10);
    if (phone.length === 10 && digits.some((run) => run.includes(phone))) {
      found.push('contains the internal contact phone number');
    }
  }

  for (const hidden of hiddenCompanies(mandate)) {
    // Exact or upper case only: "Beyond Wealth" is the client, "beyond wealth" may not be.
    const name = nameVariants(hidden.name).find(
      (variant) =>
        wholeWords(variant).test(text) || wholeWords(variant.toUpperCase()).test(text),
    );
    const host = websiteHost(hidden.website);
    const [variant] = nameVariants(hidden.name);
    const short = hiddenClients(mandate).includes(hidden) && variant ? shortName(variant) : null;
    if (name) {
      found.push(`mentions "${name}", but this job hides the company name`);
    } else if (host && text.toLowerCase().includes(host.toLowerCase())) {
      found.push(`contains "${host}", but this job hides the company name`);
    } else if (
      short &&
      (NAME_FIELDS.includes(field)
        ? wholeWords(short, 'iu').test(text)
        : usesShortName(text, short))
    ) {
      found.push(`mentions "${short}", but this job hides "${variant}"`);
    }
  }

  return found;
}

function findWarnings(text: string, mandate: GuardedMandate): string[] {
  const found: string[] = [];
  const lines = headings(text);

  for (const { pattern, label } of WARNING_HEADINGS) {
    if (lines.some((line) => pattern.test(line))) found.push(`has ${label}`);
  }
  if (PHONE_NUMBER.test(text)) found.push('contains a phone number');
  const hint = text.match(BRACKETED_CANDIDATE_HINT)?.[0];
  if (hint) found.push(`contains a sourcing hint (${hint})`);

  for (const hidden of hiddenCompanies(mandate)) {
    const variant = nameVariants(hidden.name)[0];
    const short = variant && shortName(variant);
    if (variant && wholeWords(variant, 'iu').test(text)) {
      found.push(`may mention the hidden company "${variant}"`);
    } else if (
      short &&
      (wholeWords(short).test(text) || wholeWords(short.toUpperCase()).test(text))
    ) {
      found.push(`mentions "${short}", which may identify the hidden company "${variant}"`);
    }
  }

  return found;
}

export function checkPublicMandateContent(mandate: GuardedMandate): PublicContentReport {
  const report: PublicContentReport = { blockers: [], warnings: [] };

  for (const [field, text] of publicFields(mandate)) {
    const blockers = [...new Set(findBlockers(field, text, mandate))];
    for (const problem of blockers) {
      report.blockers.push({ field, message: `${field} ${problem}.` });
    }
    // A field that already has to be fixed doesn't need softer hints as well.
    if (blockers.length === 0) {
      for (const problem of new Set(findWarnings(text, mandate))) {
        report.warnings.push({ field, message: `${field} ${problem}.` });
      }
    }
  }

  if (isEmployerHidden(mandate) && !mandate.clientCompany) {
    report.warnings.push({
      field: 'Client',
      message: "No client linked. Confirm the text doesn't name an unnamed client.",
    });
  }

  return report;
}

/** Whether a public job link spells out an internal code or a hidden company's name. */
export function publicSlugRevealsInternalDetails(
  slug: string | null | undefined,
  mandate: GuardedMandate,
): boolean {
  if (!slug) return false;
  if (/(?:^|-)clt-?\d{3,6}(?=-|$)/i.test(slug)) return true;

  const shortNames = hiddenClients(mandate).map((client) => {
    const [variant] = nameVariants(client.name);
    return (variant && shortName(variant)) || '';
  });
  return [
    ...internalCodes(mandate),
    ...hiddenCompanies(mandate).flatMap((company) => nameVariants(company.name)),
    ...shortNames,
  ]
    .map((term) => term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
    .some((term) => term.length > 0 && `-${slug.toLowerCase()}-`.includes(`-${term}-`));
}
