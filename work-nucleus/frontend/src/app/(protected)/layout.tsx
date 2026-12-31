"use client";

import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { useProfile } from "@/hooks/use-profile";
import { PORTAL_LAUNCH_FLAGS } from "@/lib/feature-flags";
import { isPurePlatformAccount } from "@/lib/portal-access";
import { registerServiceWorker } from "@/lib/pwa";
import { BrandLoader } from "@/components/ui/brand-loader";
import { Button } from "@/components/ui/button";

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

// Map userType from backend OR current URL path → sidebar theme
function resolveSidebarUserType(
  userType?: string,
  pathname?: string
): "company" | "recruiter" | "candidate" {
  // If we are currently setting up a profile, force the sidebar to match the route
  if (pathname?.startsWith("/recruiter")) return "recruiter";
  if (pathname === "/candidate" || pathname?.startsWith("/candidate/")) return "candidate";
  if (pathname?.startsWith("/company") || pathname?.startsWith("/dashboard") || pathname?.startsWith("/candidates")) return "company";

  // Fallback to the userType from the database
  if (userType === "RECRUITER") return "recruiter";
  if (userType === "CANDIDATE") return "candidate";
  return "company";
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isAllowedCompanyRoute(
  pathname: string,
  userType?: string,
  role?: string,
): boolean {
  if (!PORTAL_LAUNCH_FLAGS.company.hiringPlans && matchesPrefix(pathname, "/hiring-plans")) {
    return false;
  }
  if (!PORTAL_LAUNCH_FLAGS.company.training && matchesPrefix(pathname, "/training")) {
    return false;
  }
  if (!PORTAL_LAUNCH_FLAGS.company.appraisals && matchesPrefix(pathname, "/appraisal")) {
    return false;
  }
  if (!PORTAL_LAUNCH_FLAGS.company.compensation && matchesPrefix(pathname, "/compensation")) {
    return false;
  }
  if (!PORTAL_LAUNCH_FLAGS.company.reports && matchesPrefix(pathname, "/admin/reports")) {
    return false;
  }

  const effectiveRole = role || (userType === "COMPANY_ADMIN" ? "ADMIN" : undefined);
  if (!effectiveRole) {
    return true;
  }

  if (
    matchesPrefix(pathname, "/bgv") ||
    matchesPrefix(pathname, "/company/financials") ||
    matchesPrefix(pathname, "/admin")
  ) {
    return effectiveRole === "ADMIN" || effectiveRole === "HR";
  }
  if (matchesPrefix(pathname, "/offers")) {
    return ["ADMIN", "HR", "HIRING_MANAGER"].includes(effectiveRole);
  }
  if (matchesPrefix(pathname, "/assessments") || matchesPrefix(pathname, "/resume-ranker")) {
    return ["ADMIN", "HR", "HIRING_MANAGER", "INTERVIEWER"].includes(effectiveRole);
  }
  return true;
}

// Helper to identify routes shared across all roles
function isSharedRoute(pathname?: string): boolean {
  if (!pathname) return false;
  return (
    pathname === "/notifications" ||
    pathname.startsWith("/notifications/") ||
    pathname === "/support" ||
    pathname.startsWith("/support/") ||
    pathname === "/profile" ||
    pathname.startsWith("/profile/")
  );
}

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const {
    user,
    profile,
    error: profileError,
    isLoading,
    isSessionUnknown,
    recheckSession,
    refreshProfile,
  } = useProfile();
  const [isRetrying, setIsRetrying] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (IS_MOCK) return; // skip auth checks in mock mode
    if (isLoading || isSessionUnknown) return;

    // Not logged in — redirect to Auth0 login
    if (!user) {
      router.push("/auth/login");
      return;
    }

    // If profile fetching failed due to backend connection issues, do NOT redirect to onboarding!
    if (profileError) {
      console.warn("[ProtectedLayout] Backend connection issue, skipping onboarding redirect:", profileError);
      return;
    }

    // Check if demo user
    const isDemo = Boolean((profile as any)?.isDemoAccount);

    // Logged in but explicitly verified as NOT provisioned in database
    if (profile && profile.isProvisioned === false) {
      if (!pathname.includes("/profile") && !pathname.includes("/onboarding")) {
        // Pass the intended role based on URL query or path,
        // so the onboarding page skips role selection directly to that setup form.
        let intendedRole = "";
        const roleParam = typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("role")
          : null;

        if (roleParam === "company" || roleParam === "recruiter" || roleParam === "candidate") {
          intendedRole = roleParam;
        } else if (pathname.startsWith("/recruiter")) {
          intendedRole = "recruiter";
        } else if (pathname === "/candidate" || pathname.startsWith("/candidate/")) {
          intendedRole = "candidate";
        } else if (pathname.startsWith("/company")) {
          intendedRole = "company";
        }

        const onboardingParams = new URLSearchParams();
        if (intendedRole) {
          onboardingParams.set("role", intendedRole);
        }
        if (pathname.startsWith("/") && !pathname.startsWith("//")) {
          const searchStr = typeof window !== "undefined" ? window.location.search : "";
          onboardingParams.set("returnTo", `${pathname}${searchStr}`);
        }
        const qs = onboardingParams.toString();
        const target = qs ? `/onboarding?${qs}` : "/onboarding";
        router.push(target);
        return;
      }
    }

    // Role-based routing enforcement (bypassed for demo account to allow cross-portal browsing)
    if (profile && profile.isProvisioned && !isDemo) {
      const uType = (profile as any).userType;

      // Allow shared routes accessible by all authenticated roles
      const isShared =
        pathname === "/notifications" ||
        pathname.startsWith("/notifications/") ||
        pathname === "/support" ||
        pathname.startsWith("/support/") ||
        pathname === "/profile" ||
        pathname.startsWith("/profile/");

      if (isShared) {
        return;
      }
      if (uType === "RECRUITER" && !pathname.startsWith("/recruiter")) {
        router.push("/recruiter/dashboard");
        return;
      }
      if (uType === "CANDIDATE" && !pathname.startsWith("/candidate")) {
        router.push("/candidate/dashboard");
        return;
      }
      if (isPurePlatformAccount(profile)) {
        const allowedPlatform =
          pathname === "/dashboard" || matchesPrefix(pathname, "/dashboard");
        if (!allowedPlatform) {
          router.push("/dashboard");
        }
        return;
      }
      if ((uType === "COMPANY_USER" || uType === "COMPANY_ADMIN") && (
        pathname.startsWith("/recruiter") ||
        pathname === "/candidate" ||
        pathname.startsWith("/candidate/") ||
        !isAllowedCompanyRoute(pathname, uType, (profile as any).role)
      )) {
        router.push("/dashboard");
        return;
      }
    }
  }, [user, profile, profileError, isLoading, isSessionUnknown, router, pathname]);

  const retryProfile = async () => {
    setIsRetrying(true);
    await refreshProfile();
    setIsRetrying(false);
  };

  const sidebarUserType = resolveSidebarUserType((profile as any)?.userType, pathname);

  if (IS_MOCK) {
    if (isLoading) {
      return <BrandLoader message="Loading workspace..." />;
    }
    return <WorkspaceShell userType={sidebarUserType}>{children}</WorkspaceShell>;
  }

  if (isLoading) {
    return <BrandLoader message="Preparing your workspace..." />;
  }

  if (isSessionUnknown) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md space-y-4 text-center" role="alert">
          <h1 className="text-lg font-semibold text-slate-900">We could not check your sign-in</h1>
          <p className="text-sm text-slate-600">
            The connection may have dropped. We will keep trying, or you can try again now.
          </p>
          <div className="flex justify-center gap-2">
            <Button onClick={recheckSession}>Try again</Button>
            <a
              href="/auth/login"
              className="inline-flex h-10 items-center rounded-md border border-slate-200 px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Sign in again
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!user) return null;

  // Profile hasn't loaded yet (gap between auth completing and profile fetch finishing).
  // Show a branded loader to prevent briefly flashing the wrong sidebar/dashboard.
  if (!profile && !profileError) {
    return <BrandLoader message="Synchronizing workspace..." />;
  }

  const isDemo = Boolean((profile as any)?.isDemoAccount);

  const isRecruiterOrCandidate =
    (profile as any)?.userType === "RECRUITER" ||
    (profile as any)?.userType === "CANDIDATE";

  // If the useEffect is about to redirect to onboarding, show a loader to prevent flashing
  if (profile && !profile.isProvisioned && !isDemo) {
    if (!pathname.includes("/profile") && !pathname.includes("/onboarding")) {
      return <BrandLoader message="Redirecting to onboarding..." />;
    }
  }

  // If the useEffect is about to redirect to a specific role dashboard, show a loader (skip for demo user)
  if (profile && profile.isProvisioned && !isSharedRoute(pathname) && !isDemo) {
    const uType = (profile as any).userType;
    if (uType === "RECRUITER" && !pathname.startsWith("/recruiter")) {
      return <BrandLoader message="Opening Talent Scouts Workspace..." />;
    }
    if (uType === "CANDIDATE" && !pathname.startsWith("/candidate")) {
      return <BrandLoader message="Opening Candidate Workspace..." />;
    }
    if (isPurePlatformAccount(profile)) {
      if (pathname !== "/dashboard" && !matchesPrefix(pathname, "/dashboard")) {
        return <BrandLoader message="Opening Platform Overview..." />;
      }
    } else if ((uType === "COMPANY_USER" || uType === "COMPANY_ADMIN") && (
      pathname.startsWith("/recruiter") ||
      pathname === "/candidate" ||
      pathname.startsWith("/candidate/") ||
      !isAllowedCompanyRoute(pathname, uType, (profile as any).role)
    )) {
      return <BrandLoader message="Opening Company Workspace..." />;
    }
  }

  const errorBanner = profileError ? (
    <div
      role="status"
      className="mb-4 flex items-center justify-between gap-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm"
    >
      <p>
        <span className="font-semibold">
          {profile ? "Your account details may be out of date." : "Your account details did not load."}
        </span>{" "}
        {profileError}
      </p>
      <button
        onClick={retryProfile}
        disabled={isRetrying}
        className="shrink-0 rounded bg-amber-700 px-3 py-1 font-medium text-white transition-colors hover:bg-amber-800 disabled:opacity-60"
      >
        {isRetrying ? "Retrying..." : "Retry"}
      </button>
    </div>
  ) : null;

  return (
    <WorkspaceShell userType={sidebarUserType} banner={errorBanner}>
      {children}
    </WorkspaceShell>
  );
}
