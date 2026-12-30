import { BadRequestException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';

/**
 * Public-safe organization projection returned in mandate, candidate,
 * talent scout, consent, and public job board payloads.
 */
export const PUBLIC_ORG_SELECT = {
  id: true,
  name: true,
  industry: true,
  description: true,
  website: true,
  location: true,
  companySize: true,
} as const;

export interface PublicOrganizationSummary {
  id: string;
  name: string;
  industry?: string | null;
  description?: string | null;
  website?: string | null;
  location?: string | null;
  companySize?: string | null;
  isConfidential?: boolean;
  postedVia?: string | null;
}

/**
 * Public-safe employer resolution fields on Mandate.
 * Selected inside Prisma queries ONLY so `resolvePublicEmployer` can apply
 * client profile / confidentiality masking, then STRIPPED by `sanitizeMandateEmployer`
 * before any payload leaves the server.
 *
 * Internal-only fields (`internalRefCode`, `internalNotes`, `internalCode`,
 * `contactName`, `contactEmail`, `contactPhone`) must NEVER be included here.
 */
/**
 * Relation-only include counterpart of `MANDATE_PUBLIC_EMPLOYER_SELECT` for Prisma
 * queries that use `include` instead of `select` (scalar employer override columns
 * are automatically loaded by Prisma when using `include`).
 */
export const MANDATE_PUBLIC_EMPLOYER_INCLUDE = {
  organization: { select: PUBLIC_ORG_SELECT },
  clientCompany: { select: PUBLIC_ORG_SELECT },
  partnerAgency: { select: { name: true } },
} as const;

export const MANDATE_PUBLIC_EMPLOYER_SELECT = {
  hideClientIdentity: true,
  displayCompanyName: true,
  displayCompanyDescription: true,
  showPostedVia: true,
  ...MANDATE_PUBLIC_EMPLOYER_INCLUDE,
} as const;

/** Internal company-portal projection for Mandate client/agency relations. */
export const MANDATE_INTERNAL_EMPLOYER_INCLUDE = {
  organization: { select: { id: true, name: true, website: true } },
  clientCompany: {
    select: {
      id: true,
      kind: true,
      parentId: true,
      name: true,
      industry: true,
      description: true,
      website: true,
      location: true,
      companySize: true,
      internalCode: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      internalNotes: true,
      isActive: true,
    },
  },
  partnerAgency: {
    select: {
      id: true,
      kind: true,
      name: true,
      internalCode: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      isActive: true,
    },
  },
} as const;

/** Company roles that manage clients and agencies, and so may see their codes, contacts and notes. */
export const CLIENT_DETAIL_ROLES: Role[] = [Role.ADMIN, Role.HR, Role.HIRING_MANAGER];

export function canViewClientDetails(role?: string | null): boolean {
  return CLIENT_DETAIL_ROLES.includes(role as Role);
}

const CLIENT_DETAIL_KEYS = [
  'internalCode',
  'contactName',
  'contactEmail',
  'contactPhone',
  'internalNotes',
] as const;

function omitKeys<T extends object>(value: T, keys: readonly string[]): T {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  ) as T;
}

/**
 * Removes ref codes, internal notes and client/agency contacts from a company-portal mandate,
 * for roles that `canViewClientDetails` turns away. Client and agency names stay.
 */
export function stripClientDetails<T extends object>(mandate: T): T {
  const copy: Record<string, any> = omitKeys(mandate, ['internalRefCode', 'internalNotes']);
  for (const relation of ['clientCompany', 'partnerAgency']) {
    if (copy[relation]) copy[relation] = omitKeys(copy[relation], CLIENT_DETAIL_KEYS);
  }
  return copy as T;
}

const INTERNAL_EMPLOYER_MANDATE_KEYS = [
  // The posting account's ID: it would link a confidential role to the same poster's named roles.
  'orgId',
  'clientCompany',
  'partnerAgency',
  'clientCompanyId',
  'partnerAgencyId',
  'hideClientIdentity',
  'displayCompanyName',
  'displayCompanyDescription',
  'showPostedVia',
  'internalRefCode',
  'internalNotes',
  'hiringManagerWhatsappOptIn',
] as const;

/** Free-text fields that can identify the employer, so they are blanked on hidden mandates. */
const CONFIDENTIAL_MANDATE_KEYS = [
  'hiringManagerName',
  'hiringManagerTitle',
  'hiringManagerPhone',
  'teamDescription',
] as const;

