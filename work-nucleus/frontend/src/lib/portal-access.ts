export type SupportPortalRole = "SUPPORT_ADMIN" | "SUPPORT_REP";

export interface PortalAccessProfile {
  isProvisioned?: boolean;
  userType?: string;
  role?: string;
  supportRole?: string | null;
  isPlatformOnly?: boolean;
  organization?: { name?: string | null } | null;
}

export const SUPPORT_ADMIN_URL =
  process.env.NEXT_PUBLIC_SUPPORT_ADMIN_URL || "https://admin.questedge.in";

/** Resolves any Support Admin / Support Rep privilege assigned to this account. */
export function getSupportPortalRole(
  profile?: PortalAccessProfile | null,
): SupportPortalRole | null {
  if (!profile) return null;
  if (profile.supportRole === "SUPPORT_ADMIN" || profile.supportRole === "SUPPORT_REP") {
    return profile.supportRole;
  }
  if (profile.role === "SUPPORT_ADMIN" || profile.role === "SUPPORT_REP") {
    return profile.role;
  }
  if (profile.userType === "PLATFORM_ADMIN") {
    return "SUPPORT_ADMIN";
  }
  return null;
}

/**
 * True only for dedicated QuestEdge Platform Support staff accounts that do not belong
 * to a Company, Talent Scout, or Candidate workspace.
 */
export function isPurePlatformAccount(profile?: PortalAccessProfile | null): boolean {
  if (!profile || profile.isProvisioned === false) return false;
  if (profile.userType === "RECRUITER" || profile.userType === "CANDIDATE") {
    return false;
  }
  const hasSupport = getSupportPortalRole(profile) !== null;
  if (!hasSupport) return false;
  return (
    profile.userType === "PLATFORM_ADMIN" ||
    Boolean(profile.isPlatformOnly) ||
    profile.organization?.name === "QuestEdge Platform"
  );
}
