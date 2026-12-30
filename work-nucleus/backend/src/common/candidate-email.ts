import { isDeliverableEmail } from '../modules/email/brevo-transport.util';

/** Select these on an application to use `candidateContactEmail`. */
export const CANDIDATE_CONTACT_SELECT = {
  candidate: { select: { name: true, email: true } },
  candidateProfile: { select: { email: true } },
} as const;

/**
 * Where to send something only the candidate may receive, such as a signing code or a private
 * link. Their own account's address comes first, because company staff can't edit that one.
 */
export function candidateContactEmail(application?: {
  candidate?: { email?: string | null } | null;
  candidateProfile?: { email?: string | null } | null;
} | null): string | undefined {
  return [application?.candidateProfile?.email, application?.candidate?.email]
    .find((email) => isDeliverableEmail(email))
    ?.trim();
}
