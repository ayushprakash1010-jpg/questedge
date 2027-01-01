"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, IndianRupee, Trophy } from "lucide-react";
import { ConfirmJoiningDialog, formatDay } from "@/components/confirm-joining-dialog";
import { Dialog } from "@/components/dialog";
import { useProfile } from "@/hooks/use-profile";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatMoney } from "@/lib/currency";
import { isSupportAdminProfile } from "@/lib/support-role";

interface Reward {
  id: string;
  status: string;
  currency: string;
  rewardAmount: number | null;
  recruiterName: string;
  recruiterEmail: string;
  mandateTitle: string;
  orgName: string;
  candidateName: string;
  candidateEmail: string;
  hiredAt?: string;
  joinedAt?: string | null;
  payableFrom?: string | null;
  tenureDays?: number;
  paidAt?: string;
  paymentRef?: string | null;
  createdAt: string;
}

const statusColors: Record<string, string> = {
  POTENTIAL: "bg-slate-100 text-slate-600",
  PENDING_APPROVAL: "bg-amber-100 text-amber-700",
  ELIGIBLE: "bg-blue-100 text-blue-700",
  APPROVED: "bg-indigo-100 text-indigo-700",
  PAID: "bg-green-100 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-500",
  DISPUTED: "bg-red-100 text-red-600",
};

const AWAITING_PAYOUT = ["PENDING_APPROVAL", "ELIGIBLE", "APPROVED"];
const STATUSES = ["POTENTIAL", "PENDING_APPROVAL", "ELIGIBLE", "APPROVED", "PAID", "CANCELLED", "DISPUTED"];

