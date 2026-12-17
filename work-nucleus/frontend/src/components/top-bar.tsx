"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useUser } from "@auth0/nextjs-auth0/client";
import { usePathname } from "next/navigation";
import {
  LogOut,
  User,
  Settings,
  ChevronDown,
  ChevronRight,
  Shield,
  ExternalLink,
  Briefcase,
  Building2,
  UserCircle,
  Menu,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NotificationBell } from "@/components/notification-bell";
import { GlobalSearch } from "@/components/global-search";
import {
  resolveNavContext,
  roleConfig,
  SearchQuerySync,
} from "@/components/sidebar";
import { useProfile } from "@/hooks/use-profile";
import {
  getSupportPortalRole,
  isPurePlatformAccount,
  SUPPORT_ADMIN_URL,
} from "@/lib/portal-access";
import {
  PortalRole,
  useOptionalWorkspaceShell,
} from "@/components/workspace-shell-context";
import { cn } from "@/lib/utils";

const IS_MOCK = process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

export function TopBar() {
  const { user } = useUser();
  const { profile } = useProfile();

  const displayName = IS_MOCK ? "Priya Sharma" : profile?.name || user?.name;
  const displayPicture = IS_MOCK ? undefined : user?.picture || undefined;
  const pathname = usePathname();
  const [searchString, setSearchString] = useState("");
  const shell = useOptionalWorkspaceShell();
  const isRecruiter = pathname?.startsWith("/recruiter");
  const isCandidate = pathname === "/candidate" || pathname?.startsWith("/candidate/");
  const isCompany = !isRecruiter && !isCandidate;
  const portalRole: PortalRole =
    shell?.userType ?? (isRecruiter ? "recruiter" : isCandidate ? "candidate" : "company");
  const config = roleConfig[portalRole] ?? roleConfig.company;
  const PortalIcon = config.PortalIcon;
  const breadcrumb = resolveNavContext(portalRole, pathname || "/dashboard", searchString);

  const isDemo = Boolean((profile as any)?.isDemoAccount);
  const supportPortalRole = getSupportPortalRole(profile);
  const isPurePlatform = isPurePlatformAccount(profile);

  const isSuperAdmin = supportPortalRole !== null;
  const supportButtonLabel =
    supportPortalRole === "SUPPORT_REP" ? "Support Portal" : "Support Admin";

  const isCompanyAdmin =
    !isPurePlatform &&
    (profile?.role === "ADMIN" || (profile as any)?.userType === "COMPANY_ADMIN");

  const profileHref =
    isRecruiter || (profile as any)?.userType === "RECRUITER"
      ? "/recruiter/profile"
      : isCandidate || (profile as any)?.userType === "CANDIDATE"
      ? "/candidate/profile"
      : "/profile";

  const initials = displayName
    ? displayName
        .split(" ")
        .map((n: string) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "?";

  const handleRoleSwitch = (targetRole: "COMPANY" | "RECRUITER" | "CANDIDATE") => {
    document.cookie = `demo_role=${targetRole}; path=/; max-age=86400; SameSite=Lax`;
    if (targetRole === "COMPANY") {
      window.location.href = "/dashboard";
    } else if (targetRole === "RECRUITER") {
      window.location.href = "/recruiter/dashboard";
    } else if (targetRole === "CANDIDATE") {
      window.location.href = "/candidate/dashboard";
    }
  };

  return (
    <header
      className="flex items-center justify-between gap-3 border-b border-slate-200/70 bg-white px-4 sm:px-6 dark:border-slate-800/80 dark:bg-slate-900"
      style={{ height: "var(--topbar-height)" }}
    >
      <Suspense fallback={null}>
        <SearchQuerySync onChange={setSearchString} />
      </Suspense>

      {/* Left: Mobile Menu Toggle + Active Portal Chip & Breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5">
        {shell && (
          <button
            type="button"
            onClick={shell.toggleMobileOpen}
            aria-label="Open navigation menu"
            aria-expanded={shell.isMobileOpen}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}

        {/* Compact portal chip — breadcrumb is hidden below md, so mobile keeps a portal cue */}
        <Link
          href={config.homeHref}
          className={cn(
            "inline-flex md:hidden shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-90",
            config.chipStyle
          )}
        >
          <PortalIcon className="h-3 w-3" />
          <span>{isPurePlatform ? "Platform Ops" : breadcrumb.portalLabel}</span>
        </Link>
        <span className="hidden sm:inline md:hidden truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
          {breadcrumb.subLabel ?? breadcrumb.pageLabel}
        </span>

        {/* Active Portal Chip + Contextual Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="hidden md:flex min-w-0 items-center gap-1.5 text-xs"
        >
          <Link
            href={config.homeHref}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold transition-opacity hover:opacity-90",
              config.chipStyle
            )}
          >
            <PortalIcon className="h-3 w-3" />
            <span>{isPurePlatform ? "Platform Ops" : breadcrumb.portalLabel}</span>
          </Link>

          {breadcrumb.sectionLabel && (
            <>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
              <span className="hidden xl:inline truncate text-slate-500 dark:text-slate-400">
                {breadcrumb.sectionLabel}
              </span>
              <ChevronRight className="hidden xl:inline h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
            </>
          )}

          {!breadcrumb.sectionLabel && (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
          )}

          <span
            className={cn(
              "truncate font-medium",
              breadcrumb.subLabel
                ? "text-slate-500 dark:text-slate-400"
                : "text-slate-800 dark:text-slate-100 font-semibold"
            )}
          >
            {breadcrumb.pageLabel}
          </span>

          {breadcrumb.subLabel && (
            <>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
              <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                {breadcrumb.subLabel}
              </span>
            </>
          )}
        </nav>
      </div>

      {/* Center: Command Search Trigger */}
      <div className="flex flex-1 min-w-0 items-center justify-end sm:justify-center px-1 sm:px-3">
        <GlobalSearch userType={portalRole} />
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {/* Demo Account Role Switcher segmented pill buttons */}
        {/* Hidden below md to keep the 390px bar clean — the account menu carries the same demo role switch */}
        {isDemo && (
          <div className="hidden md:flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
            <button
              type="button"
              onClick={() => handleRoleSwitch("COMPANY")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                isCompany
                  ? "bg-white dark:bg-slate-900 text-emerald-900 dark:text-emerald-300 shadow-xs font-bold"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
              title="Switch to Company View"
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>Company</span>
            </button>
            <button
              type="button"
              onClick={() => handleRoleSwitch("RECRUITER")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                isRecruiter
                  ? "bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs font-bold"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
              title="Switch to Talent Scouts View"
            >
              <Briefcase className="h-3.5 w-3.5" />
              <span>Talent Scouts</span>
            </button>
            <button
              type="button"
              onClick={() => handleRoleSwitch("CANDIDATE")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                isCandidate
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-bold"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
              title="Switch to Candidate View"
            >
              <UserCircle className="h-3.5 w-3.5" />
              <span>Candidate</span>
            </button>
          </div>
        )}

        {/* Support Admin Cross-Portal Switcher */}
        {isSuperAdmin && (
          <a
            href={SUPPORT_ADMIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-forest-50 hover:bg-forest-100 text-forest-900 border border-forest-200 transition-colors shadow-xs dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-emerald-300 dark:border-slate-700"
            title="Switch to QuestEdge Support Admin Portal"
          >
            <Shield className="h-3.5 w-3.5 text-forest-900 dark:text-emerald-300" />
            <span>{supportButtonLabel}</span>
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        )}

        <NotificationBell />

        <DropdownMenu>
          <DropdownMenuTrigger className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800">
            <Avatar size="sm">
              <AvatarImage src={displayPicture} />
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium text-slate-700 dark:text-slate-200 md:inline">
              {displayName}
            </span>
            <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 md:block" />
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-max min-w-[228px]">
            <DropdownMenuItem onClick={() => (window.location.href = profileHref)}>
              <User className="h-4 w-4" /> Profile
            </DropdownMenuItem>
            {profileHref !== "/profile" && (
              <DropdownMenuItem onClick={() => (window.location.href = "/profile")}>
                <Shield className="h-4 w-4" /> Account &amp; Security
              </DropdownMenuItem>
            )}
            {isCompanyAdmin && (
              <DropdownMenuItem onClick={() => (window.location.href = "/admin")}>
                <Settings className="h-4 w-4" /> Admin
              </DropdownMenuItem>
            )}
            {isSuperAdmin && (
              <DropdownMenuItem onClick={() => window.open(SUPPORT_ADMIN_URL, "_blank")}>
                <Shield className="h-4 w-4 text-forest-900 dark:text-emerald-300" /> Support Admin Portal
              </DropdownMenuItem>
            )}

            {isDemo && (
              <>
                <DropdownMenuSeparator />
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Switch Demo Role
                </div>
                <DropdownMenuItem onClick={() => handleRoleSwitch("COMPANY")}>
                  <Building2 className="h-4 w-4 text-forest-900 dark:text-emerald-300" /> Switch to Company
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleRoleSwitch("RECRUITER")}>
                  <Briefcase className="h-4 w-4 text-teal-700 dark:text-teal-300" /> Switch to Talent Scouts
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleRoleSwitch("CANDIDATE")}>
                  <UserCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" /> Switch to Candidate
                </DropdownMenuItem>
              </>
            )}

            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="danger"
              onClick={() => {
                document.cookie = "demo_role=; path=/; max-age=0";
                window.location.href = IS_MOCK ? "/dashboard" : "/auth/logout";
              }}
            >
              <LogOut className="h-4 w-4" /> {IS_MOCK ? "Mock Mode" : "Logout"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
