"use client";

import { useEffect, useState, useCallback } from "react";
import {
  getMyApplications,
  withdrawDirectApplication,
  withdrawReferralConsent,
} from "@/lib/marketplace-api";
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
  FileText,
  ArrowRight,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { CardGridSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";
import { getApplicationStatusMeta, getReferralStatusMeta } from "@/lib/referral-status";
import { ReferralProgressBar } from "@/components/marketplace/referral-progress-bar";

export default function CandidateApplicationsPage() {
  const router = useRouter();
  const [data, setData] = useState<{ applications: any[]; referrals: any[] }>({
    applications: [],
    referrals: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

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
    if (!window.confirm("Withdraw this application? You can still re-apply later if the role remains open.")) {
      return;
    }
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
    if (!window.confirm("Withdraw your referral consent? This releases the recruiter's exclusivity claim for this role.")) {
      return;
    }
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
    <div className="min-h-screen bg-slate-50 pb-16">
      <div className="bg-white border-b border-slate-200 px-6 py-6">
        <div className="max-w-4xl mx-auto">
          <button
            onClick={() => router.push("/candidate/dashboard")}
            className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-4 font-medium transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Dashboard
          </button>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                My Applications & Referrals
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Track the status of your direct applications and accepted referrals.
              </p>
            </div>
            {total > 0 && (
              <span className="bg-emerald-100 text-emerald-700 font-semibold text-sm px-3 py-1.5 rounded-full">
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

        {loading ? (
          <div className="space-y-4">
            <CardGridSkeleton count={2} columns={1} />
          </div>
        ) : total === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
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
                <h2 className="text-lg font-semibold text-slate-900 mb-4">
                  Direct Applications
                </h2>
                <div className="space-y-4">
                  {data.applications.map((app) => {
                    const statusMeta = getApplicationStatusMeta(app.status || "ACTIVE");
                    return (
                    <div
                      key={app.id}
                      className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex items-start gap-4 hover:shadow-sm transition-shadow"
                    >
                      <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center text-xl font-bold text-slate-700 shrink-0">
                        {app.mandate?.organization?.name?.[0] ?? "J"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-bold text-slate-900 text-base">
                              {app.mandate?.title}
                            </h3>
                            <div className="flex items-center gap-3 mt-1 text-sm text-slate-500 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Building2 className="h-3.5 w-3.5" />{" "}
                                {app.mandate?.organization?.name}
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
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                          <span className="flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5" />
                            Applied {app.appliedAt ? formatDistanceToNow(new Date(app.appliedAt)) : "recently"} ago
                          </span>
                          <div className="flex items-center gap-2">
                            {app.offer?.candidateToken && (
                              <Link
                                href={`/offer/${app.offer.candidateToken}`}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  app.offer.status === "SENT" || app.offer.status === "VIEWED"
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                    : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                {app.offer.status === "SENT" || app.offer.status === "VIEWED"
                                  ? "Review & Sign Offer"
                                  : app.offer.status === "ACCEPTED"
                                  ? "View Accepted Offer"
                                  : "View Offer"}
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                            )}
                            {(app.status === "ACTIVE" || app.status === "ON_HOLD") && (
                              <button
                                type="button"
                                disabled={withdrawingId === app.id}
                                onClick={() => handleWithdrawDirect(app.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-50"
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
                <h2 className="text-lg font-semibold text-slate-900 mb-4 mt-8">
                  Accepted Referrals
                </h2>
                <div className="space-y-4">
                  {data.referrals.map((ref) => {
                    const statusMeta = getReferralStatusMeta(ref.status || "CANDIDATE_ACCEPTED");
                    return (
                    <div
                      key={ref.id}
                      className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex items-start gap-4 hover:shadow-sm transition-shadow"
                    >
                      <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-xl font-bold text-emerald-600 shrink-0">
                        {ref.mandate?.organization?.name?.[0] ?? "C"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between">
                          <div>
                            <h3 className="font-bold text-slate-900 text-base">
                              {ref.mandate?.title ?? "Position"}
                            </h3>
                            <div className="flex items-center gap-3 mt-1 text-sm text-slate-500 flex-wrap">
                              <span className="flex items-center gap-1 font-medium text-slate-700">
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
                        <div className="mt-5 bg-slate-50 rounded-xl p-3 border border-slate-100 inline-block">
                          <p className="text-xs font-semibold text-slate-500 mb-1">
                            Referred by
                          </p>
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-sky-100 flex items-center justify-center text-sky-600 font-bold text-xs">
                              {ref.recruiter?.name?.[0] ?? "R"}
                            </div>
                            <span className="text-sm font-medium text-slate-800">
                              {ref.recruiter?.name ?? "Recruiter"}
                            </span>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                          <span className="flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5" />
                            Updated {ref.updatedAt ? formatDistanceToNow(new Date(ref.updatedAt)) : ref.createdAt ? formatDistanceToNow(new Date(ref.createdAt)) : "recently"} ago
                          </span>
                          <div className="flex items-center gap-2">
                            {ref.offer?.candidateToken && (
                              <Link
                                href={`/offer/${ref.offer.candidateToken}`}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  ref.offer.status === "SENT" || ref.offer.status === "VIEWED"
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                    : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                {ref.offer.status === "SENT" || ref.offer.status === "VIEWED"
                                  ? "Review & Sign Offer"
                                  : ref.offer.status === "ACCEPTED"
                                  ? "View Accepted Offer"
                                  : "View Offer"}
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                            )}
                            {!["SELECTED", "HIRED", "REJECTED", "CANDIDATE_DECLINED", "WITHDRAWN"].includes(ref.status) && (
                              <button
                                type="button"
                                disabled={withdrawingId === ref.id}
                                onClick={() => handleWithdrawReferral(ref.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-50"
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
    </div>
  );
}