export default function RewardsPage() {
  const { profile } = useProfile();
  const isAdmin = isSupportAdminProfile(profile);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [settlingReward, setSettlingReward] = useState<Reward | null>(null);
  const [paymentRef, setPaymentRef] = useState("");
  const [settleNotes, setSettleNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [settleError, setSettleError] = useState<string | null>(null);
  const [joiningReward, setJoiningReward] = useState<Reward | null>(null);
  const closeJoining = useCallback(() => setJoiningReward(null), []);

  useEffect(() => { setPage(1); }, [statusFilter]);
  useEffect(() => { fetchRewards(); }, [page, statusFilter]);

  async function fetchRewards() {
    setLoading(true); setError(null);
    try {
      const p = new URLSearchParams({ page: String(page), limit: "20" });
      if (statusFilter) p.set("status", statusFilter);
      const res = await fetch(`/api/support/rewards?${p}`);
      if (!res.ok) throw new Error("Failed to load");
      const json = await res.json();
      setRewards(json.data); setTotal(json.meta.total); setTotalPages(json.meta.totalPages);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }

  function openSettleModal(reward: Reward) {
    setSettlingReward(reward);
    setPaymentRef("");
    setSettleNotes("");
    setSettleError(null);
  }

  async function handleSettleSubmit() {
    if (!settlingReward) return;
    setSubmitting(true);
    setSettleError(null);
    try {
      const res = await fetch(`/api/support/rewards/${settlingReward.id}/settle`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(paymentRef.trim() ? { paymentRef: paymentRef.trim() } : {}),
          ...(settleNotes.trim() ? { notes: settleNotes.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(getApiErrorMessage(json, "Failed to settle payout"));
      }
      setSuccessMsg(json?.message || `Reward marked as paid (${json?.paymentRef || "PAID"})`);
      setSettlingReward(null);
      await fetchRewards();
    } catch (e: any) {
      setSettleError(e?.message || "Failed to settle payout");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Reward Tracking</h1>
        <p className="text-sm text-muted-foreground">{total.toLocaleString()} reward entries across all organizations</p>
      </div>

      {successMsg && (
        <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 flex items-center justify-between">
          <span>✓ {successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-xs underline">Dismiss</button>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500" />
          <select id="reward-status-filter" className="h-9 rounded-md border bg-background px-3 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        {loading ? <div className="p-8 text-center text-sm animate-pulse text-muted-foreground">Loading...</div>
          : error ? <div className="p-8 text-center text-sm text-red-600">{error} <button onClick={fetchRewards} className="underline text-primary">Retry</button></div>
          : rewards.length === 0 ? <div className="p-12 text-center text-sm text-muted-foreground">No rewards found.</div>
          : (
            <>
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/30 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-left">Talent Scout</th>
                    <th scope="col" className="px-4 py-3 text-left">Mandate</th>
                    <th scope="col" className="px-4 py-3 text-left">Candidate</th>
                    <th scope="col" className="px-4 py-3 text-left">Status</th>
                    <th scope="col" className="px-4 py-3 text-left">Amount</th>
                    <th scope="col" className="px-4 py-3 text-left">Hired / Joined</th>
                    <th scope="col" className="px-4 py-3 text-right">Settlement</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rewards.map((r) => (
                    <tr key={r.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="font-medium text-sm">{r.recruiterName}</p>
                        <p className="text-xs text-muted-foreground">{r.recruiterEmail}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm font-medium truncate max-w-[160px]">{r.mandateTitle}</p>
                        <p className="text-xs text-muted-foreground">{r.orgName}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm">{r.candidateName}</p>
                        <p className="text-xs text-muted-foreground">{r.candidateEmail}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${statusColors[r.status] ?? "bg-slate-100 text-slate-500"}`}>
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm font-medium">
                        {r.rewardAmount != null ? formatMoney(r.rewardAmount, r.currency) : <span className="text-muted-foreground text-xs">Hidden</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        <HireDatesCell reward={r} isAdmin={isAdmin} onEdit={() => setJoiningReward(r)} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        {r.status === "PAID" ? (
                          <div className="inline-flex flex-col items-end">
                            <span className="inline-flex items-center gap-1 rounded-md border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                              <CheckCircle2 className="h-3 w-3" /> {r.paymentRef || "Paid"}
                            </span>
                            {r.paidAt && (
                              <span className="text-[11px] text-muted-foreground mt-0.5">
                                {new Date(r.paidAt).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                        ) : r.status === "APPROVED" && isAdmin ? (
                          <button
                            type="button"
                            onClick={() => openSettleModal(r)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 transition-colors"
                          >
                            <IndianRupee className="h-3.5 w-3.5" />
                            Mark as Paid
                          </button>
                        ) : r.status === "APPROVED" ? (
                          <span className="text-xs text-muted-foreground">Admin approval only</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
                <span>Page {page} of {totalPages} — {total.toLocaleString()} rewards</span>
                <div className="flex gap-2">
                  <button id="rewards-prev" disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded border px-3 py-1 disabled:opacity-40 hover:bg-accent">← Prev</button>
                  <button id="rewards-next" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="rounded border px-3 py-1 disabled:opacity-40 hover:bg-accent">Next →</button>
                </div>
              </div>
            </>
          )}
      </div>

      {settlingReward && (
        <Dialog
          aria-labelledby="settle-reward-title"
          onClose={submitting ? undefined : () => setSettlingReward(null)}
          className="bg-black/60"
        >
          <div className="w-full max-w-md rounded-2xl bg-card border p-6 shadow-xl space-y-4">
            <div>
              <h2 id="settle-reward-title" className="text-base font-semibold">
                Settle Talent Scout Payout
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Mark <strong>{settlingReward.recruiterName}</strong>’s approved reward for{" "}
                <strong>{settlingReward.candidateName}</strong> ({settlingReward.orgName}) as <strong>PAID</strong>.
              </p>
              {settlingReward.rewardAmount != null && (
                <p className="mt-2 inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-sm font-semibold text-emerald-700">
                  Payout Amount: {formatMoney(settlingReward.rewardAmount, settlingReward.currency)}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="settle-payment-ref" className="block text-xs font-medium mb-1">
                Payment Reference / UTR (optional)
              </label>
              <input
                id="settle-payment-ref"
                type="text"
                maxLength={100}
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="e.g. UTR-NEFT-20261130 (auto-generated if blank)"
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <label htmlFor="settle-notes" className="block text-xs font-medium mb-1">
                Settlement Notes (optional)
              </label>
              <textarea
                id="settle-notes"
                rows={2}
                maxLength={500}
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
                placeholder="Bank transfer batch or finance note..."
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none"
              />
            </div>

            {settleError && <p className="text-xs text-red-600">{settleError}</p>}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSettlingReward(null)}
                className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSettleSubmit}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? "Settling..." : "Confirm Mark as Paid"}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {joiningReward && (
        <ConfirmJoiningDialog
          reward={joiningReward}
          onClose={closeJoining}
          onSaved={(message) => {
            setSuccessMsg(message);
            setJoiningReward(null);
            fetchRewards();
          }}
          onOutdated={fetchRewards}
        />
      )}
    </div>
  );
}

/** Hired, joined and payable-from dates, with Support Admin controls to set or correct the joining date. */
function HireDatesCell({ reward, isAdmin, onEdit }: { reward: Reward; isAdmin: boolean; onEdit: () => void }) {
  const awaitingPayout = AWAITING_PAYOUT.includes(reward.status);
  const canEdit = isAdmin && (awaitingPayout || reward.status === "DISPUTED");

  if (!reward.hiredAt && !reward.joinedAt && !canEdit) return <>—</>;
  return (
    <div className="whitespace-nowrap">
      {reward.hiredAt && <p>Hired {formatDay(reward.hiredAt)}</p>}
      {reward.joinedAt ? (
        <>
          <p className="font-medium text-foreground">Joined {formatDay(reward.joinedAt)}</p>
          {awaitingPayout && reward.payableFrom && <p>Payable from {formatDay(reward.payableFrom)}</p>}
          {canEdit && (
            <button type="button" onClick={onEdit} className="text-indigo-600 underline hover:text-indigo-700">
              Correct date
            </button>
          )}
        </>
      ) : canEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="mt-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
        >
          Confirm joining date
        </button>
      ) : (
        awaitingPayout && <p>Joining not confirmed</p>
      )}
    </div>
  );
}
