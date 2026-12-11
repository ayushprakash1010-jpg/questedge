"use client";

import { useEffect, useState, useCallback } from "react";
import {
  Loader2,
  UserPlus,
  Building2,
  ExternalLink,
  Clock,
  CheckCircle2,
  XCircle,
  Briefcase,
  Sparkles,
  FileText,
  Send,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { RewardBadge } from "@/components/marketplace/MandateCard";
import { TableSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toaster";
import { apiClient } from "@/lib/api";
import { resendReferralConsent, withdrawReferral } from "@/lib/marketplace-api";
import { getReferralStatusMeta } from "@/lib/referral-status";

export default function MyReferralsPage() {
  const [referrals, setReferrals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingResumeId, setOpeningResumeId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<any | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const handleViewResume = (candidateId: string, candidateName?: string) => {
    const nameParam = encodeURIComponent(candidateName || "Candidate");
    window.open(`/resume-viewer?candidateId=${candidateId}&name=${nameParam}`, "_blank");
  };

  const fetchReferrals = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const data = await apiClient<any[]>("/api/v1/referrals/my", { token: accessToken });
      setReferrals(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to load referrals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReferrals();
  }, [fetchReferrals]);

  const handleResendConsent = async (referralId: string) => {
    try {
      setResendingId(referralId);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const res = await resendReferralConsent(accessToken, referralId);
      toast.success(res.message || "Consent request resent to candidate.");
      await fetchReferrals();
    } catch (err: any) {
      toast.error(err?.message || "Could not resend consent request.");
    } finally {
      setResendingId(null);
    }
  };

  const handleConfirmWithdraw = async () => {
    if (!withdrawTarget) return;
    try {
      setWithdrawing(true);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const res = await withdrawReferral(accessToken, withdrawTarget.id);
      toast.success(res.message || "Pending referral withdrawn.");
      setWithdrawTarget(null);
      await fetchReferrals();
    } catch (err: any) {
      toast.error(err?.message || "Could not withdraw referral.");
    } finally {
      setWithdrawing(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const meta = getReferralStatusMeta(status);
    const isPending = status === "PENDING_CONSENT" || status === "CONSENT_REQUESTED";
    const isNegative =
      status === "CANDIDATE_DECLINED" || status === "WITHDRAWN" || status === "REJECTED";
    const Icon = isPending ? Clock : isNegative ? XCircle : CheckCircle2;

    return (
      <span
        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${meta.color}`}
      >
        <Icon className="h-3 w-3" /> {meta.label}
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-16">
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">My Referrals</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Track the status of candidates you've referred to companies.
            </p>
          </div>
          <Link
            href="/recruiter/discover"
            className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm transition-colors flex items-center gap-2"
          >
            <UserPlus className="h-4 w-4" /> Refer New Candidate
          </Link>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* Error Banner */}
        {error && (
          <ErrorBanner
            message={error}
            onRetry={fetchReferrals}
          />
        )}

        {loading ? (
          <TableSkeleton rows={6} columns={5} hasAvatar={true} />
        ) : referrals.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <MarketplaceEmptyState
              preset="referrals"
              primaryAction={{
                label: "Browse Open Mandates",
                href: "/recruiter/discover",
                icon: Briefcase,
              }}
            />
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-6 py-3 font-semibold">Candidate</th>
                  <th className="px-6 py-3 font-semibold">Job Mandate</th>
                  <th className="px-6 py-3 font-semibold">Reward Pool</th>
                  <th className="px-6 py-3 font-semibold">Consent & Status</th>
                  <th className="px-6 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {referrals.map((ref) => (
                  <tr key={ref.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-gradient-to-br from-emerald-600 to-teal-700 flex items-center justify-center text-white font-bold text-sm shrink-0">
                          {ref.candidateProfile?.name?.[0] ?? "C"}
                        </div>
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {ref.candidateProfile?.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {ref.candidateProfile?.email}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{ref.mandate?.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                        <Building2 className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                        {ref.mandate?.organization?.name}
                      </p>
                    </td>

                    <td className="px-6 py-4">
                      {ref.mandate?.referralRewardAmount ? (
                        <RewardBadge
                          amount={ref.mandate.referralRewardAmount}
                          rewardType={ref.mandate.referralRewardType}
                          currency={ref.mandate.currency}
                          compensationMin={ref.mandate.compensationMin}
                          compensationMax={ref.mandate.compensationMax}
                        />
                      ) : (
                        <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>

                    <td className="px-6 py-4">{getStatusBadge(ref.status)}</td>

                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {(ref.status === "PENDING_CONSENT" ||
                          ref.status === "CONSENT_REQUESTED") && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleResendConsent(ref.id)}
                              disabled={resendingId === ref.id}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-md transition-colors disabled:opacity-50"
                              title="Resend consent link to candidate"
                            >
                              {resendingId === ref.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              Resend
                            </button>
                            <button
                              type="button"
                              onClick={() => setWithdrawTarget(ref)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 border border-red-200 dark:border-red-800 px-2.5 py-1 rounded-md transition-colors"
                              title="Withdraw pending referral"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Withdraw
                            </button>
                          </>
                        )}
                        {ref.candidateProfile?.resumeUrl && (
                          <button
                            type="button"
                            onClick={() => handleViewResume(ref.candidateProfile.id, ref.candidateProfile.name)}
                            disabled={openingResumeId === ref.candidateProfile.id}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-md transition-colors shadow-xs"
                            title="View Candidate Resume in new tab"
                          >
                            {openingResumeId === ref.candidateProfile.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FileText className="h-3.5 w-3.5" />
                            )}
                            Resume
                          </button>
                        )}
                        <Link
                          href={`/recruiter/mandates/${ref.mandateId}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:text-teal-900 dark:hover:text-teal-200"
                        >
                          Inspect Mandate <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(withdrawTarget)}
        onClose={() => setWithdrawTarget(null)}
        onConfirm={handleConfirmWithdraw}
        variant="danger"
        loading={withdrawing}
        title="Withdraw pending referral?"
        description={
          withdrawTarget
            ? `Withdraw referral for ${withdrawTarget.candidateProfile?.name || "this candidate"} on ${withdrawTarget.mandate?.title || "this mandate"}? This expires the consent link and releases the candidate claim.`
            : undefined
        }
        confirmLabel="Withdraw Referral"
      />
    </div>
  );
}
