import { createHash } from 'crypto';
import { isDeliverableEmail } from '../modules/email/brevo-transport.util';

/**
 * An account's `email` is how scouts' referrals, guest applications and later sign-ins find it, so
 * it may only hold an address that Auth0 has confirmed. Until then the account keeps a placeholder
 * there, and what the person typed goes in `unverifiedEmail`, which is only for contacting them.
 */
export function isPlaceholderEmail(email?: string | null): boolean {
  const value = email?.toLowerCase() ?? '';
  return value.includes('@placeholder.com') || value.endsWith('@questedge.user');
}

export function hashEmail(email: string): string {
  return createHash('sha256').update(email).digest('hex');
}

/**
 * A `where` filter for this exact address, ignoring upper and lower case. Use it for every lookup
 * by email. Prisma turns a case-insensitive `equals` into ILIKE, which reads `_` and `%` as
 * wildcards, and addresses may contain both. It compares `in` with LOWER(...) instead.
 */
export function sameEmail(email: string) {
  return { in: [email], mode: 'insensitive' as const };
}

/**
 * Whether an account may see scouts' referrals and its own consent, offer, joining and
 * background-check links. They are matched by email, so the email has to be proven first. The demo
 * account only holds made-up records.
 */
export function canOpenPrivateLinks(user?: {
  emailVerified?: boolean;
  isDemoAccount?: boolean;
} | null): boolean {
  return user?.emailVerified === true || user?.isDemoAccount === true;
}

/** The email fields to save for a new account, or for one that still has a placeholder. */
export function accountEmailFields(
  placeholder: string,
  typedEmail: string | null | undefined,
  isVerified: boolean,
): { email: string; unverifiedEmail: string | null } {
  const typed = typedEmail?.trim().toLowerCase();
  if (!typed || isPlaceholderEmail(typed)) {
    return { email: placeholder, unverifiedEmail: null };
  }
  return isVerified
    ? { email: typed, unverifiedEmail: null }
    : { email: placeholder, unverifiedEmail: typed };
}

/**
 * Where to reach the person, confirmed or not. Never send anything here that only the owner of the
 * address may open, such as a consent or offer link, and never look anyone up by it.
 */
export function contactEmail(account?: {
  email?: string | null;
  unverifiedEmail?: string | null;
} | null): string | undefined {
  return [account?.email, account?.unverifiedEmail]
    .find((email) => isDeliverableEmail(email))
    ?.trim();
}
