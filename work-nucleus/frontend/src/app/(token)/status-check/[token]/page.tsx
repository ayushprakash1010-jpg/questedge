"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BrandLoader } from "@/components/ui/brand-loader";
import { getClientApiUrl } from "@/lib/api";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  Building2,
  Briefcase,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  Clock,
  PartyPopper,
  ThumbsDown,
  Minus,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────

interface StatusCheckData {
  id: string;
  candidateName: string;
  companyName: string;
  mandateTitle: string;
  question: string;
  hasResponded: boolean;
  response: string | null;
  isExpired: boolean;
  expiresAt: string;
}

const RESPONSE_OPTIONS = [
  {
    value: "HIRED",
    label: "Accepted offer / Placed here!",
    description: "I received and accepted an offer for this role",
    icon: PartyPopper,
  },
  {
    value: "IN_PROCESS",
    label: "Still actively interviewing",
    description: "Interviews or hiring discussions are ongoing",
    icon: Clock,
  },
  {
    value: "REJECTED",
    label: "Did not move forward / Rejected",
    description: "I was not selected for this position",
    icon: ThumbsDown,
  },
  {
    value: "NOT_INTERESTED",
    label: "No longer interested / Joined elsewhere",
    description: "I withdrew or am no longer pursuing this opportunity",
    icon: Minus,
  },
] as const;

// ── Status Check Page ─────────────────────────────────────────────

export default function StatusCheckPage() {
  const { token } = useParams<{ token: string }>();
  const shell = useOptionalWorkspaceShell();
  const backHref = shell?.userType === "recruiter" ? "/recruiter/referrals" : "/candidate/referrals";

  const [check, setCheck] = useState<StatusCheckData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedResponse, setSelectedResponse] = useState<string | null>(null);
  const [details, setDetails] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(
          `${getClientApiUrl()}/api/v1/candidate-status-check/${encodeURIComponent(token)}`,
        );
        if (res.ok) {
          setCheck(await res.json());
        } else {
          const err = await res.json().catch(() => ({}));
          setError(err?.error?.message || "Invalid or expired status check link.");
        }
      } catch {
        setError("Unable to load status check. Please try again later.");
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const handleSubmit = async () => {
    if (!selectedResponse) return;
    setSubmitting(true);

    try {
      const res = await fetch(
        `${getClientApiUrl()}/api/v1/candidate-status-check/${encodeURIComponent(token)}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            response: selectedResponse,
            responseDetails: details || undefined,
          }),
        },
      );

      if (res.ok) {
        const data = await res.json();
        setResult({ success: true, message: data.message });
      } else {
        const err = await res.json().catch(() => ({}));
        setResult({ success: false, message: err?.error?.message || "Failed to submit response." });
      }
    } catch {
      setResult({ success: false, message: "Network error. Please try again." });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <BrandLoader message="Loading verification..." />;
  }

  if (error) {
    return (
      <div className={cn("flex flex-1 items-center justify-center px-4 py-12", !shell && "bg-[#F6FBF8] dark:bg-slate-950")}>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <AlertTriangle className="mx-auto mb-4 h-12 w-12 text-amber-500" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Unable to Load</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{error}</p>
          {shell && (
            <Link
              href={backHref}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Referral Requests
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (check?.hasResponded) {
    return (
      <div className={cn("flex flex-1 items-center justify-center px-4 py-12", !shell && "bg-[#F6FBF8] dark:bg-slate-950")}>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-emerald-600 dark:text-emerald-400" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Already Responded</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            You&apos;ve already submitted your response for this status check. Thank you!
          </p>
          {shell && (
            <Link
              href={backHref}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Referral Requests
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (check?.isExpired) {
    return (
      <div className={cn("flex flex-1 items-center justify-center px-4 py-12", !shell && "bg-[#F6FBF8] dark:bg-slate-950")}>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <Clock className="mx-auto mb-4 h-12 w-12 text-amber-500" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Link Expired</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            This status check link has expired. If you need to update your status, please contact our support team.
          </p>
          {shell && (
            <Link
              href={backHref}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Referral Requests
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className={cn("flex flex-1 items-center justify-center px-4 py-12", !shell && "bg-[#F6FBF8] dark:bg-slate-950")}>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {result.success ? (
            <>
              <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-emerald-600 dark:text-emerald-400" />
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Thank You!</h1>
            </>
          ) : (
            <>
              <XCircle className="mx-auto mb-4 h-12 w-12 text-red-500" />
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Something Went Wrong</h1>
            </>
          )}
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{result.message}</p>
          {shell && (
            <Link
              href={backHref}
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Referral Requests
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-1 items-center justify-center px-4", shell ? "py-4" : "bg-[#F6FBF8] py-10 sm:py-12 dark:bg-slate-950")}>
      <div className="w-full max-w-[640px] space-y-4">
        {shell && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Referral Requests
          </Link>
        )}
        <div className="rounded-[18px] border border-slate-200 bg-white p-6 shadow-[0_10px_30px_rgba(15,23,42,0.06)] sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-5">
            {/* Editorial heading */}
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                APPLICATION STATUS CHECK
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                How did things go with {check?.companyName}?
              </h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Hi <strong className="font-semibold text-slate-900 dark:text-slate-200">{check?.candidateName}</strong>,
                share a quick status update for{" "}
                <strong className="font-semibold text-slate-900 dark:text-slate-200">{check?.mandateTitle}</strong>.
                It takes 10 seconds and ensures talent scouts are fairly credited.
              </p>
            </div>

            {/* Compact context bar */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[#D5E5DB] bg-[#F6FBF8] px-4 py-3 text-xs text-slate-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E3F2B] dark:text-emerald-300">
                <Building2 className="h-3.5 w-3.5 shrink-0" />
                {check?.companyName}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                {check?.mandateTitle}
              </span>
            </div>

            {/* All 4 live status response options */}
            <div className="space-y-2.5" role="radiogroup" aria-label="Application outcome">
              {RESPONSE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const isSelected = selectedResponse === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setSelectedResponse(option.value)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-all",
                      isSelected
                        ? "border-emerald-700 bg-emerald-50 ring-1 ring-emerald-700/20 dark:border-emerald-500 dark:bg-emerald-950/40"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <Icon
                        className={cn(
                          "mt-0.5 h-4 w-4 shrink-0",
                          isSelected
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-slate-400 dark:text-slate-500",
                        )}
                      />
                      <div>
                        <p
                          className={cn(
                            "text-sm leading-snug",
                            isSelected
                              ? "font-bold text-[#0E3F2B] dark:text-emerald-200"
                              : "font-medium text-slate-900 dark:text-slate-100",
                          )}
                        >
                          {option.label}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {option.description}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors",
                        isSelected
                          ? "border-emerald-700 bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-500"
                          : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900",
                      )}
                    >
                      {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Optional details */}
            {selectedResponse && (
              <div>
                <label
                  htmlFor="status-check-details"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Any additional details? <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="status-check-details"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="e.g., joined on a specific date, interview stage, etc."
                />
              </div>
            )}

            {/* Submit */}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!selectedResponse || submitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 dark:hover:bg-emerald-600 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Confirm status →"
              )}
            </button>

            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              Your response helps us ensure talent scouts are properly credited for connecting you with opportunities.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
