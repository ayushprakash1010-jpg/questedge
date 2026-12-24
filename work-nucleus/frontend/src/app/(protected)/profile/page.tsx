"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@auth0/nextjs-auth0/client";
import { useProfile } from "@/hooks/use-profile";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  OrganizationProfileFields,
  orgToFormValues,
  saveOrganizationProfile,
  type OrganizationProfileFormValues,
} from "@/components/shared/organization-profile-form";
import { toast } from "@/components/ui/toaster";
import { readResponseError } from "@/lib/api";
import {
  formatWebsiteDisplay,
  getSafeExternalUrl,
} from "@/lib/organization-utils";
import {
  getSupportPortalRole,
  isPurePlatformAccount,
  SUPPORT_ADMIN_URL,
} from "@/lib/portal-access";
import {
  User,
  Building2,
  Shield,
  Key,
  ExternalLink,
  LogOut,
  CheckCircle2,
  Mail,
  Fingerprint,
  RefreshCw,
  Compass,
  UserCircle,
  FileText,
  Sparkles,
  Globe,
  Pencil,
} from "lucide-react";

export default function UnifiedProfilePage() {
  const router = useRouter();
  const { user } = useUser();
  const { profile, isLoading, refreshProfile } = useProfile();
  const shell = useOptionalWorkspaceShell();
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [orgEditOpen, setOrgEditOpen] = useState(false);
  const [orgSaving, setOrgSaving] = useState(false);
  const [orgForm, setOrgForm] = useState<OrganizationProfileFormValues>(() =>
    orgToFormValues(null),
  );

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-700 border-t-transparent" />
      </div>
    );
  }

  const rawUserType = profile?.userType;
  const activeRole =
    rawUserType === "RECRUITER" || shell?.userType === "recruiter"
      ? "RECRUITER"
      : rawUserType === "CANDIDATE" || shell?.userType === "candidate"
        ? "CANDIDATE"
        : rawUserType || "COMPANY_USER";

  const isRecruiter = activeRole === "RECRUITER";
  const isCandidate = activeRole === "CANDIDATE";
  const isCompany = !isRecruiter && !isCandidate;

  const role = profile?.role || (isRecruiter ? "RECRUITER" : isCandidate ? "CANDIDATE" : "USER");
  const supportPortalRole = getSupportPortalRole(profile);
  const isPurePlatform = isPurePlatformAccount(profile);
  const org = profile?.organization;
  const isSuperAdmin = supportPortalRole !== null;
  const isAdmin = !isPurePlatform && role === "ADMIN";
  const isDemo = Boolean(profile?.isDemoAccount);

  const displayName = profile?.name || user?.name || "User";
  const displayEmail = profile?.email || user?.email || "";
  const displayPicture = profile?.avatarUrl || user?.picture || undefined;

  const initials = displayName
    .split(" ")
    .map((n: string) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const supportAdminUrl = SUPPORT_ADMIN_URL;

  const theme = isRecruiter
    ? {
        heroBg: "from-slate-900 to-teal-950",
        avatarBorder: "border-teal-400/40",
        avatarFallback: "bg-teal-700",
        roleBadge: "bg-teal-500/20 text-teal-300 border-teal-400/30",
        iconAccent: "text-teal-400",
        cardIcon: "text-teal-700 dark:text-teal-400",
        secondaryHref: "/recruiter/profile",
        secondaryLabel: "Edit Profile & Resume",
        dashboardHref: "/recruiter/dashboard",
        dashboardLabel: "Talent Scouts Dashboard",
      }
    : isCandidate
      ? {
          heroBg: "from-slate-900 to-emerald-950",
          avatarBorder: "border-emerald-400/40",
          avatarFallback: "bg-emerald-600",
          roleBadge: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30",
          iconAccent: "text-emerald-400",
          cardIcon: "text-emerald-600 dark:text-emerald-400",
          secondaryHref: "/candidate/profile",
          secondaryLabel: "Edit Profile & Resume",
          dashboardHref: "/candidate/dashboard",
          dashboardLabel: "Candidate Dashboard",
        }
      : {
          heroBg: "from-slate-900 to-[#0E3F2B]",
          avatarBorder: "border-emerald-400/40",
          avatarFallback: "bg-emerald-700",
          roleBadge: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30",
          iconAccent: "text-emerald-400",
          cardIcon: "text-emerald-700 dark:text-emerald-400",
          secondaryHref: null,
          secondaryLabel: null,
          dashboardHref: "/dashboard",
          dashboardLabel: "Company Dashboard",
        };

  const specializations = Array.isArray(profile?.specializations)
    ? profile.specializations.filter((s): s is string => typeof s === "string" && s.length > 0)
    : [];
  const candidateSkillCount = Array.isArray(profile?.skills) ? profile.skills.length : 0;

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="Account & Profile"
        subtitle={
          isRecruiter
            ? "Manage your Auth0 account credentials, talent scouts workspace, and security preferences."
            : isCandidate
              ? "Manage your Auth0 account credentials, candidate workspace, and security preferences."
              : "Manage your personal credentials, organizational profile, and security preferences."
        }
      />

      {/* User Hero Banner */}
      <Card className={`border-slate-200/80 dark:border-slate-800 bg-gradient-to-r ${theme.heroBg} text-white overflow-hidden shadow-sm`}>
        <CardContent className="p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-5">
              <Avatar className={`h-20 w-20 border-2 ${theme.avatarBorder} shadow-md`}>
                <AvatarImage src={displayPicture} />
                <AvatarFallback className={`${theme.avatarFallback} text-white font-bold text-xl`}>
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-2xl font-bold tracking-tight text-white">{displayName}</h2>
                  <Badge className={`${theme.roleBadge} text-xs font-semibold`}>
                    {role.replace(/_/g, " ")}
                  </Badge>
                  {isSuperAdmin && (
                    <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-400/30 text-xs font-semibold">
                      Super Admin
                    </Badge>
                  )}
                  {isRecruiter && (
                    <Badge
                      className={
                        profile?.isVerified
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/30 text-xs font-semibold"
                          : "bg-white/10 text-slate-300 border-white/20 text-xs font-semibold"
                      }
                    >
                      {profile?.isVerified ? "Verified Partner" : "Unverified Tier"}
                    </Badge>
                  )}
                  {isCandidate && (
                    <Badge
                      className={
                        profile?.isProfileComplete
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/30 text-xs font-semibold"
                          : "bg-amber-500/20 text-amber-200 border-amber-400/30 text-xs font-semibold"
                      }
                    >
                      {profile?.isProfileComplete ? "Profile Complete" : "Profile Incomplete"}
                    </Badge>
                  )}
                </div>
                <p className="text-slate-300 text-sm flex items-center gap-2">
                  <Mail className={`h-3.5 w-3.5 ${theme.iconAccent}`} />
                  {displayEmail}
                </p>
                {isCompany && org && (
                  <p className="text-slate-400 dark:text-slate-500 text-xs flex items-center gap-1.5 pt-0.5">
                    <Building2 className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                    {org.name} {org.industry ? `• ${org.industry}` : ""}
                  </p>
                )}
                {(isRecruiter || isCandidate) && profile?.headline && (
                  <p className="text-slate-400 dark:text-slate-500 text-xs flex items-center gap-1.5 pt-0.5">
                    {isRecruiter ? (
                      <Compass className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                    )}
                    {profile.headline}
                  </p>
                )}
              </div>
            </div>

            {/* Quick Actions in Hero */}
            <div className="flex flex-wrap sm:flex-col gap-2 w-full sm:w-auto">
              {theme.secondaryHref && theme.secondaryLabel && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push(theme.secondaryHref!)}
                  className="bg-white/10 border-white/20 text-white hover:bg-white/20"
                >
                  <FileText className={`h-3.5 w-3.5 mr-1.5 ${theme.iconAccent}`} />
                  {theme.secondaryLabel}
                </Button>
              )}
              {isSuperAdmin && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.open(supportAdminUrl, "_blank")}
                  className="bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25 hover:text-white"
                >
                  <Shield className="h-3.5 w-3.5 mr-1.5 text-emerald-400" />
                  Support Admin Portal
                  <ExternalLink className="h-3 w-3 ml-1.5 opacity-70" />
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => (window.location.href = "/auth/logout")}
                className="bg-white/5 border-white/10 text-slate-200 hover:bg-white/10"
              >
                <LogOut className="h-3.5 w-3.5 mr-1.5 text-rose-400" />
                Sign Out
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Personal Details */}
        <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <User className={`h-4 w-4 ${theme.cardIcon}`} />
              Personal Credentials
            </CardTitle>
            <CardDescription className="text-xs">
              Account identity verified via Auth0 SSO
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Full Name</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">{displayName}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Email Address</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                {displayEmail}
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Account Type</span>
              <Badge variant="outline" className="font-mono text-xs">
                {activeRole}
              </Badge>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">Workspace Role</span>
              <Badge className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 text-xs font-semibold">
                {role}
              </Badge>
            </div>
            {supportPortalRole && (
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Admin Portal Access</span>
                <Badge className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
                  {supportPortalRole}
                </Badge>
              </div>
            )}
            {profile?.id && (
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Fingerprint className="h-3.5 w-3.5" /> User ID
                </span>
                <span className="font-mono text-xs text-slate-600 dark:text-slate-400 max-w-[200px] truncate" title={profile.id}>
                  {profile.id}
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Role-aware Workspace / Organization Card */}
        {isRecruiter ? (
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Compass className="h-4 w-4 text-teal-700 dark:text-teal-300" />
                Talent Scouts Workspace
              </CardTitle>
              <CardDescription className="text-xs">
                Sourcing status, specializations, and resume profile overview
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Headline / Title</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                  {profile?.headline || "Not set"}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Verification Status</span>
                <Badge
                  className={
                    profile?.isVerified
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 text-xs"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 text-xs"
                  }
                >
                  {profile?.isVerified ? "Verified Partner" : "Unverified Tier"}
                </Badge>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Experience</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {profile?.experienceYears !== undefined && profile?.experienceYears !== null
                    ? `${profile.experienceYears} yrs`
                    : "Not specified"}
                </span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-slate-100 dark:border-slate-800 gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Specializations</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                  {specializations.length > 0 ? specializations.slice(0, 3).join(", ") : "None added"}
                </span>
              </div>
              <div className="pt-2 flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                  onClick={() => router.push("/recruiter/profile")}
                >
                  Profile &amp; Resume
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                  onClick={() => router.push("/recruiter/dashboard")}
                >
                  Trust &amp; Dashboard
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : isCandidate ? (
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <UserCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Candidate Workspace
              </CardTitle>
              <CardDescription className="text-xs">
                Profile visibility, job matching inputs, and preferences overview
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Headline / Role</span>
                <span className="font-medium text-slate-900 dark:text-slate-100 text-right max-w-[230px] truncate" title={profile?.headline || profile?.currentDesignation || ""}>
                  {profile?.headline || profile?.currentDesignation || "Not set"}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Preferred Work Model</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {profile?.workModel || "Flexible"}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Experience</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {profile?.experienceYears !== undefined && profile?.experienceYears !== null
                    ? `${profile.experienceYears} yrs`
                    : "Not specified"}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Indexed Skills</span>
                <Badge className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 text-xs">
                  {candidateSkillCount} skill{candidateSkillCount === 1 ? "" : "s"}
                </Badge>
              </div>
              <div className="pt-2 flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                  onClick={() => router.push("/candidate/profile")}
                >
                  Edit Profile &amp; Resume
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                  onClick={() => router.push("/candidate/external-jobs?tab=recommended")}
                >
                  Jobs Matched for You
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : isPurePlatform ? (
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Shield className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                Platform Operations Workspace
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                Platform-wide administration &amp; cross-organization support portal access
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Organization</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">{org?.name || "QuestEdge Platform"}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Privilege Level</span>
                <Badge className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
                  {supportPortalRole || role}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                This account is configured for QuestEdge Platform administration rather than a company hiring tenant. Use the Support Admin Portal to manage users, audit logs, rewards, and system health.
              </p>
              <Button
                size="sm"
                className="w-full text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                onClick={() => window.open(supportAdminUrl, "_blank")}
              >
                <Shield className="h-3.5 w-3.5 mr-1.5" />
                Open Support Admin Portal
                <ExternalLink className="h-3 w-3 ml-1.5" />
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm">
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Building2 className={`h-4 w-4 ${theme.cardIcon}`} />
                  Active Organization
                </CardTitle>
                <CardDescription className="text-xs mt-1">
                  Tenant workspace and company profile shown to candidates &amp; talent scouts
                </CardDescription>
              </div>
              {isAdmin && org && !orgEditOpen && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs shrink-0"
                  onClick={() => {
                    setOrgForm(orgToFormValues(org));
                    setOrgEditOpen(true);
                  }}
                >
                  <Pencil className="h-3 w-3 mr-1" />
                  Edit Details
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {org ? (
                orgEditOpen ? (
                  <form
                    className="space-y-4"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setOrgSaving(true);
                      try {
                        await saveOrganizationProfile(orgForm);
                        await refreshProfile();
                        setOrgEditOpen(false);
                        toast.success("Organization profile updated");
                      } catch (err: any) {
                        toast.error(
                          err?.message || "Failed to update organization details",
                        );
                      } finally {
                        setOrgSaving(false);
                      }
                    }}
                  >
                    <OrganizationProfileFields
                      values={orgForm}
                      onChange={setOrgForm}
                      idPrefix="profile-org"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={orgSaving}
                        onClick={() => setOrgEditOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={orgSaving}
                        className="bg-emerald-700 hover:bg-emerald-800 text-white"
                      >
                        {orgSaving ? "Saving..." : "Save Organization"}
                      </Button>
                    </div>
                  </form>
                ) : (
                <>
                  <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Company Name</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">{org.name}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Industry</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">{org.industry || "General"}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800 gap-4">
                    <span className="text-slate-500 dark:text-slate-400 shrink-0">Website</span>
                    {getSafeExternalUrl(org.website) ? (
                      <a
                        href={getSafeExternalUrl(org.website)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 truncate"
                      >
                        <Globe className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{formatWebsiteDisplay(org.website)}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">Not added</span>
                    )}
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Headquarters</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {org.location || <span className="text-slate-400 dark:text-slate-500 font-normal">Not specified</span>}
                    </span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Company Size</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {org.companySize || <span className="text-slate-400 dark:text-slate-500 font-normal">Not specified</span>}
                    </span>
                  </div>
                  <div className="py-2 border-b border-slate-100 dark:border-slate-800 space-y-1.5">
                    <span className="text-slate-500 dark:text-slate-400 block">About Organization</span>
                    {org.description ? (
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {org.description}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        {isAdmin
                          ? "Add a short organization overview & website so candidates and talent scouts can learn about your company."
                          : "No organization description added yet."}
                      </p>
                    )}
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">Tenant ID</span>
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-400 max-w-[200px] truncate" title={org.id}>
                      {org.id}
                    </span>
                  </div>
                  {isAdmin ? (
                    <div className="pt-2 flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full text-xs"
                        onClick={() => router.push("/admin/settings")}
                      >
                        Organization Settings
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full text-xs"
                        onClick={() => router.push("/admin/users")}
                      >
                        Manage Team
                      </Button>
                    </div>
                  ) : (
                    <p className="pt-2 text-xs text-slate-400 dark:text-slate-500">
                      Contact your workspace admin to change team or org settings.
                    </p>
                  )}
                </>
                )
              ) : (
                <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-sm">
                  <p>No organization assigned yet.</p>
                  <Button
                    size="sm"
                    className="mt-3 bg-emerald-700 text-white"
                    onClick={() => router.push("/onboarding")}
                  >
                    Complete Onboarding
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Security & Access Management */}
      <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Shield className={`h-4 w-4 ${theme.cardIcon}`} />
            Security & Identity Preferences
          </CardTitle>
          <CardDescription className="text-xs">
            Manage authentication state, session control, and persona re-provisioning
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isDemo && !(isCompany && isAdmin && org) && !isSuperAdmin && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <RefreshCw className={`h-4 w-4 ${theme.cardIcon}`} />
                Change Account Persona / Role
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                Reset your account role provisioning to switch between Employer, Talent Scouts, and Candidate onboarding flows.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="text-xs shrink-0"
              onClick={() => setResetOpen(true)}
            >
              Reset Role
            </Button>
          </div>
          )}

          {!isDemo && isCompany && isAdmin && org && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <RefreshCw className={`h-4 w-4 ${theme.cardIcon}`} />
                Organization Administrator Lock
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                Organization Admin accounts stay bound to {org.name} so active mandates, offers, and team members cannot be locked out.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="text-xs shrink-0"
              onClick={() => router.push("/admin/users")}
            >
              Manage Team
            </Button>
          </div>
          )}

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Key className={`h-4 w-4 ${theme.cardIcon}`} />
                Authentication Provider
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                Your session is secured using Auth0 SSO. Password resets and multi-factor authentication are managed through your identity provider.
              </p>
            </div>
            <Badge className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 text-xs shrink-0">
              Active SSO Session
            </Badge>
          </div>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        variant="danger"
        title="Reset account persona?"
        description="Are you sure you want to reset your account role? You will be redirected to onboarding to choose a new persona."
        confirmLabel="Reset Role"
        loading={resetting}
        onConfirm={async () => {
          setResetting(true);
          try {
            const res = await fetch("/api/auth/reset-role", { method: "POST" });
            if (!res.ok) {
              toast.error(await readResponseError(res, "Cannot change role right now."));
              return;
            }
            document.cookie = "demo_role=; path=/; max-age=0";
            setResetOpen(false);
            window.location.href = "/onboarding";
          } catch {
            toast.error("Failed to reset role.");
          } finally {
            setResetting(false);
          }
        }}
      />
    </div>
  );
}
