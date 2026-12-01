import { BadRequestException } from '@nestjs/common';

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
