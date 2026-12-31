"use client";

import { useEffect } from "react";
import { useProfileContext } from "@/components/providers/profile-provider";

export type { UserProfile } from "@/lib/profile-state";

/**
 * The signed-in person and their profile, shared by the whole site. While a page is open, both
 * survive a failed refresh.
 */
export function useProfile() {
  const { ensureProfile, ...value } = useProfileContext();

  useEffect(ensureProfile, [ensureProfile]);

  return value;
}
