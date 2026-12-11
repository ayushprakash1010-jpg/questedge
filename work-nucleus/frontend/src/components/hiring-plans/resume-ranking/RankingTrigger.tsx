"use client";

import React, { useState } from "react";
import { FileText, ChevronDown, ChevronUp, Loader2, Trophy, Settings2, Users } from "lucide-react";
import WeightCustomizer, { DEFAULT_WEIGHTS, type ScoringWeights } from "./WeightCustomizer";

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
  const [showWeights, setShowWeights] = useState(false);
  const [weights, setWeights] = useState<ScoringWeights>({ ...DEFAULT_WEIGHTS });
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
    setError(null);
    try {
      const isCustom = JSON.stringify(weights) !== JSON.stringify(DEFAULT_WEIGHTS);
      const body: any = {
        mandateId,
        candidateIds: Array.from(selected),
      };
      if (isCustom) body.customWeights = weights;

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

      const data = await res.json();
      onRankingComplete(data);
    } catch (err: any) {
      setError(err.message || "Something went wrong");
    } finally {
      setLoading(false);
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
          Customize Scoring Weights
          {showWeights ? (
            <ChevronUp className="w-3 h-3 ml-auto" />
          ) : (
            <ChevronDown className="w-3 h-3 ml-auto" />
          )}
        </button>
        {showWeights && (
          <div className="px-5 pb-4">
            <WeightCustomizer weights={weights} onChange={setWeights} />
          </div>
        )}
      </div>

      {/* Action */}
      <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3">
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
              Analyzing {selected.size} resumes...
            </>
          ) : (
            <>
              <Trophy className="w-4 h-4" />
              Rank {selected.size} Resumes
            </>
          )}
        </button>
        {error && (
          <span className="text-xs text-red-600 dark:text-red-400">{error}</span>
        )}
      </div>
    </div>
  );
}

export type { CandidateOption };
