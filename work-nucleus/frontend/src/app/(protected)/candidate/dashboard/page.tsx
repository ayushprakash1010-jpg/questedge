"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getCandidateProfile,
  getMyApplications,
  getPendingConsents,
  getSavedJobs,
  respondToConsent,
} from "@/lib/marketplace-api";
import { formatCompensationRange } from "@/lib/mandate-utils";
import {
  getApplicationStatusMeta,
  getReferralStatusMeta,
} from "@/lib/referral-status";
import {
  ArrowRight,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  FileText,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCircle,
  Users,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "@/components/ui/toaster";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "@/components/ui/brand-loader";
import { cn } from "@/lib/utils";

// ── Consent card ──────────────────────────────────────────────────

function ConsentCard({
  consent,
  busy,
  onRespond,
}: {
  consent: any;
  busy: boolean;
  onRespond: (token: string, accepted: boolean) => void;
}) {
  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(consent.expiresAt).getTime() - Date.now()) / 86400000),
  );
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/30 p-4 transition-shadow hover:shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
              <Clock className="h-3 w-3" /> {daysLeft}d left
            </span>
            <span className="text-xs text-slate-500 truncate">
              Referred by{" "}
              <strong className="font-medium text-slate-700">
                {consent.referral?.recruiter?.name || "Talent Scout"}
              </strong>
            </span>
          </div>
          <h4 className="font-semibold text-slate-900 text-sm truncate">
            {consent.referral?.mandate?.title ?? "Job Opportunity"}
          </h4>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Building2 className="h-3 w-3 shrink-0" />
            <span>{consent.referral?.mandate?.organization?.name}</span>
            {consent.referral?.mandate?.location && (
              <>
                <span>·</span>
                <MapPin className="h-3 w-3 shrink-0" />
                <span>{consent.referral.mandate.location}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onRespond(consent.consentToken, false)}
            className="h-8 text-xs text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
          >
            <XCircle className="mr-1 h-3.5 w-3.5" /> Decline
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => onRespond(consent.consentToken, true)}
            className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
          >
            <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Accept Referral
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Saved job row ─────────────────────────────────────────────────

function SavedJobRow({ job }: { job: any }) {
  const mandate = job.mandate;
  if (!mandate) return null;
  const compLabel = formatCompensationRange(
    mandate.compensationMin,
    mandate.compensationMax,
    mandate.currency,
  );
  return (
    <Link
      href="/candidate/jobs"
      className="flex items-center gap-3 rounded-lg border border-slate-100 p-2.5 transition-colors hover:bg-slate-50"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
        {mandate.organization?.name?.[0] ?? "?"}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-slate-800">
          {mandate.title}
        </p>
        <p className="truncate text-[11px] text-slate-400">
          {mandate.organization?.name}
          {mandate.location ? ` · ${mandate.location}` : ""}
          {compLabel ? ` · ${compLabel} CTC` : ""}
        </p>
      </div>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
    </Link>
  );
}

// ── Main Component ────────────────────────────────────────────────

