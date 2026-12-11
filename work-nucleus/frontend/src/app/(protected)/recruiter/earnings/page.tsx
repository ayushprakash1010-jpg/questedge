"use client";

import { apiClient } from "@/lib/api";

import { useEffect, useState } from "react";
import {
  DollarSign,
  TrendingUp,
  Clock,
  AlertCircle,
  ShieldCheck,
  Scale,
  CheckCircle2,
  Building2,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { withdrawReward } from "@/lib/marketplace-api";
import { StatsGridSkeleton, TableSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";
import { RewardAuditModal } from "@/components/rewards/reward-audit-modal";
import { RewardDisputeModal } from "@/components/rewards/reward-dispute-modal";

const ALLOW_SIMULATED_PAYOUTS =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_ENABLE_SIMULATED_PAYOUTS === "true";

export default function EarningsDashboard() {
  const [data, setData] = useState<{ rewards: any[]; pipelinePotential: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [auditRewardId, setAuditRewardId] = useState<string | null>(null);
  const [disputeReward, setDisputeReward] = useState<any | null>(null);

  const fetchEarnings = async () => {
    try {
      setLoading(true);
      setError(null);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      const json = await apiClient<any>("/api/v1/rewards/recruiter", { token: accessToken });
      setData(json);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Failed to load earnings records.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEarnings();
  }, []);

  const handleWithdraw = async (rewardId: string) => {
    try {
      setWithdrawingId(rewardId);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      await withdrawReward(accessToken, rewardId);
      toast.success("Simulated withdrawal recorded (Demo Mode). Test reference generated.");
      await fetchEarnings();
    } catch (err: any) {
      console.error("Withdraw Error:", err);
      toast.error(`Failed to withdraw: ${err.message || "Unknown error"}`);
    } finally {
      setWithdrawingId(null);
    }
  };

  const formatCurrency = (val: number, currency = "INR") => {
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: currency || "INR",
        maximumFractionDigits: 0,
      }).format(val);
    } catch {
      return `${currency || "INR"} ${Math.round(val).toLocaleString("en-IN")}`;
    }
  };

  const availableToWithdraw = data?.rewards
    ? data.rewards
        .filter((r) => r.status === "APPROVED")
        .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0)
    : 0;

  const totalWithdrawn = data?.rewards
    ? data.rewards
        .filter((r) => r.status === "PAID")
        .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0)
    : 0;

  const totalPending = data?.rewards
    ? data.rewards
        .filter((r) => r.status === "ELIGIBLE" || r.status === "PENDING_APPROVAL")
        .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0)
    : 0;

  const potentialRewardsTotal = data?.rewards
    ? data.rewards
        .filter((r) => r.status === "POTENTIAL")
        .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0)
    : 0;

  const totalPipelinePotential = Number(data?.pipelinePotential || 0) + potentialRewardsTotal;

  const getRewardStatusBadge = (status: string) => {
    if (status === "APPROVED" || status === "PAID") {
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300";
    }
    if (status === "PENDING_APPROVAL" || status === "ELIGIBLE") {
      return "border-amber-200 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200";
    }
    if (status === "DISPUTED") {
      return "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300";
    }
    return "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";
  };

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* Light Editorial Header */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4 px-6 py-7">
          <div className="space-y-1">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
              BOUNTY ESCROW &amp; PAYOUTS
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
              Earnings &amp; Rewards
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Milestone-backed payouts released after verified candidate retention.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <span
              className={`h-2 w-2 rounded-full ${
                ALLOW_SIMULATED_PAYOUTS ? "bg-amber-500" : "bg-emerald-600"
              }`}
            />
            {ALLOW_SIMULATED_PAYOUTS
              ? "Simulated Payout Sandbox"
              : "Manual Finance Settlement"}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        {/* Payout Settlement Mode Banner */}
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <p className="font-semibold">
              {ALLOW_SIMULATED_PAYOUTS
                ? "Simulated Payout Environment"
                : "Manual Payout Settlement"}
            </p>
            <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-300">
              {ALLOW_SIMULATED_PAYOUTS
                ? "Automated bank transfers and payouts are currently operating in sandbox simulation mode. Withdrawals generate test payment references for workflow testing."
                : "Approved rewards are verified and settled directly by QuestEdge Finance while automated bank/UPI rails are being enabled."}
            </p>
          </div>
        </div>

        {/* Error state */}
        {error && <ErrorBanner message={error} onRetry={fetchEarnings} />}

        {loading ? (
          <div className="space-y-6">
            <StatsGridSkeleton count={4} />
            <TableSkeleton rows={5} columns={6} hasAvatar={false} />
          </div>
        ) : (
          <>
            {/* Metrics Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div
                className={`rounded-2xl border bg-white p-5 shadow-2xs transition-colors dark:bg-slate-900 ${
                  availableToWithdraw > 0
                    ? "border-emerald-300 dark:border-emerald-800"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Available to Withdraw
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                    <DollarSign className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-[#0E3F2B] dark:text-emerald-300">
                  {formatCurrency(availableToWithdraw)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Approved &amp; ready for payout
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Pending Approvals
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                    <Clock className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCurrency(totalPending)}
                </p>
                <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-400">
                  In ownership &amp; finance review
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Total Withdrawn
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest-50 text-forest-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCurrency(totalWithdrawn)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Settled payouts
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Pipeline Potential
                  </span>
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300">
                    <TrendingUp className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCurrency(totalPipelinePotential)}
                </p>
                <p className="mt-1 text-xs font-medium text-teal-700 dark:text-teal-400">
                  Active referrals in review
                </p>
              </div>
            </div>

            {/* Payout Ledger */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-950">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Payout &amp; Escrow Ledger
                </h2>
                {data?.rewards && data.rewards.length > 0 && (
                  <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {data.rewards.length} record{data.rewards.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>

              {!data?.rewards || data.rewards.length === 0 ? (
                <MarketplaceEmptyState
                  preset="earnings"
                  primaryAction={{
                    label: "Discover High-Reward Jobs",
                    href: "/recruiter/discover",
                  }}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                        <th className="px-6 py-3.5 font-semibold">Candidate</th>
                        <th className="px-6 py-3.5 font-semibold">Role / Company</th>
                        <th className="px-6 py-3.5 font-semibold">Status</th>
                        <th className="px-6 py-3.5 font-semibold">Amount</th>
                        <th className="px-6 py-3.5 font-semibold">Milestone Date</th>
                        <th className="px-6 py-3.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.rewards.map((reward) => (
                        <tr
                          key={reward.id}
                          className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-800/50"
                        >
                          <td className="px-6 py-4 font-semibold text-slate-900 dark:text-slate-100">
                            {reward.referral?.candidateProfile?.name || "Unknown"}
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-medium text-slate-900 dark:text-slate-100">
                              {reward.referral?.mandate?.title}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                              <Building2 className="h-3 w-3 shrink-0" />
                              {reward.referral?.mandate?.organization?.name}
                            </p>
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getRewardStatusBadge(reward.status)}`}
                            >
                              {reward.status.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatCurrency(Number(reward.rewardAmount || 0), reward.currency || "INR")}
                          </td>
                          <td className="px-6 py-4 text-xs text-slate-500 dark:text-slate-400">
                            {(() => {
                              const raw =
                                reward.paidAt ||
                                reward.approvedAt ||
                                reward.eligibleAt ||
                                reward.createdAt;
                              return raw && !isNaN(new Date(raw).getTime())
                                ? formatDistanceToNow(new Date(raw), { addSuffix: true })
                                : "—";
                            })()}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setAuditRewardId(reward.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-300"
                                title="View immutable cryptographic audit trail"
                              >
                                <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                                Audit
                              </button>

                              {reward.status === "DISPUTED" ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                                  <AlertCircle className="h-3 w-3" />
                                  Disputed
                                </span>
                              ) : (
                                reward.status !== "CANCELLED" && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDisputeReward({
                                        id: reward.id,
                                        rewardAmount: reward.rewardAmount,
                                        currency: reward.currency,
                                        candidateName: reward.referral?.candidateProfile?.name,
                                        mandateTitle: reward.referral?.mandate?.title,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-amber-300 hover:text-amber-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-amber-300"
                                    title="Raise formal dispute"
                                  >
                                    <Scale className="h-3.5 w-3.5" />
                                    Dispute
                                  </button>
                                )
                              )}

                              {reward.status === "APPROVED" &&
                                (ALLOW_SIMULATED_PAYOUTS ? (
                                  <Button
                                    size="sm"
                                    onClick={() => handleWithdraw(reward.id)}
                                    disabled={withdrawingId === reward.id}
                                    className="h-7 bg-emerald-700 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-800 dark:hover:bg-emerald-600"
                                  >
                                    {withdrawingId === reward.id ? "Processing..." : "Withdraw (Demo)"}
                                  </Button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                                    Settlement Pending
                                  </span>
                                ))}
                              {reward.status === "PAID" && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  {reward.paymentRef || "Paid"}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Cryptographic Audit Trail Modal */}
      <RewardAuditModal
        rewardId={auditRewardId || ""}
        isOpen={!!auditRewardId}
        onClose={() => setAuditRewardId(null)}
      />

      {/* Reward Dispute Modal */}
      <RewardDisputeModal
        reward={disputeReward}
        isOpen={!!disputeReward}
        onClose={() => setDisputeReward(null)}
        onDisputeRaised={() => fetchEarnings()}
      />
    </div>
  );
}
