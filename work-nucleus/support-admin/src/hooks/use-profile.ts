"use client";

import { useUser } from "@auth0/nextjs-auth0/client";
import { useCallback, useEffect, useState } from "react";

interface UserProfile {
  isProvisioned: boolean;
  id?: string;
  email: string;
  name?: string;
  role?: string;
  supportRole?: string | null;
  isPlatformOnly?: boolean;
  userType?: string;
  avatarUrl?: string;
  organization?: {
    id: string;
    name: string;
    industry?: string;
  };
}

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

export function useProfile() {
  const { user, isLoading: auth0Loading } = useUser();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchProfile = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const res = await fetch("/api/profile");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) {
        setError(data?.error || `Failed to verify profile (${res.status})`);
        setProfile(null);
      } else {
        setProfile(data);
      }
    } catch {
      setError("Unable to reach authentication service");
      setProfile(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (IS_MOCK) {
      fetch("/api/profile")
        .then(async (res) => {
          const data = await res.json().catch(() => null);
          if (!res.ok || !data || data?.error) {
            throw new Error("Failed to load mock profile");
          }
          return data;
        })
        .then((data) => setProfile(data))
        .catch(() => setProfile(null))
        .finally(() => setIsLoading(false));
      return;
    }

    if (auth0Loading) {
      return;
    }

    if (!user) {
      setIsLoading(false);
      return;
    }

    void fetchProfile();
  }, [user, auth0Loading, fetchProfile]);

  return {
    profile,
    error,
    refreshProfile: fetchProfile,
    isLoading: IS_MOCK ? isLoading : auth0Loading || isLoading,
    user: IS_MOCK ? ({ email: "support@questedge.com", name: "Support Admin" } as typeof user) : user,
  };
}
