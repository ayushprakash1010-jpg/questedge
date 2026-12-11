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
  Loader2, CheckCircle2, XCircle, Clock, Building2, MapPin,
  Users, ArrowLeft, Sparkles, Shield, TrendingUp, ArrowRight, Briefcase
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { formatDistanceToNow } from "date-fns";
import { getReferralStatusMeta } from "@/lib/referral-status";
import { ReferralProgressBar } from "@/components/marketplace/referral-progress-bar";
import { CandidateOfferActions } from "@/components/candidate/candidate-offer-actions";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";

export default function CandidateReferralsPage() {
  const router = useRouter();
  const [consents, setConsents] = useState<any[]>([]);
  const [acceptedReferrals, setAcceptedReferrals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [respondingTo, setRespondingTo] = useState<string | null>(null);
  const [withdrawingReferralId, setWithdrawingReferralId] = useState<string | null>(null);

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
      toast.success(accepted ? "Referral accepted! Talent scout ownership lock is active." : "Referral declined.");
    } catch (err) {
      console.error(err);
      toast.error("Failed to respond to referral. Please try again.");
    } finally {
      setRespondingTo(null);
    }
  };

  const handleWithdrawAcceptedReferral = async (referralId: string) => {
    if (
      !window.confirm(
        "Withdraw your referral consent? This releases the talent scout's claim on this opportunity before any offer is made.",
      )
    ) {
      return;
    }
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-16">
      {/* ── Premium Dark Hero Banner ────────────────────────── */}
      <div className="relative overflow-hidden bg-slate-900 px-6 py-10 md:py-14">
        {/* Background Effects */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-emerald-500/20 via-slate-900 to-slate-900" />
        <div className="absolute -left-20 -top-20 h-[300px] w-[300px] rounded-full bg-emerald-500/10 blur-[80px]" />
        <div className="absolute right-10 bottom-0 h-[200px] w-[200px] rounded-full bg-teal-500/8 blur-[60px]" />

        <div className="relative mx-auto max-w-4xl">
          <button
            onClick={() => router.push("/candidate/dashboard")}
            className="flex items-center gap-1.5 text-sm text-slate-400 dark:text-slate-500 hover:text-slate-200 mb-5 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Dashboard
          </button>
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30">
                  <Shield className="h-4 w-4" />
                </div>
                <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider">Referral Center</span>
              </div>
              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white mb-2">
                My <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-400">Referrals</span>
              </h1>
              <p className="text-slate-400 dark:text-slate-500 text-sm md:text-base max-w-xl">
                Manage consent requests from talent scouts and track the status of top companies you&apos;ve been referred to.
              </p>
            </div>
            {consents.length > 0 ? (
              <span className="shrink-0 inline-flex items-center gap-1.5 bg-amber-500/20 text-amber-400 font-semibold text-sm px-3.5 py-1.5 rounded-full ring-1 ring-amber-500/30">
                <div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                {consents.length} pending consent
              </span>
            ) : totalActive > 0 ? (
              <span className="shrink-0 inline-flex items-center gap-1.5 bg-emerald-500/20 text-emerald-400 font-semibold text-sm px-3.5 py-1.5 rounded-full ring-1 ring-emerald-500/30">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                {acceptedReferrals.length} active referral{acceptedReferrals.length === 1 ? "" : "s"}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-6 py-8 space-y-8">
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="text-center">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-500 mx-auto mb-3" />
              <p className="text-sm text-slate-400 dark:text-slate-500">Loading your referrals...</p>
            </div>
          </div>
        ) : consents.length === 0 && acceptedReferrals.length === 0 ? (
          /* Empty state when truly no referrals exist */
          <div className="relative overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 md:p-16 text-center shadow-sm">
            <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-50 dark:bg-emerald-950/40 rounded-full blur-3xl -mr-16 -mt-16 opacity-60" />
            <div className="absolute bottom-0 left-0 w-40 h-40 bg-teal-50 dark:bg-teal-950/40 rounded-full blur-3xl -ml-12 -mb-12 opacity-60" />
            
            <div className="relative">
              <div className="relative mx-auto w-24 h-24 mb-6">
                <div className="absolute inset-0 bg-emerald-100 dark:bg-emerald-900/40 rounded-3xl rotate-6 scale-105 opacity-40" />
                <div className="absolute inset-0 bg-teal-50 dark:bg-teal-950/40 rounded-3xl -rotate-3 scale-102 opacity-60" />
                <div className="relative w-24 h-24 bg-gradient-to-br from-emerald-50 dark:from-emerald-950/40 to-teal-50 dark:to-teal-950/30 rounded-3xl flex items-center justify-center border border-emerald-100 dark:border-emerald-900/60 shadow-inner">
                  <Users className="h-10 w-10 text-emerald-400" />
                </div>
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-2">No referrals yet</h3>
              <p className="text-slate-500 dark:text-slate-400 mb-8 max-w-sm mx-auto">
                When a talent scout refers you to a company, you&apos;ll see their request here to review, accept, and track.
              </p>

              {/* How it works - mini steps */}
              <div className="flex flex-col md:flex-row items-center justify-center gap-4 mb-8">
                {[
                  { step: "1", label: "Complete your profile", icon: Sparkles },
                  { step: "2", label: "Get discovered by talent scouts", icon: TrendingUp },
                  { step: "3", label: "Accept & get referred", icon: CheckCircle2 },
                ].map(({ step, label }, i) => (
                  <div key={step} className="flex items-center gap-3">
                    {i > 0 && <div className="hidden md:block w-8 h-px bg-slate-200 dark:bg-slate-700" />}
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {step}
                      </div>
                      <span className="text-sm text-slate-600 dark:text-slate-400 font-medium">{label}</span>
                    </div>
                  </div>
                ))}
              </div>

              <button
                onClick={() => router.push("/candidate/jobs")}
                className="inline-flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg shadow-emerald-200 hover:shadow-emerald-300 hover:-translate-y-0.5"
              >
                Browse Open Jobs <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            {/* ── Pending Consents Section ──────────────────────── */}
            {consents.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    Pending Consent Requests
                    <span className="bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 text-xs px-2.5 py-0.5 rounded-full font-semibold">
                      {consents.length}
                    </span>
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Requires your approval</span>
                </div>

                <div className="space-y-4">
                  {consents.map((consent) => {
                    const mandate = consent.referral?.mandate;
                    const recruiter = consent.referral?.recruiter;
                    const daysLeft = Math.max(
                      0,
                      Math.ceil((new Date(consent.expiresAt).getTime() - Date.now()) / 86400000)
                    );
                    const isResponding = respondingTo === consent.consentToken;

                    return (
                      <div key={consent.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex items-start gap-4">
                          <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-xl font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                            {mandate?.organization?.name?.[0] ?? "?"}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">{mandate?.title ?? "Job Opportunity"}</h3>
                                <div className="flex items-center gap-3 mt-1 text-sm text-slate-500 dark:text-slate-400 flex-wrap">
                                  <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                                    <Building2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                                    {mandate?.organization?.name}
                                  </span>
                                  {mandate?.location && (
                                    <span className="flex items-center gap-1">
                                      <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                                      {mandate.location}
                                    </span>
                                  )}
                                  {mandate?.workModel && (
                                    <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs px-2 py-0.5 rounded-full">
                                      {mandate.workModel}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full border ${
                                daysLeft <= 2
                                  ? "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800"
                                  : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                              }`}>
                                <Clock className="h-3 w-3" />
                                {daysLeft === 0 ? "Expires today" : `${daysLeft} days left`}
                              </span>
                            </div>

                            <OrganizationOverviewCard
                              organization={mandate?.organization}
                              variant="compact"
                              className="mt-3"
                            />

                            <div className="mt-3 bg-slate-50 dark:bg-slate-950 rounded-xl p-3 border border-slate-100 dark:border-slate-800">
                              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">Referred by</p>
                              <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-full bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-300 font-bold text-xs">
                                  {recruiter?.name?.[0] ?? "R"}
                                </div>
                                <div>
                                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{recruiter?.name}</p>
                                  {recruiter?.headline && (
                                    <p className="text-xs text-slate-400 dark:text-slate-500">{recruiter.headline}</p>
                                  )}
                                </div>
                                {recruiter?.isVerified && (
                                  <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400 ml-auto" />
                                )}
                              </div>
                            </div>

                            {formatCompensationRange(
                              mandate?.compensationMin,
                              mandate?.compensationMax,
                              mandate?.currency,
                            ) && (
                              <div className="mt-3 flex items-center gap-2 text-xs">
                                <span className="inline-flex items-center rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                  {formatCompensationRange(
                                    mandate?.compensationMin,
                                    mandate?.compensationMax,
                                    mandate?.currency,
                                  )}{" "}
                                  CTC
                                </span>
                              </div>
                            )}

                            <div className="flex gap-3 mt-4">
                              <button
                                disabled={isResponding}
                                onClick={() => handleRespond(consent.consentToken, false)}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-red-200 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 dark:hover:text-red-400 text-sm font-medium transition-colors disabled:opacity-50"
                              >
                                {isResponding ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                                Decline
                              </button>
                              <button
                                disabled={isResponding}
                                onClick={() => handleRespond(consent.consentToken, true)}
                                className="flex items-center gap-1.5 px-6 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium transition-colors shadow-sm disabled:opacity-50"
                              >
                                {isResponding ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                Accept Referral
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ── Active & Accepted Referrals Section ───────────── */}
            {acceptedReferrals.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    Companies You&apos;ve Been Referred To
                    <span className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 text-xs px-2.5 py-0.5 rounded-full font-semibold">
                      {acceptedReferrals.length} Active
                    </span>
                  </h2>
                  <Link
                    href="/candidate/applications"
                    className="text-xs text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 font-semibold flex items-center gap-1"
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
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs hover:shadow-sm transition-all"
                      >
                        <div className="flex items-start gap-4">
                          <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-xl font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                            {ref.mandate?.organization?.name?.[0] ?? "C"}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              <div>
                                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
                                  {ref.mandate?.title ?? "Position"}
                                </h3>
                                <div className="flex items-center gap-3 mt-1 text-sm text-slate-600 dark:text-slate-400 flex-wrap">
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
                                    <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs px-2 py-0.5 rounded-full">
                                      {ref.mandate.workModel}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${statusMeta.color}`}
                              >
                                {isHired && <CheckCircle2 className="h-3.5 w-3.5 mr-1 shrink-0" />}{statusMeta.label}
                              </span>
                            </div>

                            <ReferralProgressBar status={ref.status} />

                            <div className="mt-5 flex items-center justify-between flex-wrap gap-3">
                              {ref.recruiter?.name && (
                                <div className="bg-slate-50 dark:bg-slate-950 rounded-xl px-3 py-2 border border-slate-100 dark:border-slate-800 flex items-center gap-2">
                                  <div className="w-6 h-6 rounded-full bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-300 font-bold text-xs">
                                    {ref.recruiter.name[0]}
                                  </div>
                                  <span className="text-xs text-slate-500 dark:text-slate-400">
                                    Referred by <strong className="text-slate-800 dark:text-slate-200">{ref.recruiter.name}</strong>
                                  </span>
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-3 ml-auto">
                                <CandidateOfferActions offer={ref.offer} />
                                {!["SELECTED", "HIRED", "REJECTED", "CANDIDATE_DECLINED", "WITHDRAWN"].includes(ref.status) && (
                                  <button
                                    type="button"
                                    disabled={withdrawingReferralId === ref.id}
                                    onClick={() => handleWithdrawAcceptedReferral(ref.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:border-red-200 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
                                  >
                                    {withdrawingReferralId === ref.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <XCircle className="h-3 w-3" />
                                    )}
                                    Withdraw Consent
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

            {/* ── Link to Direct Applications ───────────────────── */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-400 shrink-0">
                  <Briefcase className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Direct Job Applications</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Track roles you applied for directly without a talent scout referral.
                  </p>
                </div>
              </div>
              <Link
                href="/candidate/applications"
                className="shrink-0 inline-flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 font-semibold text-xs px-4 py-2 rounded-lg transition-colors"
              >
                View Applications <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
