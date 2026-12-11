"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { respondToConsent } from "@/lib/marketplace-api";
import { getClientApiUrl } from "@/lib/api";
import {
  formatCompensationRange,
  formatRequiredExperience,
} from "@/lib/mandate-utils";
import { cn } from "@/lib/utils";
import { BrandLoader } from "@/components/ui/brand-loader";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import type { PublicOrganizationProfile } from "@/lib/organization-utils";
import {
  ArrowLeft,
  Building2,
  MapPin,
  Briefcase,
  Shield,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  BadgeCheck,
  Clock,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────

interface ConsentData {
  id: string;
  status: string;
  expiresAt: string;
  referral: {
    recruiterNote?: string;
    recruiter: {
      name: string;
      headline?: string;
      isVerified: boolean;
    };
    mandate: {
      title: string;
      department?: string;
      location?: string;
      workModel?: string;
      requiredExperience?: string;
      compensationMin?: number;
      compensationMax?: number;
      currency?: string;
      organization: PublicOrganizationProfile & { name: string };
    };
  };
}

function formatExpiryBadge(expiresAt: string): {
  label: string;
  isUrgent: boolean;
} {
  const diffMs = Math.max(0, new Date(expiresAt).getTime() - Date.now());
  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (totalHours < 1) {
    return { label: "EXPIRES SOON", isUrgent: true };
  }
  if (days >= 1) {
    return {
      label: `EXPIRES IN ${days}D ${hours}H`,
      isUrgent: days <= 2,
    };
  }
  return { label: `EXPIRES IN ${hours}H`, isUrgent: true };
}

// ── Consent page ──────────────────────────────────────────────────

export default function ConsentPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const shell = useOptionalWorkspaceShell();
  const backHref = shell?.userType === "recruiter" ? "/recruiter/referrals" : "/candidate/referrals";

  const [consent, setConsent] = useState<ConsentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState(false);
  const [result, setResult] = useState<{ accepted: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        // Public endpoint — no auth needed
        const res = await fetch(`${getClientApiUrl()}/api/v1/candidate/consents/${encodeURIComponent(token)}/preview`);
        if (res.ok) {
          const data = await res.json();
          setConsent(data);
        } else if (res.status === 404) {
          setError("This consent link is invalid or has already been used.");
        } else if (res.status === 410) {
          setError("This consent link has expired. Please ask the talent scout to send a new one.");
        } else {
          setError("Something went wrong. Please try again.");
        }
      } catch {
        setError("Unable to load consent details right now. Please check your connection and try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const handleRespond = async (accepted: boolean) => {
    setResponding(true);
    try {
      const res = await respondToConsent(token, accepted);
      setResult({ accepted, message: res.message });
    } catch (err: any) {
      setError(err.message || "Failed to submit response.");
    } finally {
      setResponding(false);
    }
  };

  if (loading) {
    return <BrandLoader message="Verifying referral request..." />;
  }

  if (error && !consent) {
    return (
      <div className={cn("flex flex-1 items-center justify-center px-4 py-12", !shell && "bg-[#F6FBF8] dark:bg-slate-950")}>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 dark:bg-red-950/40">
            <AlertTriangle className="h-7 w-7 text-red-500 dark:text-red-400" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Link Unavailable</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{error}</p>
          {shell && (
            <Link
              href={backHref}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Referral Requests
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className={cn("flex flex-1 items-center justify-center px-4 py-12", !shell && "bg-[#F6FBF8] dark:bg-slate-950")}>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div
            className={cn(
              "mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full",
              result.accepted
                ? "bg-emerald-50 dark:bg-emerald-950/40"
                : "bg-slate-100 dark:bg-slate-800",
            )}
          >
            {result.accepted ? (
              <CheckCircle2 className="h-9 w-9 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <XCircle className="h-9 w-9 text-slate-400 dark:text-slate-500" />
            )}
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {result.accepted ? "You're In!" : "Response Recorded"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{result.message}</p>
          {result.accepted && (
            <button
              type="button"
              onClick={() => router.push("/candidate/dashboard")}
              className="mt-6 w-full rounded-xl bg-emerald-700 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:hover:bg-emerald-600"
            >
              View Your Dashboard →
            </button>
          )}
          {shell && !result.accepted && (
            <Link
              href={backHref}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Referral Requests
            </Link>
          )}
        </div>
      </div>
    );
  }

  const { referral } = consent!;
  const { mandate, recruiter } = referral;
  const expiryBadge = consent?.expiresAt ? formatExpiryBadge(consent.expiresAt) : null;
  const compensationLabel = formatCompensationRange(
    mandate.compensationMin,
    mandate.compensationMax,
    mandate.currency,
  );
  const experienceLabel = formatRequiredExperience(mandate.requiredExperience);
  const metaParts = [
    mandate.department,
    mandate.location,
    mandate.workModel,
    experienceLabel,
  ].filter(Boolean);

  return (
    <div className={cn("flex flex-1 items-center justify-center px-4", shell ? "py-4" : "bg-[#F6FBF8] py-10 sm:py-12 dark:bg-slate-950")}>
      <div className="w-full max-w-[680px] space-y-4">
        {shell && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Referral Requests
          </Link>
        )}
        <div className="rounded-[18px] border border-slate-200 bg-white p-6 shadow-[0_10px_30px_rgba(15,23,42,0.06)] sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-5">
            {/* Top status row: expiry & guarantee */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {expiryBadge && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold tracking-wide",
                      expiryBadge.isUrgent
                        ? "border-amber-200 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                        : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
                    )}
                  >
                    <Clock className="h-3 w-3 shrink-0" />
                    {expiryBadge.label}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <Shield className="h-3 w-3" />
                  Consent-first verification
                </span>
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Zero spam guarantee
              </span>
            </div>

            {/* Title */}
            <div className="space-y-1.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                {recruiter.name} wants to refer you to {mandate.organization.name}
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Nothing is shared with {mandate.organization.name} unless you explicitly click{" "}
                <strong className="font-semibold text-slate-900 dark:text-slate-200">Approve &amp; share profile</strong> below.
              </p>
            </div>

            {/* Role summary panel (CTC only, never rewards) */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#D5E5DB] bg-[#F6FBF8] p-4 sm:flex-row sm:items-center dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E3F2B] dark:text-emerald-300">
                  <Building2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {mandate.organization.name}
                    {mandate.organization.industry &&
                    mandate.organization.industry.toLowerCase() !== "general"
                      ? ` · ${mandate.organization.industry}`
                      : ""}
                  </span>
                </div>
                <h2 className="text-lg font-bold leading-snug text-slate-900 dark:text-slate-100">
                  {mandate.title}
                </h2>
                {metaParts.length > 0 && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    {mandate.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 shrink-0" />
                        {mandate.location}
                      </span>
                    )}
                    {mandate.workModel && (
                      <span className="inline-flex items-center gap-1">
                        <Briefcase className="h-3 w-3 shrink-0" />
                        {mandate.workModel}
                      </span>
                    )}
                    {mandate.department && <span>· {mandate.department}</span>}
                    {experienceLabel && <span>· {experienceLabel}</span>}
                  </p>
                )}
              </div>
              {compensationLabel && (
                <div className="shrink-0 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-bold text-[#0E3F2B] sm:self-center dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-300">
                  {compensationLabel} CTC
                </div>
              )}
            </div>

            {/* Recruiter attribution + endorsement note */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-600 to-emerald-700 text-sm font-bold text-white">
                  {recruiter.name?.[0] ?? "S"}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {recruiter.name}
                    </span>
                    {recruiter.isVerified && (
                      <BadgeCheck className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    )}
                  </div>
                  {recruiter.headline && (
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {recruiter.headline}
                    </p>
                  )}
                </div>
                <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Talent scout
                </span>
              </div>
              {referral.recruiterNote && (
                <p className="mt-3 border-l-2 border-emerald-300 pl-3 text-sm italic leading-relaxed text-slate-600 dark:border-emerald-800 dark:text-slate-400">
                  &ldquo;{referral.recruiterNote}&rdquo;
                </p>
              )}
            </div>

            <OrganizationOverviewCard
              organization={mandate.organization}
              variant="compact"
            />

            {/* What will be shared */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  What will be shared upon approval
                </span>
              </div>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-400">
                {[
                  `Your profile and uploaded resume PDF will be shared with ${mandate.organization.name}`,
                  "The talent scout will be credited if you are hired through this referral",
                  "You can withdraw this consent at any time before an offer is made",
                  "Your personal data will be handled per our Privacy Policy",
                ].map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {consent && consent.status !== "PENDING" ? (
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-center dark:border-slate-800 dark:bg-slate-950">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {consent.status === "ACCEPTED"
                    ? "You have already accepted this referral."
                    : consent.status === "DECLINED"
                      ? "You have already declined this referral."
                      : "This referral consent link has expired."}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {consent.status === "EXPIRED"
                    ? "Ask the talent scout to resend a fresh referral link, or apply directly on the job board."
                    : "No further action is required."}
                </p>
              </div>
            ) : (
              <>
                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    {error}
                  </div>
                )}

                <div className="flex flex-col gap-3 pt-1 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => handleRespond(false)}
                    disabled={responding}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {responding ? (
                      <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                    ) : (
                      "Decline referral"
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(true)}
                    disabled={responding}
                    className="flex-[1.5] rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-50 dark:hover:bg-emerald-600"
                  >
                    {responding ? (
                      <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                    ) : (
                      "Approve & share profile ✓"
                    )}
                  </button>
                </div>

                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  By clicking &ldquo;Approve &amp; share profile&rdquo;, you agree to our{" "}
                  <a href="/privacy-policy" className="text-emerald-700 underline dark:text-emerald-400">
                    Privacy Policy
                  </a>{" "}
                  and{" "}
                  <a href="/terms-of-service" className="text-emerald-700 underline dark:text-emerald-400">
                    Terms of Service
                  </a>
                  .
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