export interface MandateEmployerLike {
  orgId?: string | null;
  clientCompanyId?: string | null;
  hideClientIdentity?: boolean | null;
  displayCompanyName?: string | null;
  displayCompanyDescription?: string | null;
  showPostedVia?: boolean | null;
  organization?: PublicOrganizationSummary | null;
  clientCompany?: PublicOrganizationSummary | null;
  partnerAgency?: { name?: string | null } | null;
}

/**
 * Whether candidates and scouts must not learn who the employer is.
 *
 * Fails closed: a linked client is only shown when `hideClientIdentity` is explicitly `false`,
 * so a query that forgets to load the flag masks the client instead of naming it.
 */
export function isEmployerHidden(mandate: {
  hideClientIdentity?: boolean | null;
  clientCompanyId?: string | null;
  clientCompany?: unknown;
}): boolean {
  if (mandate.clientCompany || mandate.clientCompanyId) {
    return mandate.hideClientIdentity !== false;
  }
  return Boolean(mandate.hideClientIdentity);
}

/**
 * Matches the employer name candidates and scouts are shown on a mandate. A hidden role only
 * matches its public label: matching the client or the posting account would give it away.
 */
export function shownEmployerMatches(query: string): Prisma.MandateWhereInput[] {
  const name = { contains: query, mode: 'insensitive' as const };
  const shownAsIs = { hideClientIdentity: false, displayCompanyName: null };
  return [
    { displayCompanyName: name },
    { ...shownAsIs, clientCompany: { name } },
    { ...shownAsIs, clientCompanyId: null, organization: { name } },
  ];
}

/**
 * Resolves the single public/candidate/scout/email-safe employer profile for a mandate.
 * - When the employer is hidden (see `isEmployerHidden`), masks real client/org identity,
 *   website, HQ, and size.
 * - When `clientCompany` is linked and not hidden, shows the client hiring company.
 * - Otherwise shows `mandate.organization`, the account that posted the role.
 * - A display name that replaces the real one also drops the details that would reveal it.
 */
export function resolvePublicEmployer(
  mandate: MandateEmployerLike | null | undefined,
): PublicOrganizationSummary | undefined {
  if (!mandate) return undefined;
  const org = mandate.organization ?? null;
  const client = mandate.clientCompany ?? null;
  const partnerName = mandate.partnerAgency?.name?.trim() || null;
  const postedVia = mandate.showPostedVia
    ? partnerName || org?.name?.trim() || null
    : null;
  const overrideName = mandate.displayCompanyName?.trim() || null;
  const overrideDesc = mandate.displayCompanyDescription?.trim() || null;

  if (isEmployerHidden(mandate)) {
    const orgIndustry = org?.industry?.trim() || null;
    const isStaffingAgency = orgIndustry?.toLowerCase() === 'recruiting & staffing';
    return {
      // No ID here: the poster's ID would link this role to their other, named roles.
      id: '',
      name: overrideName || 'Confidential Client',
      // Do not label a confidential client as "Recruiting & Staffing" when posted by an agency without a client record.
      industry: client?.industry ?? (isStaffingAgency ? null : orgIndustry),
      description: overrideDesc || null,
      website: null,
      location: null,
      companySize: null,
      isConfidential: true,
      ...(postedVia ? { postedVia } : {}),
    };
  }

  const employer = client ?? org;
  // Some callers load the employer without its name.
  if (overrideName && overrideName.toLowerCase() !== employer?.name?.trim().toLowerCase()) {
    return {
      id: '',
      name: overrideName,
      industry: employer?.industry ?? null,
      description: overrideDesc,
      website: null,
      location: null,
      companySize: null,
      ...(postedVia ? { postedVia } : {}),
    };
  }

  if (client) {
    return {
      id: client.id,
      name: overrideName || client.name,
      industry: client.industry ?? null,
      description: overrideDesc || client.description || null,
      website: client.website ?? null,
      location: client.location ?? null,
      companySize: client.companySize ?? null,
      ...(postedVia ? { postedVia } : {}),
    };
  }

  if (!org) {
    if (!postedVia) return undefined;
    return {
      id: mandate.orgId || '',
      name: 'Company',
      industry: null,
      description: overrideDesc || null,
      website: null,
      location: null,
      companySize: null,
      ...(postedVia ? { postedVia } : {}),
    };
  }

  return {
    id: org.id,
    name: overrideName || org.name,
    industry: org.industry ?? null,
    description: overrideDesc || org.description || null,
    website: org.website ?? null,
    location: org.location ?? null,
    companySize: org.companySize ?? null,
    ...(postedVia ? { postedVia } : {}),
  };
}

