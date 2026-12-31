"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, Eye, ShieldCheck } from "lucide-react";
import { useProfile } from "@/hooks/use-profile";
import { WorkspaceShell } from "@/components/workspace-shell";
import { PortalRole } from "@/components/workspace-shell-context";
import { BrandLoader } from "@/components/ui/brand-loader";
import { QuestEdgeLogo } from "@/components/QuestEdgeLogo";

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

function resolveTokenPortalRole(userType?: string): PortalRole {
  if (userType === "RECRUITER") return "recruiter";
  if (userType === "CANDIDATE") return "candidate";
  return "company";
}

function TokenWorkspaceShellInner({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, profile, isLoading } = useProfile();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "1";

  const hasAuthenticatedSession = IS_MOCK || Boolean(user);

  // Hold mounting children briefly while an active Auth0 session resolves its profile
  // so offer view tracking / token fetches do not fire twice across shell changes.
  // Once the page is open its shell stays, because changing it would clear a form being filled in.
  const isWaiting = !isPreview && isLoading;
  const shellNow: PortalRole | "public" =
    !isPreview && hasAuthenticatedSession && profile?.isProvisioned
      ? resolveTokenPortalRole(profile.userType)
      : "public";
  const [openedShell, setOpenedShell] = useState<PortalRole | "public" | null>(null);
  useEffect(() => {
    if (!isWaiting) setOpenedShell((opened) => opened ?? shellNow);
  }, [isWaiting, shellNow]);

  if (isWaiting && !openedShell) {
    return <BrandLoader message="Loading workspace..." />;
  }

  const shell = openedShell ?? shellNow;
  if (shell !== "public") {
    return <WorkspaceShell userType={shell}>{children}</WorkspaceShell>;
  }

  const signInHref = `/auth/login?returnTo=${encodeURIComponent(pathname)}`;
  const backHref =
    profile?.userType === "RECRUITER"
      ? "/recruiter/dashboard"
      : profile?.userType === "CANDIDATE"
        ? "/candidate/dashboard"
        : "/dashboard";

  return (
    <div className="flex min-h-screen flex-col bg-[#F6FBF8] dark:bg-slate-950">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <QuestEdgeLogo href="/" size="md" priority />

          <div className="flex items-center gap-3">
            {isPreview ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Eye className="h-3.5 w-3.5" />
                  HR Preview Mode
                </span>
                {hasAuthenticatedSession && profile?.isProvisioned && (
                  <Link
                    href={backHref}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Portal
                  </Link>
                )}
              </>
            ) : (
              <>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  Verified Candidate Link
                </span>
                {!hasAuthenticatedSession ? (
                  <a
                    href={signInHref}
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-emerald-300 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    Sign in to Portal
                  </a>
                ) : (
                  <Link
                    href="/onboarding"
                    className="inline-flex items-center rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                  >
                    Complete Setup
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col">{children}</main>

      <footer className="border-t border-slate-200/80 bg-white py-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 dark:text-slate-400">
          <span>
            &copy; {new Date().getFullYear()} QuestEdge Technologies &middot;
            Consent-first &amp; DPDP Act 2023 compliant
          </span>
          <div className="flex items-center gap-4">
            <Link href="/privacy-policy" className="hover:text-slate-800 dark:hover:text-slate-200">
              Privacy Policy
            </Link>
            <Link href="/terms-of-service" className="hover:text-slate-800 dark:hover:text-slate-200">
              Terms
            </Link>
            <Link href="/gdpr" className="hover:text-slate-800 dark:hover:text-slate-200">
              DPDP &amp; GDPR
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

/**
 * Adaptive layout shell for candidate token routes (/joining, /bgv/consent, /offer, /consent, /status-check).
 * Signed-in portal users stay inside the full WorkspaceShell with Sidebar/TopBar;
 * unauthenticated email-link recipients and HR previews keep a clean focused header.
 */
export function TokenWorkspaceShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<BrandLoader message="Loading workspace..." />}>
      <TokenWorkspaceShellInner>{children}</TokenWorkspaceShellInner>
    </Suspense>
  );
}
