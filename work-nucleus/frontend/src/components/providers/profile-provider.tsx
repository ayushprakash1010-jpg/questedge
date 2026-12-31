"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useUser } from "@auth0/nextjs-auth0/client";
import { readResponseError } from "@/lib/api";
import {
  emptyProfile,
  isProfileStale,
  profileFor,
  resolveSessionUser,
  withLoadedProfile,
  withProfileError,
  type ProfileState,
  type UserProfile,
} from "@/lib/profile-state";
import { sendRequest } from "@/lib/request";

type SessionUser = NonNullable<ReturnType<typeof useUser>["user"]>;

interface ProfileContextValue {
  profile: UserProfile | null;
  error: string | null;
  /** True only until the first load ends. Later loads happen in the background. */
  isLoading: boolean;
  user: SessionUser | null;
  /** The sign-in check failed before anyone was found to be signed in. */
  isSessionUnknown: boolean;
  recheckSession: () => void;
  /** Loads the profile again, for example after saving a change to it. */
  refreshProfile: () => Promise<void>;
  /** Loads the profile unless a recent one is here already. */
  ensureProfile: () => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";
const MOCK_USER = { sub: "mock", email: "admin@acme.com", name: "Priya Sharma" } as SessionUser;

function fetchProfile(): Promise<UserProfile> {
  return sendRequest(
    "/api/profile",
    { cache: "no-store" },
    async (res) => {
      if (!res.ok) throw new Error(await readResponseError(res, "Failed to load your profile"));
      return res.json();
    },
    // Our own route answers with an error of its own when it cannot reach the server.
    { shouldRetry: (res) => res.status >= 500 },
  );
}

/**
 * Holds the signed-in person's profile for the whole site, so a page loads it once however many of
 * its parts need it. Nothing is loaded until a component calls `useProfile`.
 */
export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const auth = useUser();
  const lastUserRef = useRef<SessionUser | null>(null);
  const user = IS_MOCK
    ? MOCK_USER
    : resolveSessionUser<SessionUser>(lastUserRef.current, auth);
  const owner = user?.sub ?? null;
  const isSessionLoading = !IS_MOCK && auth.isLoading && !user;

  const [stored, setStored] = useState(() => emptyProfile(null));
  const state = profileFor(stored, owner);

  const ownerRef = useRef(owner);
  const stateRef = useRef(state);
  const isWantedRef = useRef(false);
  const latestRequestRef = useRef(0);
  const isRequestOpenRef = useRef(false);
  const invalidateRef = useRef(auth.invalidate);

  const refreshProfile = useCallback(async () => {
    const requestOwner = ownerRef.current;
    if (!requestOwner) return;
    const request = ++latestRequestRef.current;
    isRequestOpenRef.current = true;

    let update: (current: ProfileState) => ProfileState;
    try {
      const profile = await fetchProfile();
      update = (current) => withLoadedProfile(current, profile, Date.now());
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load your profile";
      update = (current) => withProfileError(current, message);
    }

    // A newer load has started, or someone else has signed in since.
    if (request !== latestRequestRef.current) return;
    isRequestOpenRef.current = false;
    setStored((current) => update(profileFor(current, requestOwner)));
  }, []);

  const ensureProfile = useCallback(() => {
    isWantedRef.current = true;
    if (isRequestOpenRef.current || !isProfileStale(stateRef.current, Date.now())) return;
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    lastUserRef.current = user;
    stateRef.current = state;
    invalidateRef.current = auth.invalidate;
  });

  useEffect(() => {
    if (ownerRef.current !== owner) {
      ownerRef.current = owner;
      latestRequestRef.current += 1;
      isRequestOpenRef.current = false;
    }
    if (owner && isWantedRef.current) ensureProfile();
  }, [owner, ensureProfile]);

  const recheckSession = useCallback(() => void invalidateRef.current(), []);

  const isSessionUnknown = !user && Boolean(auth.error);
  const isLoading = isSessionLoading || (Boolean(owner) && !state.isSettled);
  const value = useMemo<ProfileContextValue>(
    () => ({
      profile: state.profile,
      error: state.error,
      isLoading,
      user,
      isSessionUnknown,
      recheckSession,
      refreshProfile,
      ensureProfile,
    }),
    [
      state.profile,
      state.error,
      isLoading,
      user,
      isSessionUnknown,
      recheckSession,
      refreshProfile,
      ensureProfile,
    ],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfileContext(): ProfileContextValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("useProfile needs a ProfileProvider above it");
  return value;
}