export default function CandidateDashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<any>(null);
  const [consents, setConsents] = useState<any[]>([]);
  const [savedJobs, setSavedJobs] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [bgvRequests, setBgvRequests] = useState<any[]>([]);
  const [appsLoaded, setAppsLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [respondingTo, setRespondingTo] = useState<string | null>(null);

  const loadDashboard = useCallback(async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      const [profileData, consentsData, savedData, appsData] =
        await Promise.allSettled([
          getCandidateProfile(accessToken),
          getPendingConsents(accessToken),
          getSavedJobs(accessToken),
          getMyApplications(accessToken),
        ]);

      if (profileData.status === "fulfilled") {
        setProfile(profileData.value);
        setError(false);
      } else {
        setError(true);
      }

      if (consentsData.status === "fulfilled") {
        setConsents(Array.isArray(consentsData.value) ? consentsData.value : []);
      }
      if (savedData.status === "fulfilled") {
        setSavedJobs(Array.isArray(savedData.value) ? savedData.value : []);
      }
      if (appsData.status === "fulfilled" && appsData.value) {
        setApplications(
          Array.isArray(appsData.value.applications)
            ? appsData.value.applications
            : [],
        );
        setReferrals(
          Array.isArray(appsData.value.referrals) ? appsData.value.referrals : [],
        );
        setBgvRequests(
          Array.isArray(appsData.value.bgvRequests) ? appsData.value.bgvRequests : [],
        );
        setAppsLoaded(true);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  const handleConsentResponse = async (consentToken: string, accepted: boolean) => {
    setRespondingTo(consentToken);
    try {
      await respondToConsent(consentToken, accepted);
      setConsents((prev) => prev.filter((c) => c.consentToken !== consentToken));
      window.dispatchEvent(new Event("questedge:refresh-counts"));
      toast.success(accepted ? "Referral accepted!" : "Referral declined.");
      void loadDashboard(true);
    } catch (err) {
      console.error(err);
      toast.error("Failed to respond to referral.");
    } finally {
      setRespondingTo(null);
    }
  };

  if (loading) {
    return <BrandLoader fullscreen={false} message="Loading your dashboard..." />;
  }

  if (error || !profile) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] text-center px-4">
        <div className="w-16 h-16 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-center mb-5">
          <UserCircle className="h-8 w-8 text-emerald-600" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">
          Welcome to the Candidate Portal
        </h2>
        <p className="text-sm text-slate-500 mb-6 max-w-md">
          Set up your profile once and get discovered by top talent scouts or apply directly.
        </p>
        <Button
          onClick={() => router.push("/candidate/profile")}
          className="bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          Build My Profile <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </div>
    );
  }

  const profileCompletion = calculateCompletion(profile);
  const missingFields = getMissingFields(profile);
  const activeReferralsCount = appsLoaded
    ? referrals.length
    : (profile._count?.referrals ?? 0);
  const applicationsCount = appsLoaded
    ? applications.length
    : (profile._count?.applications ?? 0);

  const offerEntries = [...referrals, ...applications]
    .filter((item) => item.offer)
    .map((item) => ({
      offer: item.offer,
      title: item.mandate?.title || "Position",
      company: item.mandate?.organization?.name || "Company",
    }))
    .filter(
      (entry, idx, arr) =>
        arr.findIndex((x) => x.offer.id === entry.offer.id) === idx
    );

  const activeOffers = offerEntries
    .filter(
      ({ offer }) =>
        Boolean(offer.candidateToken) &&
        (offer.status === "SENT" || offer.status === "VIEWED")
    )
    .map(({ offer, title, company }) => ({
      id: offer.id as string,
      status: offer.status as string,
      candidateToken: offer.candidateToken as string,
      expiresAt: (offer.expiresAt ?? null) as string | null,
      title,
      company,
    }));

  const activeJoinings = offerEntries
    .filter(
      ({ offer }) =>
        offer.status === "ACCEPTED" &&
        Boolean(offer.joining?.candidateToken) &&
        offer.joining.status !== "JOINED"
    )
    .map(({ offer, title, company }) => ({
      id: offer.joining.id as string,
      status: offer.joining.status as string,
      candidateToken: offer.joining.candidateToken as string,
      joinDate: (offer.joining.joinDate ?? null) as string | null,
      title,
      company,
    }));

  const activeBgvConsents = [
    ...bgvRequests.map((b) => ({
      id: b.id as string,
      status: b.status as string,
      vendor: (b.vendor || "AUTHBRIDGE") as string,
      consentToken: b.consentToken as string,
      retentionDays: (b.retentionDays ?? 90) as number,
      title: (b.roleTitle || "Background Verification") as string,
      company: (b.company || "Company") as string,
    })),
    ...offerEntries
      .filter(({ offer }) => offer.bgv?.consentToken)
      .map(({ offer, title, company }) => ({
        id: offer.bgv.id as string,
        status: offer.bgv.status as string,
        vendor: (offer.bgv.vendor || "AUTHBRIDGE") as string,
        consentToken: offer.bgv.consentToken as string,
        retentionDays: (offer.bgv.retentionDays ?? 90) as number,
        title,
        company,
      })),
  ].filter(
    (bgv, idx, arr) =>
      bgv.status === "CONSENT_PENDING" &&
      Boolean(bgv.consentToken) &&
      arr.findIndex((x) => x.id === bgv.id) === idx
  );

  const resolveOfferPipelineState = (
    offer: any,
    defaultMeta: { label: string; color: string },
    defaultHref: string
  ) => {
    const joining = offer?.joining;
    const bgv = offer?.bgv;
    const offerPending =
      offer?.candidateToken &&
      (offer.status === "SENT" || offer.status === "VIEWED");
    if (offerPending) {
      return {
        statusMeta: {
          label: "Offer Ready",
          color: "border-emerald-300 bg-emerald-50 text-emerald-700",
        },
        href: `/offer/${offer.candidateToken}`,
      };
    }
    if (
      offer?.status === "ACCEPTED" &&
      joining?.candidateToken &&
      (joining.status === "PENDING" || joining.status === "IN_PROGRESS")
    ) {
      return {
        statusMeta: {
          label: "Onboarding Pending",
          color: "border-indigo-300 bg-indigo-50 text-indigo-700",
        },
        href: `/joining/${joining.candidateToken}`,
      };
    }
    if (bgv?.status === "CONSENT_PENDING" && bgv?.consentToken) {
      return {
        statusMeta: {
          label: "BGV Consent Needed",
          color: "border-violet-300 bg-violet-50 text-violet-700",
        },
        href: `/bgv/consent/${bgv.consentToken}`,
      };
    }
    if (
      offer?.status === "ACCEPTED" &&
      joining?.candidateToken &&
      joining.status === "READY_TO_JOIN"
    ) {
      return {
        statusMeta: {
          label: "Ready to Join",
          color: "border-emerald-300 bg-emerald-50 text-emerald-700",
        },
        href: `/joining/${joining.candidateToken}`,
      };
    }
    if (offer?.status === "ACCEPTED") {
      return {
        statusMeta: {
          label: "Offer Accepted",
          color: "border-emerald-200 bg-emerald-50 text-emerald-700",
        },
        href: offer?.candidateToken ? `/offer/${offer.candidateToken}` : defaultHref,
      };
    }
    return {
      statusMeta: defaultMeta,
      href: offer?.candidateToken ? `/offer/${offer.candidateToken}` : defaultHref,
    };
  };

  const pipelineItems = [
    ...referrals.map((ref) => {
      const resolved = resolveOfferPipelineState(
        ref.offer,
        getReferralStatusMeta(ref.status || "CANDIDATE_ACCEPTED"),
        "/candidate/referrals"
      );
      return {
        id: `ref-${ref.id}`,
        kind: "referral" as const,
        title: ref.mandate?.title || "Referral Opportunity",
        company: ref.mandate?.organization?.name || "Company",
        subtitle: ref.recruiter?.name
          ? `Referred by ${ref.recruiter.name}`
          : "Talent Scout Referral",
        statusMeta: resolved.statusMeta,
        sortTime: new Date(ref.updatedAt || ref.createdAt || 0).getTime(),
        href: resolved.href,
      };
    }),
    ...applications.map((app) => {
      const resolved = resolveOfferPipelineState(
        app.offer,
        getApplicationStatusMeta(app.status || "ACTIVE"),
        "/candidate/applications"
      );
      return {
        id: `app-${app.id}`,
        kind: "application" as const,
        title: app.mandate?.title || "Direct Application",
        company: app.mandate?.organization?.name || "Company",
        subtitle: app.mandate?.location || "Direct Application",
        statusMeta: resolved.statusMeta,
        sortTime: new Date(app.appliedAt || app.createdAt || 0).getTime(),
        href: resolved.href,
      };
    }),
  ]
    .sort((a, b) => b.sortTime - a.sortTime)
    .slice(0, 6);

  const kpiCards = [
    {
      title: "Pending Consents",
      value: consents.length,
      icon: Bell,
      topBorder: "border-t-amber-500",
      iconBg: "bg-amber-50",
      iconText: "text-amber-600",
      sub: consents.length > 0 ? "Action required" : "All caught up",
      href: "/candidate/referrals",
    },
    {
      title: "Active Referrals",
      value: activeReferralsCount,
      icon: Users,
      topBorder: "border-t-indigo-500",
      iconBg: "bg-indigo-50",
      iconText: "text-indigo-600",
      sub: "Talent scouts representing you",
      href: "/candidate/referrals",
    },
    {
      title: "Applications",
      value: applicationsCount,
      icon: FileText,
      topBorder: "border-t-emerald-500",
      iconBg: "bg-emerald-50",
      iconText: "text-emerald-600",
      sub: "Direct submissions",
      href: "/candidate/applications",
    },
    {
      title: "Saved Jobs",
      value: savedJobs.length,
      icon: Bookmark,
      topBorder: "border-t-rose-500",
      iconBg: "bg-rose-50",
      iconText: "text-rose-600",
      sub: "Bookmarked roles",
      href: "/candidate/jobs?saved=true",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12">
      {/* Dark Emerald Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-slate-900 px-6 pt-7 pb-12 md:pt-9 md:pb-14 shadow-md">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-emerald-500/20 via-slate-900 to-slate-900" />
        <div className="absolute -left-20 -top-20 h-[260px] w-[260px] rounded-full bg-emerald-500/10 blur-[80px]" />
        <div className="absolute right-0 bottom-0 h-[180px] w-[180px] rounded-full bg-teal-500/10 blur-[60px]" />

        <div className="relative">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider">
                  Candidate Portal
                </span>
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white">
                  Welcome back,{" "}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-400">
                    {profile.name}
                  </span>{" "}
                  👋
                </h1>
                <p className="mt-1 text-slate-400 text-sm max-w-xl">
                  {profile.headline ||
                    "Track talent scout referrals, direct applications, and open roles."}
                </p>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => router.push("/candidate/jobs")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
                >
                  <Compass className="h-3.5 w-3.5" />
                  Browse Jobs
                </button>
                <button
                  type="button"
                  onClick={() => void loadDashboard(true)}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
                  />
                  Refresh
                </button>
              </div>
            </div>

            {/* Glassmorphic Profile Strength Card */}
            <div className="w-full md:w-auto">
              <div className="relative group">
                <div className="absolute -inset-0.5 rounded-xl bg-gradient-to-r from-emerald-500/30 to-teal-500/30 blur opacity-40 group-hover:opacity-70 transition duration-500" />
                <div className="relative rounded-xl bg-slate-900/85 backdrop-blur-md ring-1 ring-white/10 p-4 min-w-[230px]">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-medium text-slate-400">
                      Profile Strength
                    </span>
                    <span
                      className={cn(
                        "text-sm font-bold",
                        profileCompletion >= 80
                          ? "text-emerald-400"
                          : profileCompletion >= 50
                            ? "text-amber-400"
                            : "text-rose-400",
                      )}
                    >
                      {profileCompletion}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-700/80 rounded-full overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-700",
                        profileCompletion >= 80
                          ? "bg-gradient-to-r from-emerald-500 to-teal-400"
                          : profileCompletion >= 50
                            ? "bg-gradient-to-r from-amber-500 to-yellow-400"
                            : "bg-gradient-to-r from-rose-500 to-orange-400",
                      )}
                      style={{ width: `${profileCompletion}%` }}
                    />
                  </div>
                  {missingFields.length > 0 && (
                    <p className="mt-2 text-[11px] text-slate-400 truncate max-w-[220px]">
                      Add {missingFields.slice(0, 2).join(", ")}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => router.push("/candidate/profile")}
                    className="mt-2.5 text-xs text-emerald-400 hover:text-emerald-300 transition-colors flex items-center gap-1 font-medium cursor-pointer"
                  >
                    {profileCompletion < 100 ? "Complete profile" : "Edit profile"}{" "}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="relative z-10 -mt-10 grid grid-cols-2 gap-4 px-2 sm:px-4 lg:grid-cols-4">
        {kpiCards.map(({ title, value, icon: Icon, topBorder, iconBg, iconText, sub, href }) => (
          <Card
            key={title}
            onClick={() => router.push(href)}
            className={`cursor-pointer border-t-2 ${topBorder} shadow-sm transition-all hover:shadow-md`}
          >
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">{title}</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                    {value}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">{sub}</p>
                </div>
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconBg} ${iconText}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Pending Offer Letters (ready for candidate signature) */}
      {activeOffers.length > 0 && (
        <Card className="border-emerald-300 bg-gradient-to-r from-emerald-50/90 to-teal-50/70">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <CardTitle className="text-base text-emerald-950">
                Offer Letter Waiting for Your Signature
              </CardTitle>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                {activeOffers.length}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeOffers.map((offer) => (
              <div
                key={offer.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-4 shadow-xs"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{offer.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    From <span className="font-semibold text-slate-800">{offer.company}</span>
                    {offer.expiresAt
                      ? ` · Respond by ${new Date(offer.expiresAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}`
                      : ""}
                  </p>
                </div>
                <Link
                  href={`/offer/${offer.candidateToken}`}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Review &amp; Sign Offer <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Pre-Onboarding Checklists (after offer acceptance) */}
      {activeJoinings.length > 0 && (
        <Card className="border-indigo-300 bg-gradient-to-r from-indigo-50/90 to-slate-50/70">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-indigo-600" />
              <CardTitle className="text-base text-indigo-950">
                Pre-Onboarding Checklist
              </CardTitle>
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800">
                {activeJoinings.length}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeJoinings.map((joining) => (
              <div
                key={joining.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-white p-4 shadow-xs"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{joining.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    With <span className="font-semibold text-slate-800">{joining.company}</span>
                    {joining.joinDate
                      ? ` · Target join date ${new Date(joining.joinDate).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}`
                      : ""}
                  </p>
                </div>
                <Link
                  href={`/joining/${joining.candidateToken}`}
                  className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    joining.status === "READY_TO_JOIN"
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      : "bg-indigo-600 hover:bg-indigo-700 text-white"
                  }`}
                >
                  {joining.status === "READY_TO_JOIN"
                    ? "Ready to Join — View Checklist"
                    : "Upload Joining Documents"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Pending Background Verification Consent */}
      {activeBgvConsents.length > 0 && (
        <Card className="border-violet-300 bg-gradient-to-r from-violet-50/90 to-indigo-50/60">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-violet-600" />
              <CardTitle className="text-base text-violet-950">
                Background Verification Consent Required
              </CardTitle>
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">
                {activeBgvConsents.length}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeBgvConsents.map((bgv) => (
              <div
                key={bgv.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-violet-200 bg-white p-4 shadow-xs"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{bgv.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Requested by <span className="font-semibold text-slate-800">{bgv.company}</span>
                    {` · Partner: ${bgv.vendor} · Retention: ${bgv.retentionDays} days`}
                  </p>
                </div>
                <Link
                  href={`/bgv/consent/${bgv.consentToken}`}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Give BGV Consent <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Pending Consents (only rendered when action is required) */}
      {consents.length > 0 && (
        <Card className="border-amber-200/80">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
              <CardTitle className="text-base">Pending Consent Requests</CardTitle>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                {consents.length}
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/candidate/referrals")}
              className="h-8 text-xs text-emerald-600"
            >
              View all <ArrowRight className="ml-1 h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {consents.map((consent) => (
              <ConsentCard
                key={consent.id}
                consent={consent}
                busy={respondingTo === consent.consentToken}
                onRespond={handleConsentResponse}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* Main Workspace Grid (Symmetric Left & Right) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        {/* Left: Applications & Referrals + Saved Jobs (7 cols) */}
        <div className="flex flex-col gap-5 lg:col-span-7">
          {/* Active Applications & Referrals */}
          <Card className="flex-1">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Applications & Referrals</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push("/candidate/applications")}
                className="h-8 text-xs text-emerald-600"
              >
                View all <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </CardHeader>
            <CardContent>
              {pipelineItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-6 text-center">
                  <Briefcase className="h-6 w-6 text-slate-300 mb-2" />
                  <p className="text-sm font-medium text-slate-800">
                    No active applications yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1 mb-3 max-w-xs">
                    Browse active openings to apply directly or accept talent scout referrals.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => router.push("/candidate/jobs")}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                  >
                    Browse Open Positions
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1">
                  {pipelineItems.map((item) => (
                    <Link
                      key={item.id}
                      href={item.href}
                      className="flex items-center gap-3 rounded-lg border border-slate-100 p-2.5 transition-colors hover:bg-slate-50"
                    >
                      <div
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
                          item.kind === "referral"
                            ? "bg-indigo-50 text-indigo-600"
                            : "bg-emerald-50 text-emerald-600",
                        )}
                      >
                        {item.company[0] ?? "J"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-800">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] text-slate-400">
                          {item.company} · {item.subtitle}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                          item.statusMeta.color,
                        )}
                      >
                        {item.statusMeta.label}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Saved Jobs */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Saved Jobs</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push("/candidate/jobs?saved=true")}
                className="h-8 text-xs text-emerald-600"
              >
                Saved <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </CardHeader>
            <CardContent>
              {savedJobs.length === 0 ? (
                <div className="flex items-center justify-between rounded-lg border border-dashed border-slate-200 px-3 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <Bookmark className="h-4 w-4 text-slate-300 shrink-0" />
                    <span className="text-xs text-slate-500">
                      No saved jobs yet
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => router.push("/candidate/jobs")}
                    className="h-7 text-xs"
                  >
                    Explore Jobs
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {savedJobs.slice(0, 4).map((job) => (
                    <SavedJobRow key={job.id} job={job} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Profile Snapshot (5 cols, full column height) */}
        <div className="lg:col-span-5">
          <Card className="flex h-full flex-col">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Your Profile</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push("/candidate/profile")}
                className="h-8 text-xs text-emerald-600"
              >
                Edit <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {[
                {
                  label: "Experience",
                  value: profile.experienceYears
                    ? `${profile.experienceYears} years`
                    : null,
                  icon: Briefcase,
                },
                {
                  label: "Location",
                  value: profile.currentLocation,
                  icon: MapPin,
                },
                {
                  label: "Notice period",
                  value: profile.noticePeriodDays
                    ? `${profile.noticePeriodDays} days`
                    : null,
                  icon: Clock,
                },
                {
                  label: "Work mode",
                  value: profile.workModel ? formatWorkModel(profile.workModel) : null,
                  icon: TrendingUp,
                },
              ].map(({ label, value, icon: Icon }) => (
                <div key={label} className="flex items-center gap-2.5 text-xs">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-slate-50">
                    <Icon className="h-3.5 w-3.5 text-slate-500" />
                  </div>
                  <span className="w-24 shrink-0 text-slate-500">{label}</span>
                  <span
                    className={`truncate font-medium ${
                      value ? "text-slate-800" : "italic text-slate-300"
                    }`}
                  >
                    {value || "Not set"}
                  </span>
                </div>
              ))}
              {profile.skills?.length > 0 && (
                <div className="border-t border-slate-100 pt-3 mt-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Top Skills
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.skills.slice(0, 6).map((s: string) => (
                      <span
                        key={s}
                        className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                      >
                        {s}
                      </span>
                    ))}
                    {profile.skills.length > 6 && (
                      <span className="text-[11px] text-slate-400 self-center">
                        +{profile.skills.length - 6}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────

function calculateCompletion(profile: any): number {
  const fields = [
    profile.name,
    profile.headline,
    profile.phone,
    profile.currentCompany,
    profile.currentDesignation,
    profile.experienceYears,
    profile.currentLocation,
    profile.skills?.length > 0,
    profile.noticePeriodDays,
    profile.workModel,
    profile.currentCtc,
    profile.expectedCtc,
  ];
  const filled = fields.filter(Boolean).length;
  return Math.round((filled / fields.length) * 100);
}

function getMissingFields(profile: any): string[] {
  const missing: string[] = [];
  if (!profile.headline) missing.push("professional headline");
  if (!profile.currentDesignation) missing.push("current designation");
  if (!profile.skills?.length) missing.push("skills");
  if (!profile.experienceYears) missing.push("years of experience");
  if (!profile.currentLocation) missing.push("current location");
  if (!profile.expectedCtc) missing.push("expected CTC");
  if (!profile.noticePeriodDays) missing.push("notice period");
  if (!profile.workModel) missing.push("work model preference");
  return missing;
}

function formatWorkModel(value: string): string {
  const upper = value.toUpperCase();
  if (upper === "ON_SITE" || upper === "ONSITE") return "On-site";
  if (upper === "HYBRID") return "Hybrid";
  if (upper === "REMOTE") return "Remote";
  return value;
}
