export type SupportRole = "SUPPORT_REP" | "SUPPORT_ADMIN";

export interface SupportProfileLike {
  role?: string | null;
  supportRole?: string | null;
}

/** Resolves the effective support portal privilege (`SUPPORT_ADMIN` | `SUPPORT_REP`) from either `supportRole` or `role`. */
export function getEffectiveSupportRole(
  profile?: SupportProfileLike | null,
): SupportRole | null {
  if (!profile) return null;
  if (profile.supportRole === "SUPPORT_ADMIN" || profile.supportRole === "SUPPORT_REP") {
    return profile.supportRole;
  }
  if (profile.role === "SUPPORT_ADMIN" || profile.role === "SUPPORT_REP") {
    return profile.role;
  }
  return null;
}

export function isSupportAdminProfile(profile?: SupportProfileLike | null): boolean {
  return getEffectiveSupportRole(profile) === "SUPPORT_ADMIN";
}

export function isSupportStaffProfile(profile?: SupportProfileLike | null): boolean {
  return getEffectiveSupportRole(profile) !== null;
}
