export interface UserProfile {
  isProvisioned: boolean;
  userType?: "COMPANY_USER" | "COMPANY_ADMIN" | "PLATFORM_ADMIN" | "RECRUITER" | "CANDIDATE";
  id?: string;
  managerId?: string;
  email: string;
  name?: string;
  role?: string;
  supportRole?: "SUPPORT_ADMIN" | "SUPPORT_REP" | null;
  supportUserId?: string;
  isPlatformOnly?: boolean;
  avatarUrl?: string;
  organization?: {
    id: string;
    name: string;
    industry?: string | null;
    description?: string | null;
    website?: string | null;
    location?: string | null;
    companySize?: string | null;
  };
  phone?: string;
  headline?: string;
  currentDesignation?: string;
  skills?: any[];
  workModel?: string;
  isProfileComplete?: boolean;
  specializations?: string[];
  experienceYears?: number;
  linkedinUrl?: string;
  isVerified?: boolean;
  isActive?: boolean;
  isDemoAccount?: boolean;
}

/** A profile older than this is loaded again, in the background, when the next page opens. */
export const PROFILE_STALE_AFTER_MS = 60_000;

export interface ProfileState {
  /** Whose profile this is. It is never shown to anyone else who signs in on the same browser. */
  owner: string | null;
  profile: UserProfile | null;
  /** Why the latest load failed. The profile from before the failure stays available. */
  error: string | null;
  /** True once the first load has ended, whichever way it went. */
  isSettled: boolean;
  loadedAt: number;
}

export function emptyProfile(owner: string | null): ProfileState {
  return { owner, profile: null, error: null, isSettled: false, loadedAt: 0 };
}

export function profileFor(state: ProfileState, owner: string | null): ProfileState {
  return state.owner === owner ? state : emptyProfile(owner);
}

export function withLoadedProfile(
  state: ProfileState,
  profile: UserProfile,
  now: number,
): ProfileState {
  // Keep the same object when nothing changed, so open forms don't re-run their effects.
  const isSame = JSON.stringify(state.profile) === JSON.stringify(profile);
  return {
    ...state,
    profile: isSame ? state.profile : profile,
    error: null,
    isSettled: true,
    loadedAt: now,
  };
}

export function withProfileError(state: ProfileState, error: string): ProfileState {
  return { ...state, error, isSettled: true };
}

export function isProfileStale(state: ProfileState, now: number): boolean {
  return now - state.loadedAt > PROFILE_STALE_AFTER_MS;
}

interface SessionCheck<User> {
  user?: User | null;
  isLoading: boolean;
  error?: unknown;
}

/**
 * Who is signed in, after the latest check with our server. The check runs again whenever the tab
 * gets focus. If it fails, for example because the network dropped, the person is still signed in:
 * only an answer that nobody is signed in ends the session.
 */
export function resolveSessionUser<User>(
  lastUser: User | null,
  check: SessionCheck<User>,
): User | null {
  if (check.user) return check.user;
  return check.error || check.isLoading ? lastUser : null;
}
