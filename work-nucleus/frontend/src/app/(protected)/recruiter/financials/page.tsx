"use client";

import { useState, useEffect } from "react";
import { getRecruiterRewards } from "@/lib/marketplace-api";
import { IndianRupee, Loader2, CreditCard, Wallet, Clock, ArrowUpRight, History, AlertTriangle, TrendingUp } from "lucide-react";
import { useRouter } from "next/navigation";

const ALLOW_SIMULATED_PAYOUTS =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_ENABLE_SIMULATED_PAYOUTS === "true";

export default function RecruiterFinancialsPage() {
  const router = useRouter();
  const [data, setData] = useState<{ rewards: any[]; pipelinePotential: number } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();
        const res = await getRecruiterRewards(accessToken);
        setData(res);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
      </div>
    );
  }

  const rewards = data?.rewards || [];
  const potentialFromRewards = rewards
    .filter((r) => r.status === "POTENTIAL")
    .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0);
  const pipelinePotential = Number(data?.pipelinePotential || 0) + potentialFromRewards;

  // Aggregate stats matching RewardStatus enum
  const availableToWithdraw = rewards
    .filter((r) => r.status === "APPROVED")
    .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0);
  const totalPaid = rewards
    .filter((r) => r.status === "PAID")
    .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0);
  const totalPending = rewards
    .filter((r) => r.status === "ELIGIBLE" || r.status === "PENDING_APPROVAL")
    .reduce((sum, r) => sum + Number(r.rewardAmount || 0), 0);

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

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PAID":
        return <span className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 px-2.5 py-0.5 rounded-full text-xs font-medium border border-emerald-200 dark:border-emerald-800">Paid Out</span>;
      case "APPROVED":
        return <span className="bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300 px-2.5 py-0.5 rounded-full text-xs font-medium border border-forest-200 dark:border-emerald-800">Ready to Withdraw</span>;
      case "DISPUTED":
        return <span className="bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 px-2.5 py-0.5 rounded-full text-xs font-medium border border-amber-200 dark:border-amber-800">Disputed</span>;
      case "CANCELLED":
        return <span className="bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400 px-2.5 py-0.5 rounded-full text-xs font-medium border border-red-200 dark:border-red-800">Cancelled</span>;
      case "POTENTIAL":
        return <span className="bg-teal-100 dark:bg-teal-900/40 text-teal-800 dark:text-teal-300 px-2.5 py-0.5 rounded-full text-xs font-medium border border-teal-200 dark:border-teal-800">Potential</span>;
      default:
        return <span className="bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 px-2.5 py-0.5 rounded-full text-xs font-medium border border-amber-200 dark:border-amber-800">Pending Approval</span>;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Demo / Sandbox Banner (P0-10) */}
      {ALLOW_SIMULATED_PAYOUTS && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-6 py-3 text-amber-800 dark:text-amber-300 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2 max-w-5xl">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            <span><strong>Sandbox Demo Mode:</strong> Escrow deposits and bounty settlements are simulated for preview purposes. Real payment gateway ledger integration is in active development.</span>
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider bg-amber-200 text-amber-900 dark:text-amber-200 px-2 py-0.5 rounded">Preview</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white px-6 py-10">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2">
              <Wallet className="h-8 w-8 text-emerald-400" />
              Financials Hub
            </h1>
            <p className="text-slate-400 dark:text-slate-500 mt-2">Manage your earnings, pending payouts, and pipeline potential.</p>
          </div>
          <button 
            onClick={() => router.push("/recruiter/earnings")}
            className="bg-emerald-700 hover:bg-emerald-800 text-white px-5 py-2.5 rounded-lg font-semibold flex items-center gap-2 transition-colors"
          >
            <ArrowUpRight className="h-5 w-5" />
            Manage Earnings & Withdrawals
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        {/* Balances */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-5">
              <IndianRupee className="h-24 w-24" />
            </div>
            <p className="text-slate-500 dark:text-slate-400 font-medium mb-1 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-emerald-500" /> Available Balance
            </p>
            <h2 className="text-4xl font-bold text-slate-900 dark:text-slate-100">{formatCurrency(availableToWithdraw)}</h2>
            <p className="text-sm text-slate-400 dark:text-slate-500 mt-2">Total lifetime paid: {formatCurrency(totalPaid)}</p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <p className="text-slate-500 dark:text-slate-400 font-medium mb-1 flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-500" /> Pending Approval
            </p>
            <h2 className="text-4xl font-bold text-slate-900 dark:text-slate-100">{formatCurrency(totalPending)}</h2>
            <p className="text-sm text-slate-400 dark:text-slate-500 mt-2">Awaiting company clearance</p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
            <p className="text-slate-500 dark:text-slate-400 font-medium mb-1 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-400" /> Pipeline Potential
            </p>
            <h2 className="text-4xl font-bold text-slate-900 dark:text-slate-100">{formatCurrency(pipelinePotential)}</h2>
            <p className="text-sm text-slate-400 dark:text-slate-500 mt-2">From active referrals not yet hired</p>
          </div>
        </div>

        {/* Ledger */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center gap-2">
            <History className="h-5 w-5 text-slate-400 dark:text-slate-500" />
            <h3 className="font-bold text-slate-800 dark:text-slate-200">Transaction History</h3>
          </div>
          
          {rewards.length === 0 ? (
            <div className="p-12 text-center text-slate-500 dark:text-slate-400">
              No transactions yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 dark:text-slate-400 uppercase bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-4 font-semibold">Date</th>
                    <th className="px-6 py-4 font-semibold">Candidate & Job</th>
                    <th className="px-6 py-4 font-semibold">Amount</th>
                    <th className="px-6 py-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rewards.map((reward) => (
                    <tr key={reward.id} className="hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                      <td className="px-6 py-4 text-slate-500 dark:text-slate-400">
                        {(() => {
                          const raw = reward.paidAt || reward.approvedAt || reward.eligibleAt || reward.createdAt;
                          return raw && !isNaN(new Date(raw).getTime())
                            ? new Date(raw).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" })
                            : "—";
                        })()}
                      </td>
                      <td className="px-6 py-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{reward.referral?.candidateProfile?.name}</p>
                        <p className="text-slate-500 dark:text-slate-400 text-xs">
                          {reward.referral?.mandate?.title} @ {reward.referral?.mandate?.organization?.name}
                        </p>
                      </td>
                      <td className="px-6 py-4 font-bold text-slate-900 dark:text-slate-100">
                        {formatCurrency(Number(reward.rewardAmount || 0), reward.currency || "INR")}
                      </td>
                      <td className="px-6 py-4">
                        {getStatusBadge(reward.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
