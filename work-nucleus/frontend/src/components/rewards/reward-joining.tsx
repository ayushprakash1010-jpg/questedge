"use client";

import { useRef, useState } from "react";
import { CalendarCheck, Loader2, X } from "lucide-react";
import { confirmRewardJoining } from "@/lib/marketplace-api";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toaster";

export interface JoiningReward {
  id: string;
  status: string;
  joinedAt?: string | null;
  payableFrom?: string | null;
  tenureDays?: number;
  recruiter?: { name?: string } | null;
  referral?: {
    candidateProfile?: { name?: string } | null;
    mandate?: { title?: string } | null;
  } | null;
}

const AWAITING_PAYOUT = ["PENDING_APPROVAL", "ELIGIBLE", "APPROVED"];
const DAY_MS = 24 * 60 * 60 * 1000;

// India time, the same as the payout messages from the backend
function formatDay(value: string | number) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** Table cell: the confirmed joining date, or the button to enter it. */
export function RewardJoiningCell({
  reward,
  canConfirm,
  onConfirm,
}: {
  reward: JoiningReward;
  canConfirm: boolean;
  onConfirm: () => void;
}) {
  const awaitingPayout = AWAITING_PAYOUT.includes(reward.status);

  if (reward.joinedAt) {
    return (
      <div className="whitespace-nowrap">
        <p className="font-medium text-slate-800 dark:text-slate-200">
          Joined {formatDay(reward.joinedAt)}
        </p>
        {awaitingPayout && reward.payableFrom && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Payable from {formatDay(reward.payableFrom)}
          </p>
        )}
      </div>
    );
  }
  if (!awaitingPayout && reward.status !== "DISPUTED") {
    return <span className="text-slate-400 dark:text-slate-500">—</span>;
  }
  if (!canConfirm) {
    return (
      <span className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
        Not confirmed
      </span>
    );
  }
  return (
    <Button variant="outline" size="xs" onClick={onConfirm}>
      <CalendarCheck className="h-3.5 w-3.5" />
      Confirm joining date
    </Button>
  );
}

/** Render only while a reward is selected, so every opening starts empty. */
export function ConfirmJoiningModal({
  reward,
  onClose,
  onChanged,
}: {
  reward: JoiningReward;
  onClose: () => void;
  /** Called when the list needs reloading. */
  onChanged: () => void;
}) {
  const [joinedAt, setJoinedAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useFocusTrap({
    isOpen: true,
    onClose,
    initialFocusRef: inputRef,
  });

  const candidateName = reward.referral?.candidateProfile?.name || "The candidate";
  const mandateTitle = reward.referral?.mandate?.title;
  const scoutName = reward.recruiter?.name || "the talent scout";
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const tokenRes = await fetch("/api/auth/token");
      if (!tokenRes.ok) {
        throw new Error("Your session has expired. Sign in again.");
      }
      const { accessToken } = await tokenRes.json();
      await confirmRewardJoining(accessToken, reward.id, joinedAt);
      toast.success("Joining date confirmed");
      onChanged();
      onClose();
    } catch (err: any) {
      if (err?.status === 403) {
        setError("Only your company's Admin or HR can confirm a joining date.");
      } else {
        setError(err?.message || "Couldn't save the joining date. Try again.");
      }
      if (err?.status === 409) {
        // Someone else changed this reward: show the current one behind the dialog
        setOutdated(true);
        onChanged();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="joining-modal-title"
    >
      <div
        ref={containerRef}
        className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-emerald-50/60 dark:bg-emerald-950/30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="joining-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Confirm joining date
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {candidateName}
                {mandateTitle ? ` · ${mandateTitle}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="joining-date" className="text-slate-700 dark:text-slate-200">
              First day at work
            </Label>
            <Input
              id="joining-date"
              ref={inputRef}
              type="date"
              required
              max={today}
              value={joinedAt}
              disabled={submitting || outdated}
              onChange={(e) => {
                setJoinedAt(e.target.value);
                setError(null);
              }}
              aria-describedby="joining-date-help"
            />
            <p id="joining-date-help" className="text-xs text-slate-500 dark:text-slate-400">
              {reward.tenureDays && joinedAt
                ? `You can pay ${scoutName} from ${formatDay(
                    new Date(joinedAt).getTime() + reward.tenureDays * DAY_MS,
                  )}, once ${candidateName} completes ${reward.tenureDays} days.`
                : `The waiting period before you can pay ${scoutName} starts on this date.`}{" "}
              Check it carefully: only support can change it later.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/40 px-3 py-2 text-sm text-rose-800 dark:text-rose-200"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
              {outdated ? "Close" : "Cancel"}
            </Button>
            {!outdated && (
              <Button type="submit" size="sm" disabled={submitting || !joinedAt}>
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {submitting ? "Saving..." : "Confirm date"}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
