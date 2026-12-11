"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import {
  Loader2,
  UserPlus,
  Building2,
  ExternalLink,
  Clock,
  CheckCircle2,
  XCircle,
  Briefcase,
  FileText,
  Send,
  Trash2,
  ArrowRight,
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
import { formatDistanceToNow } from "date-fns";

type FilterBucket = "ALL" | "PENDING" | "ACTIVE" | "COMPLETED";

const PENDING_STATUSES = new Set(["PENDING_CONSENT", "CONSENT_REQUESTED"]);
const COMPLETED_STATUSES = new Set(["HIRED", "SELECTED", "REJECTED", "CANDIDATE_DECLINED", "WITHDRAWN", "EXPIRED"]);

export default function MyReferralsPage() {
  const [referrals, setReferrals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingResumeId, setOpeningResumeId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<any | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [activeBucket, setActiveBucket] = useState<FilterBucket>("ALL");

  const handleViewResume = (candidateId: string, candidateName?: string) => {
    setOpeningResumeId(candidateId);
    const nameParam = encodeURIComponent(candidateName || "Candidate");
    window.open(`/resume-viewer?candidateId=${candidateId}&name=${nameParam}`, "_blank");
    setTimeout(() => setOpeningResumeId((prev) => (prev === candidateId ? null : prev)), 400);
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

  const summary = useMemo(() => {
    let pending = 0;
    let active = 0;
    let placed = 0;
    let closed = 0;
    for (const ref of referrals) {
      if (PENDING_STATUSES.has(ref.status)) pending++;
      else if (ref.status === "HIRED" || ref.status === "SELECTED") placed++;
      else if (COMPLETED_STATUSES.has(ref.status)) closed++;
      else active++;
    }
    return { pending, active, placed, completedOrClosed: placed + closed };
  }, [referrals]);

  const filteredReferrals = useMemo(() => {
    if (activeBucket === "ALL") return referrals;
    if (activeBucket === "PENDING") return referrals.filter((r) => PENDING_STATUSES.has(r.status));
    if (activeBucket === "ACTIVE") {
      return referrals.filter(
        (r) => !PENDING_STATUSES.has(r.status) && !COMPLETED_STATUSES.has(r.status),
      );
    }
    return referrals.filter((r) => COMPLETED_STATUSES.has(r.status));
  }, [referrals, activeBucket]);

  const getStatusBadge = (status: string) => {
    const meta = getReferralStatusMeta(status);
    const isPending = PENDING_STATUSES.has(status);
    const isNegative =
      status === "CANDIDATE_DECLINED" || status === "WITHDRAWN" || status === "REJECTED";
    const Icon = isPending ? Clock : isNegative ? XCircle : CheckCircle2;

    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.color}`}
      >
        <Icon className="h-3 w-3 shrink-0" /> {meta.label}
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* Light Editorial Header */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4 px-6 py-7">
          <div className="space-y-1">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
              REFERRAL &amp; CONSENT TRACKER
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
              My Referrals
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Track candidate consent approvals, pipeline progression, and placement bounties.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/recruiter/applications"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              My Applications <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/recruiter/discover"
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 dark:hover:bg-emerald-600"
            >
              <UserPlus className="h-4 w-4" /> Refer New Candidate
            </Link>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        {error && <ErrorBanner message={error} onRetry={fetchReferrals} />}

        {/* Real-count Summary Cards (when referrals exist) */}
        {!loading && referrals.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div
              className={`rounded-2xl border bg-white p-5 shadow-2xs dark:bg-slate-900 ${
                summary.pending > 0
                  ? "border-amber-300 dark:border-amber-800/70"
                  : "border-slate-200 dark:border-slate-800"
              }`}
            >
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Awaiting consent
              </p>
              <p className="mt-1.5 font-mono text-3xl font-extrabold tabular-nums text-amber-800 dark:text-amber-300">
                {summary.pending}
              </p>
              <p className="mt-1 text-xs font-medium text-amber-800/80 dark:text-amber-400">
                {summary.pending > 0
                  ? "Pending candidate consent approval"
                  : "All consent requests resolved"}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Active in interview
              </p>
              <p className="mt-1.5 font-mono text-3xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.active}
              </p>
              <p className="mt-1 text-xs font-medium text-teal-700 dark:text-teal-400">
                Consented &amp; actively moving
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Placed / Selected
              </p>
              <p className="mt-1.5 font-mono text-3xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                {summary.placed}
              </p>
              <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                Converted placements
              </p>
            </div>
          </div>
        )}

        {loading ? (
          <TableSkeleton rows={6} columns={5} hasAvatar={true} />
        ) : referrals.length === 0 ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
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
          <div className="space-y-4">
            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                {(
                  [
                    { key: "ALL", label: `All (${referrals.length})` },
                    { key: "PENDING", label: `Awaiting Consent (${summary.pending})` },
                    { key: "ACTIVE", label: `In Pipeline (${summary.active})` },
                    { key: "COMPLETED", label: `Placed & Closed (${summary.completedOrClosed})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveBucket(tab.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      activeBucket === tab.key
                        ? "bg-emerald-700 text-white shadow-2xs"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Showing {filteredReferrals.length} of {referrals.length} referral{referrals.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr>
                      <th className="px-6 py-3.5 font-semibold">Candidate</th>
                      <th className="px-6 py-3.5 font-semibold">Job Mandate</th>
                      <th className="px-6 py-3.5 font-semibold">Bounty / Pool</th>
                      <th className="px-6 py-3.5 font-semibold">Consent &amp; Stage</th>
                      <th className="px-6 py-3.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredReferrals.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                        >
                          No referrals in this filter bucket.
                        </td>
                      </tr>
                    ) : (
                      filteredReferrals.map((ref) => {
                        const isPending = PENDING_STATUSES.has(ref.status);
                        const timeLabel = ref.createdAt
                          ? formatDistanceToNow(new Date(ref.createdAt), { addSuffix: true })
                          : null;

                        return (
                          <tr
                            key={ref.id}
                            className={`transition-colors ${
                              isPending
                                ? "bg-amber-50/40 hover:bg-amber-50/70 dark:bg-amber-950/15 dark:hover:bg-amber-950/25"
                                : "hover:bg-slate-50/80 dark:hover:bg-slate-800/70"
                            }`}
                          >
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-teal-700 text-sm font-bold text-white">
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
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {ref.mandate?.title}
                              </p>
                              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                <Building2 className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                                <span>{ref.mandate?.organization?.name}</span>
                                {timeLabel && <span>· Sent {timeLabel}</span>}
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
                                {isPending && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleResendConsent(ref.id)}
                                      disabled={resendingId === ref.id}
                                      className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-200/70 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/50"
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
                                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-900/50"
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
                                    onClick={() =>
                                      handleViewResume(
                                        ref.candidateProfile.id,
                                        ref.candidateProfile.name,
                                      )
                                    }
                                    disabled={openingResumeId === ref.candidateProfile.id}
                                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 shadow-2xs transition-colors hover:bg-emerald-100 hover:text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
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
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 transition-colors hover:border-teal-300 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/40"
                                >
                                  Inspect Mandate <ExternalLink className="h-3 w-3" />
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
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
