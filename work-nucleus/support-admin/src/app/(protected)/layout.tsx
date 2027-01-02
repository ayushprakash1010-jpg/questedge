"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { SupportSidebar } from "@/components/support-sidebar";
import { SupportTopBar } from "@/components/support-top-bar";
import { useProfile } from "@/hooks/use-profile";
import { getEffectiveSupportRole, isSupportStaffProfile } from "@/lib/support-role";

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

/** The sidebar, the top bar and the page. Below `lg` the sidebar opens as a menu over the page. */
function SupportShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  // Also covers the browser's Back and Forward buttons
  useEffect(() => {
    closeMobileMenu();
  }, [pathname, closeMobileMenu]);

  // The menu is hidden on wide screens, so it must not stay open behind the page
  useEffect(() => {
    const wideScreen = window.matchMedia("(min-width: 64rem)"); // Tailwind's lg, 1024px
    const closeWhenWide = () => {
      if (wideScreen.matches) closeMobileMenu();
    };
    wideScreen.addEventListener("change", closeWhenWide);
    return () => wideScreen.removeEventListener("change", closeWhenWide);
  }, [closeMobileMenu]);

  return (
    <div className="flex h-screen">
      <SupportSidebar mobileMenuOpen={mobileMenuOpen} onCloseMobileMenu={closeMobileMenu} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <SupportTopBar
          mobileMenuOpen={mobileMenuOpen}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile, error: profileError, isLoading: profileLoading, refreshProfile } = useProfile();
  const router = useRouter();
  const [sessionChecked, setSessionChecked] = useState(IS_MOCK);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    if (IS_MOCK) return;

    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (res) => {
        const isJson = res.headers.get("content-type")?.includes("application/json");
        const data = isJson ? await res.json().catch(() => null) : null;
        if (res.ok && !res.redirected && data?.user?.sub) {
          setHasSession(true);
        } else {
          router.push("/login");
        }
      })
      .catch(() => {
        router.push("/login");
      })
      .finally(() => setSessionChecked(true));
  }, [router]);

  useEffect(() => {
    if (IS_MOCK) return;
    if (!sessionChecked || !hasSession || profileLoading) return;

    if (profile && !isSupportStaffProfile(profile)) {
      router.push("/login?error=unauthorized");
    }
  }, [profile, profileLoading, sessionChecked, hasSession, router]);

  if (IS_MOCK) {
    if (profileLoading) {
      return (
        <div className="flex h-screen items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      );
    }
    return <SupportShell>{children}</SupportShell>;
  }

  if (!sessionChecked || !hasSession || profileLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (profileError || !profile) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-white">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center shadow-2xl">
          <h1 className="text-xl font-bold">Unable to Verify Support Session</h1>
          <p className="mt-2 text-sm text-slate-400">
            {profileError || "Support profile verification failed. Access is denied until your Support Admin session is confirmed."}
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition"
            >
              Retry Verification
            </button>
            <a
              href="/auth/logout"
              className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition"
            >
              Sign Out
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!profile.isProvisioned || !getEffectiveSupportRole(profile)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-white">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
            <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h1 className="mt-4 text-xl font-bold">Support Admin Access Restricted</h1>
          <p className="mt-2 text-sm text-slate-400">
            Signed in as <span className="font-semibold text-white">{profile.email || "Current User"}</span>.
          </p>
          <p className="mt-2 text-xs text-slate-400">
            This account does not have <span className="text-amber-400 font-mono">SUPPORT_ADMIN</span> or <span className="text-amber-400 font-mono">SUPPORT_REP</span> role assigned in the database.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <a
              href="/auth/logout"
              className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition"
            >
              Sign Out & Switch Account
            </a>
            <a
              href={process.env.NEXT_PUBLIC_MAIN_APP_URL || "https://www.questedge.in"}
              className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 transition"
            >
              Go to Main QuestEdge App
            </a>
          </div>
        </div>
      </div>
    );
  }

  return <SupportShell>{children}</SupportShell>;
}
