import type { EmployerRecord } from "@/hooks/use-client-companies";

/**
 * What an uploaded JD says about the employer. Only a suggestion: it is kept apart from the form,
 * so it is never autosaved or sent with the mandate until the user confirms it.
 */
export interface EmployerHints {
  employerName: string;
  employerWebsite: string;
  employerLocation: string;
  employerDescription: string;
  internalRefCode: string;
  isConfidential: boolean;
}

/** How the detected employer relates to the clients that are already saved. */
export type EmployerMatch =
  /** The JD doesn't say who the employer is. */
  | { type: "none" }
  /** The account itself or one of its agencies, so there is no client to suggest. */
  | { type: "own" }
  /** The client that is already chosen for this mandate. */
  | { type: "linked" }
  | { type: "exact"; client: EmployerRecord }
  /** Several active clients fit. The user has to pick. */
  | { type: "ambiguous"; clients: EmployerRecord[] }
  | { type: "inactive"; client: EmployerRecord }
  | { type: "new" };

/** Reads the hints from a generate response. A backend without them gives empty hints. */
export function readEmployerHints(data: any): EmployerHints {
  const text = (value: unknown, maxLength: number) =>
    typeof value === "string" ? value.trim().slice(0, maxLength) : "";
  return {
    employerName: text(data?.employerName, 160),
    employerWebsite: text(data?.employerWebsite, 300),
    employerLocation: text(data?.employerLocation, 160),
    employerDescription: text(data?.employerDescription, 4_000),
    internalRefCode: text(data?.internalRefCode, 80),
    isConfidential: data?.isConfidential === true,
  };
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[\s.,;:!?'’‘"“”()[\]{}/\\|*_–—-]+/g, " ")
    .trim();

/** The same company however it is typed: "Acme Labs Pvt. Ltd." and "ACME LABS" are equal. */
function normalizeName(name?: string | null): string {
  return words(name ?? "").replace(
    /(?: (?:private|pvt|limited|ltd|llp|llc|inc|plc|corp|corporation|co|company))+$/,
    "",
  );
}

/** Whether two saved names are one company typed differently. The API's check is the final one. */
export function isSameCompanyName(a?: string | null, b?: string | null): boolean {
  const key = (name?: string | null) => normalizeName(name).replace(/ /g, "");
  return key(a) !== "" && key(a) === key(b);
}

// Profile pages on these hosts don't identify a company.
const SHARED_HOSTS = /(?:^|\.)(?:linkedin|facebook|instagram|google|github|twitter|x)\.com$/;

function websiteHost(website?: string | null): string {
  const value = (website ?? "").trim().toLowerCase();
  const host = value.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#:\s]/)[0];
  return host.includes(".") && !SHARED_HOSTS.test(host) ? host : "";
}

/**
 * Finds the detected employer among the saved companies. Names have to be equal, never just
 * similar, and only active clients can be suggested.
 */
export function matchEmployer(
  hints: EmployerHints,
  records: EmployerRecord[],
  current: {
    clientCompanyId: string;
    organization?: { name?: string | null; website?: string | null } | null;
  },
): EmployerMatch {
  const name = normalizeName(hints.employerName);
  const host = websiteHost(hints.employerWebsite);
  if (!name && !host) return { type: "none" };

  const hasName = (company?: { name?: string | null } | null) =>
    Boolean(name) && normalizeName(company?.name) === name;
  const hasHost = (company?: { website?: string | null } | null) =>
    Boolean(host) && websiteHost(company?.website) === host;

  const clients = records.filter((record) => record.kind === "CLIENT_COMPANY");
  const active = clients.filter((client) => client.isActive !== false);
  const sameHost = active.filter(hasHost);
  // One client per website is a match. A website that several share says nothing.
  const matches = active.filter(
    (client) => hasName(client) || (sameHost.length === 1 && client === sameHost[0]),
  );

  const linked = clients.find((client) => client.id === current.clientCompanyId);
  if (linked && (matches.includes(linked) || hasName(linked))) return { type: "linked" };
  if (matches.length === 1) return { type: "exact", client: matches[0] };
  if (matches.length > 1) return { type: "ambiguous", clients: matches };

  const inactive = clients.find(hasName);
  if (inactive) return { type: "inactive", client: inactive };

  const own = [
    current.organization,
    ...records.filter((record) => record.kind === "PARTNER_AGENCY"),
  ];
  if (own.some((company) => hasName(company) || (!name && hasHost(company)))) {
    return { type: "own" };
  }
  return name ? { type: "new" } : { type: "none" };
}

/** Whether any of the texts names the detected employer or its website. */
export function mentionsEmployer(texts: string[], hints: EmployerHints): boolean {
  const name = normalizeName(hints.employerName);
  const host = websiteHost(hints.employerWebsite);
  return texts.some(
    (text) =>
      (name !== "" && ` ${words(text)} `.includes(` ${name} `)) ||
      (host !== "" && text.toLowerCase().includes(host)),
  );
}
