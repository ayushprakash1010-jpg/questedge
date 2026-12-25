"use client";

import { useEffect, useState } from "react";
import { getApiErrorMessage } from "@/lib/api-error";

interface ConfirmJoiningDialogProps {
  reward: {
    id: string;
    candidateName: string;
    recruiterName: string;
    orgName: string;
    joinedAt?: string | null;
    tenureDays?: number;
  };
  onClose: () => void;
  onSaved: (message: string) => void;
  /** Called when someone else changed the reward and the list needs reloading. */
  onOutdated: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A date in India time, the same as the payout messages from the backend. */
export function formatDay(value: string | number) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** Render only while a reward is selected, so every opening starts fresh. */
export function ConfirmJoiningDialog({
  reward,
  onClose,
  onSaved,
  onOutdated,
}: ConfirmJoiningDialogProps) {
  const savedDay = reward.joinedAt?.slice(0, 10) ?? "";
  const [joinedAt, setJoinedAt] = useState(savedDay);
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/support/rewards/${reward.id}/confirm-joining`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinedAt }),
      });
      if (res.ok) {
        onSaved(`${reward.candidateName}'s joining date is now ${formatDay(joinedAt)}`);
        return;
      }
      const json = await res.json().catch(() => null);
      setError(
        res.status === 403
          ? "Only a Support Admin can set or correct a joining date."
          : getApiErrorMessage(json, "Couldn't save the joining date. Try again."),
      );
      if (res.status === 409) {
        setOutdated(true);
        onOutdated();
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-joining-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-card border p-6 shadow-xl space-y-4"
      >
        <div>
          <h2 id="confirm-joining-title" className="text-base font-semibold">
            {savedDay ? "Correct Joining Date" : "Confirm Joining Date"}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            <strong>{reward.candidateName}</strong> at {reward.orgName}, referred by{" "}
            <strong>{reward.recruiterName}</strong>.
          </p>
        </div>

        <div>
          <label htmlFor="joining-date" className="block text-xs font-medium mb-1">
            First day at work
          </label>
          <input
            id="joining-date"
            type="date"
            required
            autoFocus
            max={today}
            value={joinedAt}
            disabled={submitting || outdated}
            onChange={(e) => {
              setJoinedAt(e.target.value);
              setError(null);
            }}
            aria-describedby="joining-date-help"
            className="w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
          />
          <p id="joining-date-help" className="mt-1.5 text-xs text-muted-foreground">
            {reward.tenureDays && joinedAt
              ? `The reward can be paid from ${formatDay(
                  new Date(joinedAt).getTime() + reward.tenureDays * DAY_MS,
                )}, after ${reward.tenureDays} days in the role.`
              : "The waiting period before payout starts on this date."}
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs text-red-600 rounded-lg bg-red-50 border border-red-200 px-3 py-2"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
          >
            {outdated ? "Close" : "Cancel"}
          </button>
          {!outdated && (
            <button
              type="submit"
              disabled={submitting || !joinedAt || joinedAt === savedDay}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Saving..." : savedDay ? "Save Correction" : "Confirm Date"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