/**
 * Employer name for messages a candidate or scout reads about an application. Use this rather
 * than `organization.name`, which is the account that posted the job and may not be the employer.
 * The mandate must be loaded with `MANDATE_PUBLIC_EMPLOYER_SELECT`.
 */
export function publicApplicationEmployerName(
  application:
    | {
        mandate?: unknown;
        hiringPlan?: { organization?: { name?: string | null } | null } | null;
      }
    | null
    | undefined,
  fallback: string,
): string {
  return (
    resolvePublicEmployer(application?.mandate as MandateEmployerLike)?.name ||
    application?.hiringPlan?.organization?.name ||
    fallback
  );
}

/**
 * Replaces `mandate.organization` with `resolvePublicEmployer(mandate)` and strips
 * all raw client/agency/internal employer keys before returning a mandate externally.
 * When the client is hidden, hiring-manager and team details are blanked as well.
 */
export function sanitizeMandateEmployer<T extends MandateEmployerLike>(
  mandate: T,
): T {
  if (!mandate || typeof mandate !== 'object') return mandate;
  const resolved = resolvePublicEmployer(mandate);
  const copy: Record<string, any> = { ...mandate };
  if (isEmployerHidden(mandate)) {
    for (const key of CONFIDENTIAL_MANDATE_KEYS) {
      if (key in copy) copy[key] = null;
    }
  }
  for (const key of INTERNAL_EMPLOYER_MANDATE_KEYS) {
    if (key in copy) delete copy[key];
  }
  if (resolved !== undefined) {
    copy.organization = resolved;
  }
  return copy as T;
}

/**
 * Drops the posting account's ID from a row that is returned to a scout, for the same reason
 * `sanitizeMandateEmployer` drops it from mandates.
 */
export function omitOrgId<T extends object>(row: T): Omit<T, 'orgId'> {
  return omitKeys(row, ['orgId']);
}

/** Maps a list of mandates through `sanitizeMandateEmployer`. */
export function sanitizeMandateEmployerList<T extends MandateEmployerLike>(
  mandates: T[],
): T[] {
  return mandates.map((m) => sanitizeMandateEmployer(m));
}

/** Sanitizes a row that embeds a `mandate` object (e.g. referral, application, savedJob, participation). */
export function sanitizeNestedMandateEmployer<T extends { mandate?: any }>(
  row: T,
): T {
  if (!row || typeof row !== 'object' || !row.mandate) return row;
  return {
    ...row,
    mandate: sanitizeMandateEmployer(row.mandate),
  };
}

/** Projects only safe, non-sensitive organization profile fields. */
export function serializePublicOrganization(
  org: PublicOrganizationSummary | null | undefined,
): PublicOrganizationSummary | undefined {
  if (!org) return undefined;
  return {
    id: org.id,
    name: org.name,
    industry: org.industry ?? null,
    description: org.description ?? null,
    website: org.website ?? null,
    location: org.location ?? null,
    companySize: org.companySize ?? null,
  };
}

/** Trims an optional profile field; maps empty string to null so users can clear fields. */
export function trimNullableOrgField(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Validates and normalizes a company website URL.
 * Rejects non-HTTP(S) schemes (e.g. javascript:, data:) to prevent unsafe links.
 */
export function normalizeOrganizationWebsite(
  value: unknown,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException('Company website must be a valid URL.');
  }

  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/[\s<>"]/.test(trimmed)) {
    throw new BadRequestException('Company website contains invalid characters.');
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) {
    throw new BadRequestException(
      'Company website must start with https:// or http://.',
    );
  }

  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new BadRequestException(
      'Please enter a valid company website URL (e.g. https://acme.com).',
    );
  }

  if (
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
    !parsed.hostname ||
    !parsed.hostname.includes('.')
  ) {
    throw new BadRequestException(
      'Please enter a valid company website URL (e.g. https://acme.com).',
    );
  }

  return parsed.toString().replace(/\/+$/, parsed.pathname === '/' && !parsed.search && !parsed.hash ? '' : '/');
}
