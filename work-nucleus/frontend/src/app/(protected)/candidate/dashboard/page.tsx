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
  ChevronRight,
  ClipboardCheck,
  Clock,
  Compass,
  FileText,
  MapPin,
  RefreshCw,
  ShieldCheck,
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
import { ErrorBanner, ErrorCard } from "@/components/ui/error-state";
import { KpiCard } from "@/components/shared/kpi-card";
import { cn } from "@/lib/utils";

// ── Stage tracker (Applied → Screening → Interview → Offer) ──────────
// Derived only from real referral/application/offer statuses.

const TRACKER_STEPS = ["Applied", "Screening", "Interview", "Offer"] as const;
const INACTIVE_OFFER_STATUSES = ["DECLINED", "WITHDRAWN", "REVOKED", "EXPIRED", "CANCELLED", "REJECTED"];

function getTrackerStep(status: string, offer?: any): { step: number; closed: boolean } {
  if (offer?.status && !INACTIVE_OFFER_STATUSES.includes(String(offer.status).toUpperCase())) {
    return { step: 3, closed: false };
  }
  switch ((status || "").toUpperCase()) {
    case "PENDING_CONSENT":
    case "CONSENT_REQUESTED":
      return { step: -1, closed: false };
    case "CANDIDATE_ACCEPTED":
    case "ACTIVATED":
    case "ACTIVE":
    case "SUBMITTED":
      return { step: 0, closed: false };
    case "UNDER_REVIEW":
    case "SHORTLISTED":
      return { step: 1, closed: false };
    case "INTERVIEW":
      return { step: 2, closed: false };
    case "SELECTED":
    case "HIRED":
      return { step: 3, closed: false };
    case "REJECTED":
    case "CANDIDATE_DECLINED":
    case "WITHDRAWN":
      return { step: -1, closed: true };
    default:
      return { step: 0, closed: false };
  }
}

function StageTracker({
  step,
  closed,
  className,
}: {
  step: number;
  closed: boolean;
  className?: string;
}) {
  const label = closed
    ? "Closed"
    : step < 0
      ? "Not started"
      : `Stage ${step + 1} of ${TRACKER_STEPS.length}: ${TRACKER_STEPS[step]}`;
  return (
    <div role="img" aria-label={label} title={label} className={cn("flex gap-1", className)}>
      {TRACKER_STEPS.map((name, i) => (
        <span
          key={name}
          className={cn(
            "h-1.5 flex-1 rounded-full",
            !closed && i <= step
              ? "bg-emerald-600 dark:bg-emerald-500"
              : "bg-slate-200 dark:bg-slate-700"
          )}
        />
      ))}
    </div>
  );
}

