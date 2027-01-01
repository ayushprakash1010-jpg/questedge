"use client";

import { useEffect, useState, useCallback } from "react";
import {
  getMyApplications,
  withdrawDirectApplication,
  withdrawReferralConsent,
} from "@/lib/marketplace-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toaster";
import {
  Loader2,
  ArrowLeft,
  Briefcase,
  Building2,
  MapPin,
  Clock,
  CheckCircle2,
  Sparkles,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { CardGridSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";
import { getApplicationStatusMeta, getReferralStatusMeta } from "@/lib/referral-status";
import { ReferralProgressBar } from "@/components/marketplace/referral-progress-bar";
import { CandidateOfferActions } from "@/components/candidate/candidate-offer-actions";
import { VerifyEmailNotice } from "@/components/candidate/verify-email-notice";

export default function CandidateApplicationsPage() {
  const router = useRouter();
  const [data, setData] = useState<{
    applications: any[];
    referrals: any[];
    emailVerificationRequired?: boolean;
  }>({
    applications: [],
    referrals: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState<{
    type: "application" | "referral";
    id: string;
  } | null>(null);

  const fetchApplications = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const res = await getMyApplications(accessToken);
      setData(res || { applications: [], referrals: [] });
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to load application history.");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleWithdrawDirect = async (applicationId: string) => {
    try {
      setWithdrawingId(applicationId);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await withdrawDirectApplication(accessToken, applicationId);
      toast.success("Application withdrawn.");
      window.dispatchEvent(new Event("questedge:refresh-counts"));
      await fetchApplications();
    } catch (err: any) {
      toast.error(err?.message || "Failed to withdraw application");
    } finally {
      setWithdrawingId(null);
    }
  };

  const handleWithdrawReferral = async (referralId: string) => {
    try {
      setWithdrawingId(referralId);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await withdrawReferralConsent(accessToken, referralId);
      toast.success("Referral consent withdrawn.");
      window.dispatchEvent(new Event("questedge:refresh-counts"));
      await fetchApplications();
    } catch (err: any) {
      toast.error(err?.message || "Failed to withdraw referral consent");
    } finally {
      setWithdrawingId(null);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  const total = (data.applications?.length || 0) + (data.referrals?.length || 0);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-16">
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-6">
        <div className="max-w-4xl mx-auto">
          <button
            onClick={() => router.push("/candidate/dashboard")}
            className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 mb-4 font-medium transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Dashboard
          </button>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                My Applications & Referrals
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Track the status of your direct applications and accepted referrals.
              </p>
            </div>
            {total > 0 && (
              <span className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 font-semibold text-sm px-3 py-1.5 rounded-full">
                {total} Active
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        {/* Error state */}
        {error && (
          <ErrorBanner
            message={error}
            onRetry={fetchApplications}
          />
        )}

        {data.emailVerificationRequired && <VerifyEmailNotice />}

        {loading ? (
          <div className="space-y-4">
            <CardGridSkeleton count={2} columns={1} />
          </div>
        ) : total === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <MarketplaceEmptyState
              preset="applications"
              primaryAction={{
                label: "Browse Open Jobs",
                href: "/candidate/jobs",
                icon: Briefcase,
              }}
            />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Direct Applications */}
            {data.applications && data.applications.length > 0 && (
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-4">
                  Direct Applications
                </h2>
                <div className="space-y-4">
                  {data.applications.map((app) => {
                    const statusMeta = getApplicationStatusMeta(app.status || "ACTIVE");
                    return (
                    <div
                      key={app.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs flex items-start gap-4 hover:shadow-sm transition-shadow"
                    >
                      <div className="w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 flex items-center justify-center text-xl font-bold text-slate-700 dark:text-slate-300 shrink-0">
                        {(app.mandate ?? app.hiringPlan)?.organization?.name?.[0] ?? "J"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
                              {(app.mandate ?? app.hiringPlan)?.title}
                            </h3>
                            <div className="flex items-center gap-3 mt-1 text-sm text-slate-500 dark:text-slate-400 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Building2 className="h-3.5 w-3.5" />{" "}
                                {(app.mandate ?? app.hiringPlan)?.organization?.name}
                              </span>
                              {app.mandate?.location && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5" />{" "}
                                  {app.mandate.location}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${statusMeta.color}`}>
                            {statusMeta.label}
                          </span>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-500">
                          <span className="flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5" />
                            Applied {app.appliedAt ? formatDistanceToNow(new Date(app.appliedAt)) : "recently"} ago
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <CandidateOfferActions offer={app.offer} />
                            {(app.status === "ACTIVE" || app.status === "ON_HOLD") && (
                              <button
                                type="button"
                                disabled={withdrawingId === app.id}
                                onClick={() => setConfirmWithdraw({ type: "application", id: app.id })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:border-red-200 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
                              >
                                {withdrawingId === app.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <XCircle className="h-3 w-3" />
                                )}
                                Withdraw Application
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Accepted Referrals */}
            {data.referrals && data.referrals.length > 0 && (
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-4 mt-8">
                  Accepted Referrals
                </h2>
                <div className="space-y-4">
                  {data.referrals.map((ref) => {
                    const statusMeta = getReferralStatusMeta(ref.status || "CANDIDATE_ACCEPTED");
                    return (
                    <div
                      key={ref.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs flex items-start gap-4 hover:shadow-sm transition-shadow"
                    >
                      <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-xl font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                        {ref.mandate?.organization?.name?.[0] ?? "C"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
                              {ref.mandate?.title ?? "Position"}
                            </h3>
                            <div className="flex items-center gap-3 mt-1 text-sm text-slate-500 dark:text-slate-400 flex-wrap">
                              <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                                <Building2 className="h-3.5 w-3.5" />{" "}
                                {ref.mandate?.organization?.name ?? "Company"}
                              </span>
                              {ref.mandate?.location && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5" />{" "}
                                  {ref.mandate.location}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${statusMeta.color}`}>
                              {statusMeta.label}
                            </span>
                          </div>
                        </div>
                        <ReferralProgressBar status={ref.status} />
                        <div className="mt-5 bg-slate-50 dark:bg-slate-950 rounded-xl p-3 border border-slate-100 dark:border-slate-800 inline-block">
                          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            Referred by
                          </p>
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-300 font-bold text-xs">
                              {ref.recruiter?.name?.[0] ?? "R"}
                            </div>
                            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                              {ref.recruiter?.name ?? "Talent Scout"}
                            </span>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-500">
                          <span className="flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5" />
                            Updated {ref.updatedAt ? formatDistanceToNow(new Date(ref.updatedAt)) : ref.createdAt ? formatDistanceToNow(new Date(ref.createdAt)) : "recently"} ago
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <CandidateOfferActions offer={ref.offer} />
                            {!["SELECTED", "HIRED", "REJECTED", "CANDIDATE_DECLINED", "WITHDRAWN"].includes(ref.status) && (
                              <button
                                type="button"
                                disabled={withdrawingId === ref.id}
                                onClick={() => setConfirmWithdraw({ type: "referral", id: ref.id })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:border-red-200 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
                              >
                                {withdrawingId === ref.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <XCircle className="h-3 w-3" />
                                )}
                                Withdraw Consent
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmWithdraw !== null}
        onClose={() => setConfirmWithdraw(null)}
        onConfirm={() => {
          if (!confirmWithdraw) return;
          setConfirmWithdraw(null);
          if (confirmWithdraw.type === "application") {
            void handleWithdrawDirect(confirmWithdraw.id);
          } else {
            void handleWithdrawReferral(confirmWithdraw.id);
          }
        }}
        variant="danger"
        title={
          confirmWithdraw?.type === "referral"
            ? "Withdraw your referral consent?"
            : "Withdraw this application?"
        }
        description={
          confirmWithdraw?.type === "referral"
            ? "This releases the talent scout's exclusivity claim for this role."
            : "You can still re-apply later if the role remains open."
        }
        confirmLabel={
          confirmWithdraw?.type === "referral" ? "Withdraw Consent" : "Withdraw Application"
        }
      />
    </div>
  );
}
