"use client";

import { useEffect, useState } from "react";
import {
  getPendingConsents,
  getMyApplications,
  respondToConsent,
  withdrawReferralConsent,
} from "@/lib/marketplace-api";
import { formatCompensationRange } from "@/lib/mandate-utils";
import {
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  Building2,
  MapPin,
  Users,
  ArrowLeft,
  Shield,
  ArrowRight,
  Briefcase,
  BadgeCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toaster";
import { formatDistanceToNow } from "date-fns";
import { getReferralStatusMeta } from "@/lib/referral-status";
import { ReferralProgressBar } from "@/components/marketplace/referral-progress-bar";
import { CandidateOfferActions } from "@/components/candidate/candidate-offer-actions";
import { VerifyEmailNotice } from "@/components/candidate/verify-email-notice";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";

function formatConsentExpiry(expiresAt: string): {
  label: string;
  isUrgent: boolean;
} {
  const diffMs = Math.max(0, new Date(expiresAt).getTime() - Date.now());
  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (totalHours <= 0) {
    return { label: "Pending consent · Expires today", isUrgent: true };
  }
  if (days >= 1) {
    return {
      label: `Pending consent · Expires in ${days}d ${hours}h`,
      isUrgent: days <= 1,
    };
  }
  return { label: `Pending consent · Expires in ${hours}h`, isUrgent: true };
}

export default function CandidateReferralsPage() {
  const router = useRouter();
  const [consents, setConsents] = useState<any[]>([]);
  const [acceptedReferrals, setAcceptedReferrals] = useState<any[]>([]);
  const [needsVerifiedEmail, setNeedsVerifiedEmail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [respondingTo, setRespondingTo] = useState<string | null>(null);
  const [withdrawingReferralId, setWithdrawingReferralId] = useState<string | null>(null);
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();
        const [pendingConsents, appsData] = await Promise.all([
          getPendingConsents(accessToken).catch(() => []),
          getMyApplications(accessToken).catch(() => ({ applications: [], referrals: [] })),
        ]);
        setConsents(pendingConsents || []);
        setAcceptedReferrals(appsData?.referrals || []);
        setNeedsVerifiedEmail(appsData?.emailVerificationRequired === true);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleRespond = async (consentToken: string, accepted: boolean) => {
    setRespondingTo(consentToken);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await respondToConsent(consentToken, accepted);
      setConsents((prev) => prev.filter((c) => c.consentToken !== consentToken));
      window.dispatchEvent(new Event("questedge:refresh-counts"));
      if (accepted) {
        const appsData = await getMyApplications(accessToken).catch(() => null);
        if (appsData?.referrals) {
          setAcceptedReferrals(appsData.referrals);
        }
      }
      toast.success(
        accepted
          ? "Referral accepted! Talent scout ownership lock is active."
          : "Referral declined.",
      );
    } catch (err) {
      console.error(err);
      toast.error("Failed to respond to referral. Please try again.");
    } finally {
      setRespondingTo(null);
    }
  };

  const handleWithdrawAcceptedReferral = async (referralId: string) => {
    setWithdrawingReferralId(referralId);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await withdrawReferralConsent(accessToken, referralId);
      setAcceptedReferrals((prev) => prev.filter((r) => r.id !== referralId));
      window.dispatchEvent(new Event("questedge:refresh-counts"));
      toast.success("Referral consent withdrawn.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to withdraw referral consent");
    } finally {
      setWithdrawingReferralId(null);
    }
  };

  const totalActive = consents.length + acceptedReferrals.length;

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* ── Light Evergreen Editorial Header ──────────────────── */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto max-w-5xl px-6 py-7">
          <button
            type="button"
            onClick={() => router.push("/candidate/dashboard")}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
          </button>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400">
                  CONSENT-FIRST PRIVACY
                </span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                Referral requests &amp; pipeline
              </h1>
              <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
                No company sees your profile or resume without your explicit approval.
              </p>
            </div>

            {consents.length > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-amber-200 bg-amber-100 px-3.5 py-1.5 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                <span className="h-2 w-2 rounded-full bg-amber-700 dark:bg-amber-300" />
                {consents.length} pending consent{consents.length === 1 ? "" : "s"}
              </span>
            ) : totalActive > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {acceptedReferrals.length} active referral{acceptedReferrals.length === 1 ? "" : "s"}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-5xl space-y-8 px-6 py-8">
        {needsVerifiedEmail && <VerifyEmailNotice />}
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="text-center">
              <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-emerald-600" />
              <p className="text-sm text-slate-500 dark:text-slate-400">Loading your referrals...</p>
            </div>
          </div>
        ) : consents.length === 0 && acceptedReferrals.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xs sm:p-14 dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-100 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400">
              <Users className="h-8 w-8" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">No Referrals Yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              When verified talent scouts discover your profile and refer you for an opportunity, their
              consent requests will appear right here for your approval.
            </p>

            <div className="mx-auto my-8 flex max-w-lg flex-col items-center justify-center gap-4 md:flex-row">
              {[
                { step: "1", label: "Scout Refers You" },
                { step: "2", label: "You Review & Consent" },
                { step: "3", label: "Priority Review" },
              ].map(({ step, label }, i) => (
                <div key={step} className="flex items-center gap-3">
                  {i > 0 && <div className="hidden h-px w-8 bg-slate-200 md:block dark:bg-slate-700" />}
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400">
                      {step}
                    </div>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => router.push("/candidate/jobs")}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 dark:hover:bg-emerald-600"
            >
              Browse Open Jobs <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-8">
            {/* ── Pending Consent Requests ───────────────────────── */}
            {consents.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
                    Pending Consent Requests
                    <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                      {consents.length}
                    </span>
                  </h2>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Requires your explicit approval
                  </span>
                </div>

                <div className="space-y-4">
                  {consents.map((consent) => {
                    const mandate = consent.referral?.mandate;
                    const recruiter = consent.referral?.recruiter;
                    const companyName = mandate?.organization?.name || "the company";
                    const expiry = consent.expiresAt ? formatConsentExpiry(consent.expiresAt) : null;
                    const ctcLabel = formatCompensationRange(
                      mandate?.compensationMin,
                      mandate?.compensationMax,
                      mandate?.currency,
                    );
                    const isResponding = respondingTo === consent.consentToken;

                    return (
                      <div
                        key={consent.id}
                        className="rounded-2xl border border-amber-300/90 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm dark:border-amber-800/70 dark:bg-slate-900"
                      >
                        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
                          <div className="min-w-0 flex-1 space-y-3.5">
                            {/* Top pills + CTC */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2.5">
                                {expiry && (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                      expiry.isUrgent
                                        ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                                        : "border-amber-200 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                                    }`}
                                  >
                                    <Clock className="h-3 w-3 shrink-0" />
                                    {expiry.label}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                                  Scout:{" "}
                                  <strong className="font-semibold text-slate-900 dark:text-slate-200">
                                    {recruiter?.name || "Talent Scout"}
                                  </strong>
                                  {recruiter?.isVerified && (
                                    <span className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400">
                                      <BadgeCheck className="h-3.5 w-3.5" />
                                      <span className="text-[11px] font-semibold">Verified</span>
                                    </span>
                                  )}
                                </span>
                              </div>
                              {ctcLabel && (
                                <span className="font-mono text-xs font-bold text-[#0E3F2B] dark:text-emerald-300">
                                  {ctcLabel} CTC
                                </span>
                              )}
                            </div>

                            {/* Role & Company */}
                            <div>
                              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                {mandate?.title ?? "Job Opportunity"} at {companyName}
                              </h3>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                                {mandate?.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                                    {mandate.location}
                                  </span>
                                )}
                                {mandate?.workModel && (
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    {mandate.workModel}
                                  </span>
                                )}
                                <span>
                                  Shares your resume PDF, work summary, and contact info only with{" "}
                                  {companyName}&apos;s hiring team.
                                </span>
                              </div>
                            </div>

                            {consent.referral?.recruiterNote && (
                              <p className="border-l-2 border-emerald-200 pl-3 text-xs italic leading-relaxed text-slate-600 dark:border-emerald-800 dark:text-slate-400">
                                &ldquo;{consent.referral.recruiterNote}&rdquo;
                              </p>
                            )}

                            <OrganizationOverviewCard
                              organization={mandate?.organization}
                              variant="compact"
                            />
                          </div>

                          {/* Consent Actions */}
                          <div className="flex shrink-0 flex-row items-center gap-2.5 lg:pt-6">
                            <button
                              type="button"
                              disabled={isResponding}
                              onClick={() => handleRespond(consent.consentToken, false)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                            >
                              {isResponding ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <XCircle className="h-4 w-4" />
                              )}
                              Decline
                            </button>
                            <button
                              type="button"
                              disabled={isResponding}
                              onClick={() => handleRespond(consent.consentToken, true)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 disabled:opacity-50 dark:hover:bg-emerald-600"
                            >
                              {isResponding ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              Approve &amp; share profile
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ── Active Pipeline & Consents Section ────────────── */}
            {acceptedReferrals.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
                    Active pipeline &amp; consents
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                      {acceptedReferrals.length} Active
                    </span>
                  </h2>
                  <Link
                    href="/candidate/applications"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                  >
                    All Applications <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="space-y-4">
                  {acceptedReferrals.map((ref) => {
                    const statusMeta = getReferralStatusMeta(ref.status || "CANDIDATE_ACCEPTED");
                    const isHired = ref.status === "HIRED" || ref.status === "SELECTED";
                    const formattedDate = ref.updatedAt
                      ? formatDistanceToNow(new Date(ref.updatedAt), { addSuffix: true })
                      : ref.createdAt
                      ? formatDistanceToNow(new Date(ref.createdAt), { addSuffix: true })
                      : "recently";

                    return (
                      <div
                        key={ref.id}
                        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start gap-4">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-lg font-bold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400">
                            {ref.mandate?.organization?.name?.[0] ?? "C"}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                                  {ref.mandate?.title ?? "Position"}
                                </h3>
                                <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-600 dark:text-slate-400">
                                  <span className="flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                                    <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    {ref.mandate?.organization?.name ?? "Company"}
                                  </span>
                                  {ref.mandate?.location && (
                                    <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                      <MapPin className="h-3.5 w-3.5" />
                                      {ref.mandate.location}
                                    </span>
                                  )}
                                  {ref.mandate?.workModel && (
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                      {ref.mandate.workModel}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.color}`}
                              >
                                {isHired && <CheckCircle2 className="mr-1 h-3.5 w-3.5 shrink-0" />}
                                {statusMeta.label}
                              </span>
                            </div>

                            <ReferralProgressBar status={ref.status} />

                            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                              {ref.recruiter?.name && (
                                <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950">
                                  <div className="flex h-6 w-6 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-xs font-bold text-teal-700 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300">
                                    {ref.recruiter.name[0]}
                                  </div>
                                  <span className="text-xs text-slate-600 dark:text-slate-400">
                                    Scout:{" "}
                                    <strong className="text-slate-900 dark:text-slate-200">
                                      {ref.recruiter.name}
                                    </strong>
                                  </span>
                                </div>
                              )}
                              <div className="ml-auto flex flex-wrap items-center gap-3">
                                <CandidateOfferActions offer={ref.offer} />
                                {!["SELECTED", "HIRED", "REJECTED", "CANDIDATE_DECLINED", "WITHDRAWN"].includes(
                                  ref.status,
                                ) && (
                                  <button
                                    type="button"
                                    disabled={withdrawingReferralId === ref.id}
                                    onClick={() => setConfirmWithdrawId(ref.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                                  >
                                    {withdrawingReferralId === ref.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <XCircle className="h-3 w-3" />
                                    )}
                                    Withdraw consent
                                  </button>
                                )}
                                <div className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
                                  <Clock className="h-3 w-3" />
                                  Updated {formattedDate}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ── Direct Job Applications Link ─────────────────── */}
            <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  <Briefcase className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Direct Job Applications
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Track roles you applied for directly without a talent scout referral.
                  </p>
                </div>
              </div>
              <Link
                href="/candidate/applications"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                View Applications <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmWithdrawId !== null}
        onClose={() => setConfirmWithdrawId(null)}
        onConfirm={() => {
          if (!confirmWithdrawId) return;
          setConfirmWithdrawId(null);
          void handleWithdrawAcceptedReferral(confirmWithdrawId);
        }}
        variant="danger"
        title="Withdraw your referral consent?"
        description="This releases the talent scout's claim on this opportunity before any offer is made."
        confirmLabel="Withdraw Consent"
      />
    </div>
  );
}
