"use client";

import React, { useEffect, useRef, useState } from "react";
import { FileText, ChevronDown, ChevronUp, Loader2, Trophy, Settings2, Users } from "lucide-react";
import WeightCustomizer, { DEFAULT_WEIGHTS, type ScoringWeights } from "./WeightCustomizer";
import ShortlistingRulesComponent, {
  DEFAULT_SHORTLISTING_RULES,
  type ShortlistingRules,
} from "./ShortlistingRules";
import { apiClient } from "@/lib/api";

interface CandidateOption {
  id: string;
  name: string;
  email: string;
  source: string;
  hasResume: boolean;
  hasProfileData?: boolean;
}

interface RankingTriggerProps {
  mandateId: string;
  candidates: CandidateOption[];
  onRankingComplete: (data: any) => void;
}

export default function RankingTrigger({
  mandateId,
  candidates,
  onRankingComplete,
}: RankingTriggerProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [showWeights, setShowWeights] = useState(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const [weights, setWeights] = useState<ScoringWeights>({ ...DEFAULT_WEIGHTS });
  const [shortlistingRules, setShortlistingRules] = useState<ShortlistingRules>({
    ...DEFAULT_SHORTLISTING_RULES,
  });
  const [error, setError] = useState<string | null>(null);

  const MAX_RANKING_BATCH = 50;
  const selectable = candidates.filter((c) => c.hasResume || c.hasProfileData);
  const allSelected =
    selectable.length > 0 &&
    selectable
      .slice(0, MAX_RANKING_BATCH)
      .every((c) => selected.has(c.id));

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
      setError(null);
    } else {
      const batch = selectable.slice(0, MAX_RANKING_BATCH);
      setSelected(new Set(batch.map((c) => c.id)));
      if (selectable.length > MAX_RANKING_BATCH) {
        setError(
          `Capped selection to the first ${MAX_RANKING_BATCH} candidates (maximum batch size allowed by the ranking engine).`
        );
      } else {
        setError(null);
      }
    }
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) {
      next.delete(id);
      setError(null);
    } else {
      if (next.size >= MAX_RANKING_BATCH) {
        setError(`You can select at most ${MAX_RANKING_BATCH} candidates per ranking batch.`);
        return;
      }
      next.add(id);
    }
    setSelected(next);
  };

  const weightsTotal = Object.values(weights).reduce((s, v) => s + v, 0);
  const canRank =
    selected.size >= 1 &&
    selected.size <= MAX_RANKING_BATCH &&
    !loading &&
    weightsTotal === 100;

  const handleRank = async () => {
    setLoading(true);
    setProgressText(null);
    setError(null);
    try {
      const body: any = {
        mandateId,
        candidateIds: Array.from(selected),
        customWeights: weights,
      };
      const hasRequiredRules = Object.values(shortlistingRules).some(
        (v) => v === "REQUIRED",
      );
      if (hasRequiredRules) {
        body.shortlistingRules = shortlistingRules;
      }

      const isMock = process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";
      let data: any = null;

      // Call Render directly using Auth0 access token so batches of 10-50 resumes never hit Vercel serverless timeouts.
      // For larger batches (>10 candidates), prefer async background pg-boss queueing with live progress polling.
      if (!isMock) {
        const tokenRes = await fetch("/api/auth/token").catch(() => null);
        if (tokenRes && tokenRes.ok) {
          const { accessToken } = await tokenRes.json().catch(() => ({}));
          if (accessToken) {
            if (selected.size > 10) {
              try {
                const queued = await apiClient<any>("/api/v1/resume-ranking/rank/async", {
                  method: "POST",
                  token: accessToken,
                  body: JSON.stringify(body),
                });
                if (queued?.async && queued?.session?.id) {
                  setProgressText(
                    queued.session.poolSummary ||
                      `Queued background ranking for ${selected.size} candidates...`,
                  );
                  const sessionId = queued.session.id;
                  const maxPolls = 120; // up to ~4 minutes
                  let consecutivePollErrors = 0;
                  for (let poll = 0; poll < maxPolls; poll++) {
                    await new Promise((r) => setTimeout(r, 2000));
                    if (!isMountedRef.current) return;
                    let sessionRes: any;
                    try {
                      sessionRes = await apiClient<any>(
                        `/api/v1/resume-ranking/session/${encodeURIComponent(sessionId)}`,
                        { token: accessToken },
                      );
                      consecutivePollErrors = 0;
                    } catch (pollErr: any) {
                      consecutivePollErrors += 1;
                      if (consecutivePollErrors >= 3) {
                        throw pollErr;
                      }
                      continue;
                    }
                    if (!isMountedRef.current) return;
                    const status = sessionRes?.session?.status;
                    if (sessionRes?.session?.poolSummary) {
                      setProgressText(sessionRes.session.poolSummary);
                    }
                    if (status === "COMPLETED") {
                      data = sessionRes;
                      break;
                    }
                    if (status === "FAILED") {
                      throw new Error(
                        sessionRes?.session?.poolSummary ||
                          "Background ranking failed. Please try again.",
                      );
                    }
                  }
                  if (!data) {
                    throw new Error(
                      "Ranking is still running in the background. Check Ranking History in a moment.",
                    );
                  }
                } else {
                  data = queued;
                }
              } catch (asyncErr: any) {
                // Backward-compatible fallback if backend doesn't expose /rank/async yet
                if (asyncErr?.status === 404) {
                  data = await apiClient("/api/v1/resume-ranking/rank", {
                    method: "POST",
                    token: accessToken,
                    body: JSON.stringify(body),
                  });
                } else {
                  throw asyncErr;
                }
              }
            } else {
              data = await apiClient("/api/v1/resume-ranking/rank", {
                method: "POST",
                token: accessToken,
                body: JSON.stringify(body),
              });
            }
          }
        }
      }

      if (!data) {
        const res = await fetch("/api/resume-ranking/rank", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          const msg =
            err?.error?.message ||
            (typeof err?.message === "string" ? err.message : undefined) ||
            (typeof err?.error === "string" ? err.error : undefined) ||
            `Error ${res.status}`;
          throw new Error(msg);
        }

        data = await res.json();
      }

      if (isMountedRef.current) {
        onRankingComplete(data);
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setError(err.message || "Something went wrong");
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
        setProgressText(null);
      }
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Trophy className="w-4 h-4 text-yellow-500" />
          Select Candidates to Rank
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Choose candidates with uploaded resumes or profile data to rank against this mandate&apos;s JD.
        </p>
      </div>

      {/* Select all */}
      <div className="px-5 py-2 border-b border-slate-50 flex items-center gap-3">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={toggleAll}
            className="rounded border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 focus:ring-emerald-600"
          />
          <span className="text-xs text-slate-600 dark:text-slate-400">
            {selectable.length > MAX_RANKING_BATCH
              ? `Select up to ${MAX_RANKING_BATCH} candidates (${Math.min(selectable.length, MAX_RANKING_BATCH)} of ${selectable.length})`
              : `Select all candidates (${selectable.length})`}
          </span>
        </label>
        <span className="text-xs text-slate-400 dark:text-slate-500">
          {selected.size}/{MAX_RANKING_BATCH} selected
        </span>
      </div>

      {/* Candidate list */}
      <div className="max-h-72 overflow-y-auto divide-y divide-slate-50">
        {candidates.map((c) => (
          <label
            key={c.id}
            className={`flex items-center gap-3 px-5 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${
              !c.hasResume && !c.hasProfileData ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={selected.has(c.id)}
              disabled={!c.hasResume && !c.hasProfileData}
              onChange={() => toggle(c.id)}
              className="rounded border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 focus:ring-emerald-600"
            />
            <div className="flex-1 min-w-0">
              <span className="text-sm text-slate-900 dark:text-slate-100 truncate block">
                {c.name}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">{c.email}</span>
            </div>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded border ${
                c.source === "REFERRAL"
                  ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60"
                  : c.source === "RECRUITER_DIRECT"
                  ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60"
                  : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60"
              }`}
            >
              {c.source === "RECRUITER_DIRECT" ? "Talent Scout" : c.source}
            </span>
            {c.hasResume ? (
              <FileText className="w-3.5 h-3.5 text-emerald-500" />
            ) : c.hasProfileData ? (
              <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <span className="text-[10px] text-slate-400 dark:text-slate-500">No data</span>
            )}
          </label>
        ))}
        {candidates.length === 0 && (
          <div className="px-5 py-8 text-center text-sm text-slate-400 dark:text-slate-500">
            No candidates found for this mandate.
          </div>
        )}
      </div>

      {/* Custom weights toggle */}
      <div className="border-t border-slate-100 dark:border-slate-800">
        <button
          onClick={() => setShowWeights(!showWeights)}
          className="flex items-center gap-2 px-5 py-2.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 w-full"
        >
          <Settings2 className="w-3.5 h-3.5" />
          Customize Scoring Weights &amp; Knockout Rules
          {showWeights ? (
            <ChevronUp className="w-3 h-3 ml-auto" />
          ) : (
            <ChevronDown className="w-3 h-3 ml-auto" />
          )}
        </button>
        {showWeights && (
          <div className="px-5 pb-4 space-y-4">
            <WeightCustomizer weights={weights} onChange={setWeights} />
            <ShortlistingRulesComponent
              rules={shortlistingRules}
              onChange={setShortlistingRules}
            />
          </div>
        )}
      </div>

      {/* Action */}
      <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
        <button
          onClick={handleRank}
          disabled={!canRank}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            canRank
              ? "bg-gradient-to-r from-purple-600 to-purple-700 hover:brightness-110 text-white shadow-[var(--shadow-ai)]"
              : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed"
          }`}
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {progressText || `Analyzing ${selected.size} resumes...`}
            </>
          ) : (
            <>
              <Trophy className="w-4 h-4" />
              Rank {selected.size} Resumes
            </>
          )}
        </button>
        {selected.size > 10 && !loading && (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Large batch ({selected.size}): runs via background queue with live progress updates.
          </span>
        )}
        {error && (
          <span className="text-xs text-red-600 dark:text-red-400">{error}</span>
        )}
      </div>
    </div>
  );
}

export type { CandidateOption };