// ── Consent card ──────────────────────────────────────────────────
// Candidates see the role's compensation range only — never scout bounty amounts.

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
  const mandate = consent.referral?.mandate;
  const compLabel = formatCompensationRange(
    mandate?.compensationMin,
    mandate?.compensationMax,
    mandate?.currency,
  );
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-amber-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/60 dark:bg-slate-900">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300">
            <Clock className="h-3 w-3" /> {daysLeft > 0 ? `${daysLeft}d left` : "Expires today"}
          </span>
          <span className="truncate text-[13px] text-slate-500 dark:text-slate-400">
            Referred by{" "}
            <strong className="font-semibold text-slate-700 dark:text-slate-200">
              {consent.referral?.recruiter?.name || "Talent Scout"}
            </strong>{" "}
            · Talent Scout
          </span>
        </div>
        <h4 className="truncate font-display text-base font-bold text-slate-900 dark:text-slate-100">
          {mandate?.title ?? "Job opportunity"}
        </h4>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-500 dark:text-slate-400">
          {mandate?.organization?.name && (
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              {mandate.organization.name}
            </span>
          )}
          {mandate?.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              {mandate.location}
            </span>
          )}
          {compLabel && (
            <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
              {compLabel} / yr
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onRespond(consent.consentToken, false)}
          className="h-9 flex-1 sm:flex-none"
        >
          <XCircle className="h-4 w-4" /> Decline
        </Button>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => onRespond(consent.consentToken, true)}
          className="h-9 flex-[1.6] sm:flex-none"
        >
          <CheckCircle2 className="h-4 w-4" /> Approve &amp; share
        </Button>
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
      className="flex items-center gap-3 rounded-lg border border-slate-100 p-2.5 transition-colors hover:bg-mint-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        {mandate.organization?.name?.[0] ?? "?"}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-200">
          {mandate.title}
        </p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {mandate.organization?.name}
          {mandate.location ? ` · ${mandate.location}` : ""}
          {compLabel ? (
            <>
              {" · "}
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                {compLabel} CTC
              </span>
            </>
          ) : null}
        </p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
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
  const [consentsLoaded, setConsentsLoaded] = useState(false);
  const [savedLoaded, setSavedLoaded] = useState(false);
  const [appsLoaded, setAppsLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [failedSections, setFailedSections] = useState<string[]>([]);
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

      // A list that failed keeps what is already on screen, and the notice names it.
      const failed: string[] = [];

      if (profileData.status === "fulfilled" && profileData.value) {
        setProfile(profileData.value);
        setNeedsProfile(false);
      } else if (profileData.status === "fulfilled" || profileData.reason?.status === 404) {
        // The API answers 404 only when this user has no profile yet. Anything else is a failure.
        setNeedsProfile(true);
      } else {
        failed.push("profile");
      }

      if (consentsData.status === "fulfilled") {
        setConsents(Array.isArray(consentsData.value) ? consentsData.value : []);
        setConsentsLoaded(true);
      } else {
        failed.push("referral requests");
      }
      if (savedData.status === "fulfilled") {
        setSavedJobs(Array.isArray(savedData.value) ? savedData.value : []);
        setSavedLoaded(true);
      } else {
        failed.push("saved jobs");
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
      } else {
        failed.push("applications");
      }
      setFailedSections(failed);
    } catch {
      setFailedSections(["dashboard"]);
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

  if (needsProfile) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] text-center px-4">
        <div className="w-16 h-16 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-center mb-5 dark:bg-emerald-950/50 dark:border-emerald-900">
          <UserCircle className="h-8 w-8 text-emerald-700 dark:text-emerald-300" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2 dark:text-slate-100">
          Welcome to the Candidate Portal
        </h2>
        <p className="text-sm text-slate-500 mb-6 max-w-md dark:text-slate-400">
          Set up your profile once and get discovered by top talent scouts or apply directly.
        </p>
        <Button onClick={() => router.push("/candidate/profile")}>
          Build my profile <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4">
        <ErrorCard
          title="Couldn't load your dashboard"
          message="This is usually temporary. Your profile and applications are safe."
          onRetry={() => void loadDashboard(true)}
          isRetrying={refreshing}
        />
      </div>
    );
  }

  const profileCompletion = calculateCompletion(profile);
  const missingFields = getMissingFields(profile);
  const activeReferralsCount = appsLoaded
    ? referrals.length
    : (profile._count?.referrals ?? "—");
  const applicationsCount = appsLoaded
    ? applications.length
    : (profile._count?.applications ?? "—");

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
          label: "Offer ready",
          color:
            "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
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
          label: "Onboarding pending",
          color:
            "border-forest-200 bg-forest-50 text-forest-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
        },
        href: `/joining/${joining.candidateToken}`,
      };
    }
    if (bgv?.status === "CONSENT_PENDING" && bgv?.consentToken) {
      return {
        statusMeta: {
          label: "BGV consent needed",
          color:
            "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300",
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
          label: "Ready to join",
          color:
            "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
        },
        href: `/joining/${joining.candidateToken}`,
      };
    }
    if (offer?.status === "ACCEPTED") {
      return {
        statusMeta: {
          label: "Offer accepted",
          color:
            "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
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
        tracker: getTrackerStep(ref.status || "CANDIDATE_ACCEPTED", ref.offer),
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
        tracker: getTrackerStep(app.status || "ACTIVE", app.offer),
        sortTime: new Date(app.appliedAt || app.createdAt || 0).getTime(),
        href: resolved.href,
      };
    }),
  ]
    .sort((a, b) => b.sortTime - a.sortTime)
    .slice(0, 6);

  const formatShortDate = (iso: string) =>
    new Date(iso).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  const strengthTone =
    profileCompletion >= 80
      ? { text: "text-emerald-700 dark:text-emerald-400", bar: "bg-emerald-600 dark:bg-emerald-500" }
      : profileCompletion >= 50
        ? { text: "text-amber-700 dark:text-amber-400", bar: "bg-amber-500" }
        : { text: "text-rose-700 dark:text-rose-400", bar: "bg-rose-500" };

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      {/* Workspace header + Profile strength (Paper 08) */}
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="space-y-1.5">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-emerald-700 dark:text-emerald-400">
              Candidate portal
            </span>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 md:text-3xl dark:text-slate-50">
              Welcome back, {profile.name}
            </h1>
            <p className="max-w-xl text-sm text-slate-600 dark:text-slate-400">
              {profile.headline ||
                "Track talent scout referrals, direct applications, and open roles."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => router.push("/candidate/jobs")}>
              <Compass className="h-4 w-4" />
              Browse jobs
            </Button>
            <Button variant="outline" onClick={() => void loadDashboard(true)} disabled={refreshing}>
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              Refresh
            </Button>
          </div>
        </div>

        <div className="w-full shrink-0 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs md:w-[380px] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-900 dark:text-slate-100">
              <UserCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              Profile strength
            </span>
            <span className={cn("font-display text-2xl font-extrabold tabular-nums", strengthTone.text)}>
              {profileCompletion}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Profile strength"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={profileCompletion}
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            <div
              className={cn("h-full rounded-full transition-all duration-700", strengthTone.bar)}
              style={{ width: `${profileCompletion}%` }}
            />
          </div>
          {missingFields.length > 0 && (
            <p className="mt-3 text-[13px] leading-relaxed text-slate-600 dark:text-slate-400">
              Add{" "}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {missingFields.slice(0, 2).join(" and ")}
              </span>{" "}
              so companies can review your referrals faster.
            </p>
          )}
          <Link
            href="/candidate/profile"
            className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            {profileCompletion < 100 ? "Complete profile" : "Edit profile"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {failedSections.length > 0 && (
        <ErrorBanner
          title="Couldn't load everything"
          message={`We couldn't get your latest ${new Intl.ListFormat("en").format(failedSections)}. What you see may be out of date or missing.`}
          onRetry={() => void loadDashboard(true)}
          isRetrying={refreshing}
        />
      )}

      {/* Referral requests waiting on the candidate — consent-first, amber */}
      {consents.length > 0 && (
        <section
          aria-labelledby="consent-requests-heading"
          className="space-y-3.5 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:p-5 dark:border-amber-900/60 dark:bg-amber-950/20"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber-600 dark:bg-amber-400" />
                <h2
                  id="consent-requests-heading"
                  className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Referral requests waiting on you
                </h2>
                <span className="rounded-full bg-amber-700 px-2 font-mono text-[11px] font-bold leading-[18px] text-white dark:bg-amber-600">
                  {consents.length}
                </span>
              </div>
              <p className="text-[13px] text-amber-900 dark:text-amber-200/90">
                Your profile is shared with the company only after you approve.
              </p>
            </div>
            <Link
              href="/candidate/referrals"
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              All requests <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {consents.map((consent) => (
              <ConsentCard
                key={consent.id}
                consent={consent}
                busy={respondingTo === consent.consentToken}
                onRespond={handleConsentResponse}
              />
            ))}
          </div>
        </section>
      )}

      {/* Offer letters ready for signature */}
      {activeOffers.length > 0 && (
        <Card className="border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-3">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
            <CardTitle className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Offer letter waiting for your signature
            </CardTitle>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
              {activeOffers.length}
            </span>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeOffers.map((offer) => (
              <div
                key={offer.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center dark:border-emerald-900 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{offer.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    From <span className="font-semibold text-slate-800 dark:text-slate-200">{offer.company}</span>
                    {offer.expiresAt ? ` · Respond by ${formatShortDate(offer.expiresAt)}` : ""}
                  </p>
                </div>
                <Link
                  href={`/offer/${offer.candidateToken}`}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 dark:hover:bg-emerald-600"
                >
                  Review &amp; sign offer <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Background verification consent (teal — consent for identity checks) */}
      {activeBgvConsents.length > 0 && (
        <Card className="border-teal-200 bg-teal-50/60 dark:border-teal-900 dark:bg-teal-950/20">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-3">
            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-300" />
            <CardTitle className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Background verification consent required
            </CardTitle>
            <span className="rounded-full bg-teal-100 px-2 py-0.5 font-mono text-xs font-semibold text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">
              {activeBgvConsents.length}
            </span>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeBgvConsents.map((bgv) => (
              <div
                key={bgv.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-teal-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center dark:border-teal-900 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{bgv.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Requested by <span className="font-semibold text-slate-800 dark:text-slate-200">{bgv.company}</span>
                    {` · Partner: ${bgv.vendor} · Retention: ${bgv.retentionDays} days`}
                  </p>
                </div>
                <Link
                  href={`/bgv/consent/${bgv.consentToken}`}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:hover:bg-teal-600"
                >
                  Give BGV consent <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Pre-onboarding checklists (after offer acceptance) */}
      {activeJoinings.length > 0 && (
        <Card className="border-forest-200 bg-mint-50 dark:border-emerald-900 dark:bg-emerald-950/20">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-3">
            <ClipboardCheck className="h-4 w-4 text-forest-900 dark:text-emerald-300" />
            <CardTitle className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Pre-onboarding checklist
            </CardTitle>
            <span className="rounded-full bg-forest-50 px-2 py-0.5 font-mono text-xs font-semibold text-forest-900 ring-1 ring-forest-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:ring-emerald-900">
              {activeJoinings.length}
            </span>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeJoinings.map((joining) => (
              <div
                key={joining.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-forest-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center dark:border-emerald-900 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{joining.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    With <span className="font-semibold text-slate-800 dark:text-slate-200">{joining.company}</span>
                    {joining.joinDate ? ` · Target join date ${formatShortDate(joining.joinDate)}` : ""}
                  </p>
                </div>
                <Link
                  href={`/joining/${joining.candidateToken}`}
                  className={cn(
                    "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors",
                    joining.status === "READY_TO_JOIN"
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                      : "bg-emerald-700 text-white hover:bg-emerald-800 dark:hover:bg-emerald-600"
                  )}
                >
                  {joining.status === "READY_TO_JOIN"
                    ? "Ready to join — view checklist"
                    : "Upload joining documents"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* KPI summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          title="Pending consents"
          value={consentsLoaded ? consents.length : "—"}
          subValue={
            !consentsLoaded ? "Couldn't load" : consents.length > 0 ? "Action required" : "All caught up"
          }
          icon={<Bell />}
          tone={consents.length > 0 ? "attention" : "neutral"}
          onClick={() => router.push("/candidate/referrals")}
        />
        <KpiCard
          title="Active referrals"
          value={activeReferralsCount}
          subValue="Talent Scouts representing you"
          icon={<Users />}
          tone="neutral"
          onClick={() => router.push("/candidate/referrals")}
        />
        <KpiCard
          title="Applications"
          value={applicationsCount}
          subValue="Direct submissions"
          icon={<FileText />}
          tone="neutral"
          onClick={() => router.push("/candidate/applications")}
        />
        <KpiCard
          title="Saved jobs"
          value={savedLoaded ? savedJobs.length : "—"}
          subValue={savedLoaded ? "Bookmarked roles" : "Couldn't load"}
          icon={<Bookmark />}
          tone="neutral"
          onClick={() => router.push("/candidate/jobs?saved=true")}
        />
      </div>

      {/* Main workspace grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: applications & referrals + saved jobs */}
        <div className="flex flex-col gap-5 lg:col-span-7">
          <Card className="flex flex-col overflow-hidden lg:flex-1">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
              <div className="space-y-1">
                <CardTitle className="font-display text-base font-bold">Applications &amp; referrals</CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {TRACKER_STEPS.join(" → ")}
                </p>
              </div>
              <Link
                href="/candidate/applications"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
              >
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col px-0 pb-0">
              {!appsLoaded ? (
                <p className="flex flex-1 items-center justify-center px-5 pb-6 pt-4 text-sm text-slate-500 dark:text-slate-400">
                  Couldn&apos;t load your applications and referrals
                </p>
              ) : pipelineItems.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center px-5 pb-6 pt-4 text-center">
                  <Briefcase className="mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    No active applications yet
                  </p>
                  <p className="mb-3 mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                    Browse active openings to apply directly or accept talent scout referrals.
                  </p>
                  <Button size="sm" onClick={() => router.push("/candidate/jobs")}>
                    Browse open positions
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                  {pipelineItems.map((item) => (
                    <Link
                      key={item.id}
                      href={item.href}
                      className="flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-mint-50 dark:hover:bg-slate-800/50"
                    >
                      <div
                        className={cn(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
                          item.kind === "referral"
                            ? "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                            : "border border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
                        )}
                      >
                        {item.company[0] ?? "J"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {item.company} · {item.subtitle}
                        </p>
                        <StageTracker
                          step={item.tracker.step}
                          closed={item.tracker.closed}
                          className="mt-2 w-32 sm:hidden"
                        />
                      </div>
                      <StageTracker
                        step={item.tracker.step}
                        closed={item.tracker.closed}
                        className="hidden w-28 shrink-0 sm:flex"
                      />
                      <div className="flex shrink-0 justify-end sm:min-w-[108px]">
                        <span
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                            item.statusMeta.color,
                          )}
                        >
                          {item.statusMeta.label}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Saved jobs */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="font-display text-base font-bold">Saved jobs</CardTitle>
              <Link
                href="/candidate/jobs?saved=true"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
              >
                All saved <ArrowRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent>
              {savedJobs.length === 0 ? (
                <div className="flex items-center justify-between rounded-lg border border-dashed border-slate-200 px-4 py-5 dark:border-slate-700">
                  <div className="flex items-center gap-2.5">
                    <Bookmark className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {savedLoaded ? "No saved jobs yet" : "Couldn't load your saved jobs"}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => router.push("/candidate/jobs")}
                    className="h-7 text-xs"
                  >
                    Explore jobs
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

        {/* Right: profile snapshot + quick links */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          <Card className="flex flex-col lg:flex-1">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="font-display text-base font-bold">Your profile</CardTitle>
              <Link
                href="/candidate/profile"
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
              >
                Edit <ArrowRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {[
                {
                  label: "Experience",
                  value: isFilled(profile.experienceYears) ? `${profile.experienceYears} years` : null,
                  icon: Briefcase,
                },
                {
                  label: "Location",
                  value: profile.currentLocation,
                  icon: MapPin,
                },
                {
                  label: "Notice period",
                  value:
                    profile.noticePeriodDays === 0
                      ? "Immediate"
                      : isFilled(profile.noticePeriodDays)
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
                <div key={label} className="flex items-center gap-2.5 text-[13px]">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                    <Icon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  </div>
                  <span className="w-28 shrink-0 text-slate-500 dark:text-slate-400">{label}</span>
                  <span
                    className={cn(
                      "truncate",
                      value
                        ? "font-semibold text-slate-800 dark:text-slate-200"
                        : "italic text-slate-500 dark:text-slate-500"
                    )}
                  >
                    {value || "Not set"}
                  </span>
                </div>
              ))}
              {profile.skills?.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">Top skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.skills.slice(0, 6).map((s: string) => (
                      <span
                        key={s}
                        className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                      >
                        {s}
                      </span>
                    ))}
                    {profile.skills.length > 6 && (
                      <span className="self-center text-[11px] text-slate-500 dark:text-slate-400">
                        +{profile.skills.length - 6}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Quick actions */}
          <Card className="overflow-hidden">
            <Link
              href="/candidate/jobs"
              className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-mint-50 dark:hover:bg-slate-800/50"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Compass className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">Browse open jobs</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">Apply directly or save roles for later</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            </Link>
            {profileCompletion < 100 && (
              <Link
                href="/candidate/profile"
                className="flex items-center gap-3 border-t border-slate-100 px-5 py-4 transition-colors hover:bg-mint-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <UserCircle className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">Complete your profile</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {profileCompletion}% complete
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              </Link>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────

/** 0 is a real answer here: an immediate joiner, or someone with no experience yet. */
function isFilled(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "";
}

function calculateCompletion(profile: any): number {
  const fields = [
    profile.name,
    profile.headline,
    profile.phone,
    profile.currentCompany,
    profile.currentDesignation,
    isFilled(profile.experienceYears),
    profile.currentLocation,
    profile.skills?.length > 0,
    profile.resumeUrl,
    isFilled(profile.noticePeriodDays),
    profile.workModel,
    profile.currentCtc,
    profile.expectedCtc,
  ];
  const filled = fields.filter(Boolean).length;
  return Math.round((filled / fields.length) * 100);
}

function getMissingFields(profile: any): string[] {
  const missing: string[] = [];
  if (!profile.resumeUrl) missing.push("PDF or DOCX resume");
  if (!profile.headline) missing.push("professional headline");
  if (!profile.currentDesignation) missing.push("current designation");
  if (!profile.skills?.length) missing.push("skills");
  if (!isFilled(profile.experienceYears)) missing.push("years of experience");
  if (!profile.currentLocation) missing.push("current location");
  if (!profile.expectedCtc) missing.push("expected CTC");
  if (!isFilled(profile.noticePeriodDays)) missing.push("notice period");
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
