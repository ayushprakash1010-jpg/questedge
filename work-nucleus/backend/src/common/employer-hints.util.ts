import {
  CLIENT_CODE,
  nameVariants,
  shortName,
  websiteHost,
  wholeWords,
} from './public-content-guard';

/**
 * What a JD says about the company that is hiring. These are suggestions for the company user to
 * confirm: they are never mandate fields, and a field that isn't stated is "".
 */
export interface EmployerHints {
  employerName: string;
  employerWebsite: string;
  employerLocation: string;
  employerDescription: string;
  internalRefCode: string;
  /** The JD describes the employer without naming it, or asks for the name to be kept back. */
  isConfidential: boolean;
}

/** Labels a JD puts in front of the employer's name, e.g. "Client: Acme Labs". */
const NAME_LABEL =
  /^[^\p{L}\p{N}]*(?:(?:hiring\s+)?company|client|employer|organi[sz]ation)(?:\s+name)?\s*[:–—]\s*(\S.*)$/iu;
// PDFs often lose the colon: "Company Acme Labs". "Company Secretary" is a job title.
const UNPUNCTUATED_NAME =
  /^Company\s+(?!(?:About|Background|Benefits|Culture|Description|Details|Industry|Information|Introduction|Name|Overview|Policy|Profile|Secretar(?:y|ial)|Size|Summary|Type|Values|Vision|Website)\b)((?:[A-Z][\p{L}\p{N}&.'’-]*\s*){1,5})$/u;
const WEBSITE_LINE =
  /^(?:(?:company\s+)?website\s*[:–—-]?\s*)?((?:https?:\/\/|www\.)[^\s,;]+)$/i;
const REF_CODE_LABEL =
  /\b(?:(?:job|client|position|mandate)\s+(?:id|code|no|number|ref)|(?:req(?:uisition)?|ref(?:erence)?)\.?(?:\s*(?:id|code|no|number))?)\.?\s*[:#]\s*(?=[A-Z/_-]*\d)([A-Z0-9][A-Z0-9/_-]{2,39})\b/i;

const NOT_A_NAME =
  /\b(?:confidential|undisclosed|unnamed|not\s+(?:disclosed|specified|mentioned|named)|our\s+client|n\/a)\b/i;
// "a leading bank", "The organisation", but not "The Farrow Group".
const DESCRIPTION_NOT_NAME = /^(?:[Aa]n?|[Tt]he|[Oo]ur|[Tt]his)\s+\p{Ll}/u;

const NAME_WITHHELD =
  /\bconfidential\s+(?:client|company|employer|organi[sz]ation|search|hiring)\b|\b(?:client|company|employer)(?:['’]s)?\s+(?:name|identity)\s+(?:is\s+|will\s+be\s+)?(?:confidential|undisclosed|withheld|not\s+disclosed)\b|\b(?:client|company|employer)\s*[:–—]\s*(?:confidential|undisclosed)\b/i;
const UNNAMED_EMPLOYER =
  /\bour\s+client\s*(?:,|is\b|has\b|operates\b)|\b(?:the|this)\s+(?:organi[sz]ation|company|client)\s+(?:is|provides|operates|offers)\b|\b(?:an?|one\s+of\s+(?:the|india['’]s))\s+(?:[\w-]+\s+){0,3}?(?:leading|reputed|renowned|fast[-\s]growing|well[-\s]known|global)\s+(?:[\w&/-]+\s+){0,6}?(?:company|organi[sz]ation|firm|bank|player|provider|manufacturer|brand|group|start-?up|conglomerate|NBFC|MNC)\b/i;

const COMPANY_OVERVIEW =
  /\b(?:is|are)\s+(?:an?|the|one\s+of)\s+(?:[\w&/-]+[\s,]+){0,8}?(?:company|organi[sz]ation|firm|start-?up|provider|player|bank|group|platform|manufacturer|joint\s+venture)\b|\b(?:founded|established|headquartered|incorporated)\s+(?:in|at)\b/i;
const ABOUT_THE_TEAM = /\b(?:team|squad|pod|reports?|reporting)\b/i;

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength) : '';
}

/** Whether the JD itself says this. An AI can recognise, and name, a company from its description. */
function isStated(term: string, source: string): boolean {
  return term !== '' && wholeWords(term, 'iu').test(source);
}

function readName(value: unknown, source: string): string {
  const name = cleanText(value, 160)
    .replace(/\s*[|(–—].*$|\s-\s.*$/, '')
    .replace(/^["'“”‘’]+|["'“”‘’,;:]+$/g, '');
  const [core] = nameVariants(name);
  const isName =
    name.length >= 2 &&
    /\p{L}/u.test(name) &&
    !NOT_A_NAME.test(name) &&
    !DESCRIPTION_NOT_NAME.test(name);
  if (!isName) return '';
  if (isStated(core ?? name, source)) return name;
  // The AI may complete a name it knows: "Farrow Technologies" for a JD that only says "Farrow".
  const short = core ? shortName(core) : null;
  return short && wholeWords(short).test(source) ? short : '';
}

function readWebsite(value: unknown, source: string): string {
  const website = cleanText(value, 300);
  const host = websiteHost(website);
  return host && source.toLowerCase().includes(host.toLowerCase()) ? website : '';
}

/** Checks what the AI found against the JD, or reads what it can without AI. */
export function readEmployerHints(
  source: string,
  answer: Record<string, unknown> = {},
): EmployerHints {
  const lines = source.split(/\r?\n/).map((line) => line.trim());
  const find = (pattern: RegExp) => lines.map((line) => line.match(pattern)?.[1]).find(Boolean);

  const employerName =
    readName(answer.employerName, source) ||
    readName(find(NAME_LABEL) ?? find(UNPUNCTUATED_NAME), source);
  const employerWebsite =
    readWebsite(answer.employerWebsite, source) || readWebsite(find(WEBSITE_LINE), source);

  const location = cleanText(answer.employerLocation, 160);
  const statedCode = cleanText(answer.internalRefCode, 40);
  const code = isStated(statedCode, source)
    ? statedCode
    : (find(REF_CODE_LABEL) ?? source.match(CLIENT_CODE)?.[0] ?? '');

  return {
    employerName,
    employerWebsite,
    employerLocation:
      employerName && isStated(location.split(',')[0].trim(), source) ? location : '',
    employerDescription: employerName ? cleanText(answer.employerDescription, 1_500) : '',
    internalRefCode: /\d/.test(code) && !/\s\S+\s/.test(code) ? code : '',
    // Either signal is enough: hiding a name that could be shown is easy to undo, a leak is not.
    isConfidential:
      answer.isConfidential === true ||
      NAME_WITHHELD.test(source) ||
      (!employerName && UNNAMED_EMPLOYER.test(source)),
  };
}

interface NamedCompany {
  employerName?: unknown;
  employerWebsite?: unknown;
}

/** Everything that spells out a company. The short name is "Acme" for "Acme Labs". */
function employerPatterns(employers: NamedCompany[], withShortNames: boolean): RegExp[] {
  const hosts = employers
    .map((employer) => websiteHost(cleanText(employer.employerWebsite, 300)))
    .filter((host): host is string => Boolean(host))
    .map((host) => host.replace(/\./g, '\\.'))
    .map((host) => new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?${host}\\S*`, 'giu'));

  const names = employers.flatMap(({ employerName }) => {
    const name = cleanText(employerName, 160);
    if (name.length === 2) return [name];
    const variants = nameVariants(name);
    const short = withShortNames && variants[0] ? shortName(variants[0]) : null;
    return [...variants, ...variants.map((variant) => variant.replace(/\s+/g, '')), short ?? ''];
  });
  return [
    ...hosts,
    ...names
      .filter(Boolean)
      .sort((a, b) => b.length - a.length) // so "Acme Labs" isn't left as "Labs"
      // "EY" is a name, "ey" isn't.
      .map((name) => new RegExp(`${wholeWords(name).source}(?:['’]s)?`, name.length === 2 ? 'gu' : 'giu')),
  ];
}

/** Short labels, where the rest is still useful without the name. */
const LABEL_FIELDS = ['title', 'location'];

/**
 * Takes the employer's name and website out of the fields the form fills in by itself. A hidden
 * role gives nothing away: every field is checked, and for the short name too. Otherwise only the
 * fields where a company name is always out of place are.
 *
 * Pass the AI's own answer too: a name the JD doesn't state is no hint, but may be in its title.
 */
export function withoutEmployer<T extends Record<string, unknown>>(
  fields: T,
  employers: NamedCompany[],
  isHidden: boolean,
): T {
  const patterns = employerPatterns(employers, isHidden);
  const remove = (text: string) => patterns.reduce((left, p) => left.replace(p, ''), text);
  const isClean = (value: unknown) => typeof value !== 'string' || remove(value) === value;
  const clean = (key: string, value: unknown) => {
    if (!isHidden && key !== 'teamDescription' && !LABEL_FIELDS.includes(key)) return value;
    if (Array.isArray(value)) return value.filter(isClean);
    if (isClean(value)) return value;
    if (key === 'description') {
      return (value as string)
        .split('\n')
        .filter((line) => !line.trim() || isClean(line) || /[.!?]\s/.test(line))
        .map((line) => line.split(/(?<=[.!?])\s+/).filter(isClean).join(' '))
        .join('\n');
    }
    if (!LABEL_FIELDS.includes(key)) return '';
    return remove(value as string)
      .replace(/\(\s*\)|\[\s*\]/g, '')
      .replace(/([|,–—-])(?:\s*[|,–—-])+/g, '$1')
      .replace(/\s+(?:at|for|with|@)\s*$/i, '')
      .replace(/^[\s|,:–—-]+|[\s|,:–—-]+$/g, '')
      .replace(/\s+/g, ' ');
  };
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, clean(key, value)]),
  ) as T;
}

/** Whether "team" text is really the company overview, which can identify a hidden employer. */
export function isCompanyOverview(text: unknown, employerDescription: string): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  const sameText = cleanText(text, 5_000).toLowerCase() === employerDescription.toLowerCase();
  return sameText || (COMPANY_OVERVIEW.test(text) && !ABOUT_THE_TEAM.test(text));
}
