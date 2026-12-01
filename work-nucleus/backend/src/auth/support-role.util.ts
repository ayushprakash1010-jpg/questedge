import { Role } from '@prisma/client';

/** Returns true when the given role grants Support Admin or Support Rep access. */
export function isPlatformSupportRole(role?: unknown): role is Role {
  return role === Role.SUPPORT_ADMIN || role === Role.SUPPORT_REP;
}

/**
 * Resolves the effective platform support role from a user/session object.
 * Prefers the decoupled `supportRole` field and falls back to `role` for
 * dedicated platform-only accounts (SUPPORT_ADMIN / SUPPORT_REP).
 */
export function getEffectiveSupportRole(
  user?: { supportRole?: Role | string | null; role?: Role | string | null } | null,
): Role | null {
  if (!user) return null;
  if (isPlatformSupportRole(user.supportRole)) {
    return user.supportRole;
  }
  if (isPlatformSupportRole(user.role)) {
    return user.role;
  }
  return null;
}

/** Returns true when caller holds SUPPORT_ADMIN privileges via either supportRole or role. */
export function hasSupportAdminPrivilege(
  user?: { supportRole?: Role | string | null; role?: Role | string | null } | null,
): boolean {
  return getEffectiveSupportRole(user) === Role.SUPPORT_ADMIN;
}

/** Returns true when caller holds SUPPORT_ADMIN or SUPPORT_REP privileges. */
export function hasSupportStaffPrivilege(
  user?: { supportRole?: Role | string | null; role?: Role | string | null } | null,
): boolean {
  return getEffectiveSupportRole(user) !== null;
}

/**
 * Resolves the `users.id` foreign key to store in support audit logs, tickets, and sessions.
 * For dual-role Recruiter/Candidate accounts, `supportUserId` points to their companion
 * platform `User` record while `id` stays their RecruiterProfile/CandidateProfile ID.
 */
export function getSupportActorId(
  user?: { supportUserId?: string | null; id?: string | null } | null,
): string | undefined {
  return user?.supportUserId || user?.id || undefined;
}

/** Resolves the organization ID associated with the caller's support User row. */
export function getSupportActorOrgId(
  user?: { supportOrgId?: string | null; orgId?: string | null } | null,
): string | undefined {
  return user?.supportOrgId || user?.orgId || undefined;
}
