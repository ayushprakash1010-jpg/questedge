"use client";

import { useUser } from "@auth0/nextjs-auth0/client";
import { useEffect, useState, useCallback } from "react";
import { extractApiErrorMessage } from "@/lib/api";

export interface UserProfile {
  isProvisioned: boolean;
  userType?: "COMPANY_USER" | "COMPANY_ADMIN" | "PLATFORM_ADMIN" | "RECRUITER" | "CANDIDATE";
  id?: string;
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
      const res = await fetch(`/api/profile?t=${Date.now()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) {
        setError(extractApiErrorMessage(data, "Failed to fetch profile"));
        setProfile(null);
      } else {
        setProfile(data);
      }
    } catch (err: any) {
      setError(err?.message || "Network error fetching profile");
      setProfile(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // In mock mode (development only), fetch mock profile directly
    if (IS_MOCK) {
      fetch("/api/profile")
        .then(async (res) => {
          if (!res.ok) throw new Error("Failed to fetch mock profile");
          return res.json();
        })
        .then((data) => setProfile(data))
        .catch(() => setProfile(null))
        .finally(() => setIsLoading(false));
      return;
    }

    // Still waiting for Auth0 session — keep isLoading true, do not prematurely mark done
    if (auth0Loading) {
      return;
    }

    // Auth0 finished and there is no logged-in user
    if (!user) {
      setIsLoading(false);
      return;
    }

    fetchProfile();
  }, [user, auth0Loading, fetchProfile]);

  return {
    profile,
    error,
    isLoading: IS_MOCK ? isLoading : auth0Loading || isLoading,
    user: IS_MOCK ? ({ email: "admin@acme.com", name: "Priya Sharma" } as typeof user) : user,
    refreshProfile: fetchProfile,
  };
}
