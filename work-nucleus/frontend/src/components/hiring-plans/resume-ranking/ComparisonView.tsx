"use client";

import React, { useState, useEffect } from "react";
import { X, Trophy, AlertTriangle, TrendingUp, Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCandidateName } from "./RankedCandidateCard";

interface ComparisonCandidate {
  candidateId: string;
  candidateName: string;
  rank: number;
  totalScore: number;
  verdict: string;
  scores: Array<{
    dimension: string;
    score: number;
    maxScore: number;
    comment: string;
  }>;
  strengths: string[];
  gaps: string[];
  recommendation: string;
}

interface DimensionLeader {
  dimension: string;
  leader: string;
  score: number;
}

interface ComparisonViewProps {
  sessionId?: string;
  rankings: any[];
  onClose: () => void;
  initialSelectedIds?: string[];
}

const DIMENSION_LABELS: Record<string, string> = {
  skillsMatch: "Skills Match",
  experienceRelevance: "Experience",
  projectRelevance: "Projects",
  educationCertifications: "Education",
  domainIndustryFit: "Domain Fit",
  roleSeniorityFit: "Role Fit",
  culturalSoftSignals: "Culture",
  logisticsAvailability: "Logistics",
};

const VERDICT_COLORS: Record<string, string> = {
  EXCELLENT_FIT: "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40",
  STRONG_FIT: "text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40",
  GOOD_FIT: "text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40",
  MODERATE_FIT: "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40",
  PARTIAL_FIT: "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40",
  WEAK_FIT: "text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40",
};

const CANDIDATE_COLORS = [
  "bg-[#059669]",
  "bg-[#2F5FD0]",
  "bg-[#D86B1F]",
  "bg-[#B4317A]",
];

export default function ComparisonView({
  sessionId,
  rankings,
  onClose,
  initialSelectedIds,
}: ComparisonViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds || []);
  const [comparisonData, setComparisonData] = useState<{
    candidates: ComparisonCandidate[];
    dimensionLeaders: DimensionLeader[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleCandidate = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return prev; // Max 4
      return [...prev, id];
    });
    setComparisonData(null);
  };

  const runComparison = async (overrideIds?: string[]) => {
    const idsToCompare = overrideIds || selectedIds;
    if (idsToCompare.length < 2) return;
    setLoading(true);
    setError(null);
    try {
      if (sessionId) {
        const res = await fetch(
          `/api/resume-ranking/session/${sessionId}/compare`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ candidateIds: idsToCompare }),
          }
        );
        if (res.ok) {
          const data = await res.json();
          setComparisonData(data);
          return;
        }
      }

      // Standalone / client-side instant computation fallback
      const dims = [
        "skillsMatch",
        "experienceRelevance",
        "projectRelevance",
        "educationCertifications",
        "domainIndustryFit",
        "roleSeniorityFit",
        "culturalSoftSignals",
        "logisticsAvailability",
      ];

      const selected = rankings.filter((r: any, idx: number) => {
        const cid = String(r.candidateId || r.id || `cand-${r.rank || idx}`);
        return (
          idsToCompare.includes(cid) ||
          idsToCompare.includes(String(r.candidateId)) ||
          idsToCompare.includes(String(r.id))
        );
      });

      const candidates: ComparisonCandidate[] = selected.map((r: any, idx: number) => {
        const score = Number(r.totalScore) || 0;
        let verdict = r.verdict || "GOOD_FIT";
        if (r.isDisqualified || r.verdict === "DISQUALIFIED") {
          verdict = "DISQUALIFIED";
        } else if (score >= 85) {
          verdict = "EXCELLENT_FIT";
        } else if (score >= 70) {
          verdict = "STRONG_FIT";
        } else if (score >= 55) {
          verdict = "MODERATE_FIT";
        } else {
          verdict = "WEAK_FIT";
        }

        return {
          candidateId: String(r.candidateId || r.id || `cand-${r.rank || idx}`),
          candidateName: r.candidateName,
          rank: r.rank,
          totalScore: score,
          verdict,
          scores: dims.map((dim) => {
            const rawMax = r.scoreBreakdown?.[dim]?.maxScore;
            return {
              dimension: dim,
              score: Number(r.scoreBreakdown?.[dim]?.score) || 0,
              maxScore: rawMax !== undefined && rawMax !== null ? Number(rawMax) : 10,
              comment: r.scoreBreakdown?.[dim]?.comment || "",
            };
          }),
          strengths: Array.isArray(r.strengths) ? r.strengths : [],
          gaps: Array.isArray(r.gaps) ? r.gaps : [],
          recommendation: r.recommendation || "",
        };
      });

      const dimensionLeaders: DimensionLeader[] = dims.map((dim) => {
        const scores = candidates.map((c) => ({
          name: c.candidateName,
          score: c.scores.find((s) => s.dimension === dim)?.score || 0,
        }));
        scores.sort((a, b) => b.score - a.score);
        return {
          dimension: dim,
          leader: scores[0]?.score > 0 ? scores[0]?.name : "Tie",
          score: scores[0]?.score || 0,
        };
      });

      setComparisonData({ candidates, dimensionLeaders });
    } catch (err: any) {
      setError(err.message || "Failed to compare candidates");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialSelectedIds && initialSelectedIds.length >= 2) {
      setSelectedIds(initialSelectedIds);
      runComparison(initialSelectedIds);
    }
  }, [initialSelectedIds]);

  const dimensions = Object.keys(DIMENSION_LABELS);

  return (
    // m-0: a parent's space-y-* margin would leave a strip of the page uncovered.
    <div className="fixed inset-0 z-50 m-0 flex items-center justify-center bg-slate-900/50 p-4 print:hidden">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Side-by-side comparison"
        className="relative w-full max-w-6xl max-h-[90vh] overflow-auto rounded-xl bg-white dark:bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white dark:bg-slate-900 px-5 sm:px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Side-by-Side Comparison
            </h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400">
              {comparisonData
                ? `${comparisonData.candidates.length} candidates across 8 dimensions`
                : "Select 2-4 candidates to compare"}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close comparison"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        {/* Candidate Selector */}
        {!comparisonData && (
          <div className="p-5 sm:p-6">
            <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {rankings.map((r: any, idx: number) => {
                const cid = String(r.candidateId || r.id || `cand-${r.rank || idx}`);
                const isSelected = selectedIds.includes(cid);
                return (
                  <button
                    key={cid}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleCandidate(cid)}
                    className={`flex items-center gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                      isSelected
                        ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600 dark:bg-emerald-950/40"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                        isSelected
                          ? "bg-emerald-700 text-white"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      #{r.rank}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {formatCandidateName(r.candidateName)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Score: {Number(r.totalScore).toFixed(0)}/100
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              <Button
                type="button"
                onClick={() => runComparison()}
                disabled={selectedIds.length < 2 || loading}
                className="px-5"
              >
                {loading ? "Comparing..." : `Compare ${selectedIds.length} Candidates`}
              </Button>
              {selectedIds.length < 2 && (
                <span className="text-[13px] text-slate-500 dark:text-slate-400">
                  Select at least 2 candidates
                </span>
              )}
            </div>

            {error && (
              <div className="mt-3 rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-400">
                {error}
              </div>
            )}
          </div>
        )}

        {/* Comparison Results */}
        {comparisonData && (
          <div className="p-5 sm:p-6">
            <button
              type="button"
              onClick={() => setComparisonData(null)}
              className="mb-4 text-[13px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              ← Select different candidates
            </button>

            {/* Score Bar Chart */}
            <div className="mb-6 overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="w-40 p-3 text-left text-[13px] font-medium text-slate-500 dark:text-slate-400">
                      Dimension
                    </th>
                    {comparisonData.candidates.map(
                      (c: ComparisonCandidate, i: number) => (
                        <th
                          key={c.candidateId}
                          className="p-3 text-center text-sm font-semibold"
                        >
                          <div className="flex flex-col items-center gap-1">
                            <div
                              className={`h-3 w-3 rounded-full ${CANDIDATE_COLORS[i]}`}
                            />
                            <span className="text-slate-900 dark:text-slate-100">
                              {formatCandidateName(c.candidateName)}
                            </span>
                            <span
                              className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium capitalize ${VERDICT_COLORS[c.verdict] || "text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50"}`}
                            >
                              {c.verdict.replace(/_/g, " ").toLowerCase()}
                            </span>
                          </div>
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody>
                  {dimensions.map((dim) => {
                    const leader = comparisonData.dimensionLeaders.find(
                      (l: DimensionLeader) => l.dimension === dim
                    );
                    return (
                      <tr key={dim} className="border-t">
                        <td className="p-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                          {DIMENSION_LABELS[dim]}
                        </td>
                        {comparisonData.candidates.map(
                          (c: ComparisonCandidate, i: number) => {
                            const dimScore = c.scores.find(
                              (s) => s.dimension === dim
                            );
                            const score = dimScore?.score ?? 0;
                            const maxScore = dimScore?.maxScore ?? 10;
                            // A tie has no leader, whoever the data happens to list first.
                            const isLeader =
                              leader?.leader === c.candidateName &&
                              comparisonData.candidates.every(
                                (other) =>
                                  other === c ||
                                  (other.scores.find((s) => s.dimension === dim)?.score ?? 0) < score
                              );

                            const commentLower = (dimScore?.comment || "").toLowerCase().trim();
                            const isExplicitConflict =
                              commentLower.includes("conflict") ||
                              commentLower.includes("mismatch") ||
                              commentLower.includes("cannot") ||
                              commentLower.includes("unwilling");

                            const isUnspecified =
                              score === 0 &&
                              !isExplicitConflict &&
                              (commentLower.includes("neutral") ||
                                commentLower.includes("not specified") ||
                                commentLower.includes("not mentioned") ||
                                commentLower.includes("unspecified") ||
                                commentLower === "neutral." ||
                                commentLower === "" ||
                                dim === "logisticsAvailability");

                            const pct = isUnspecified
                              ? 0
                              : maxScore > 0
                              ? (score / maxScore) * 100
                              : 0;

                            const displayComment =
                              isUnspecified && (commentLower === "neutral." || commentLower === "neutral" || !dimScore?.comment)
                                ? "Not specified"
                                : dimScore?.comment;

                            return (
                              <td key={c.candidateId} className="p-3">
                                <div className="flex flex-col items-center gap-1">
                                  <span
                                    className={`inline-flex items-center gap-1 text-sm tabular-nums ${
                                      isLeader
                                        ? "font-semibold text-emerald-700 dark:text-emerald-400"
                                        : isUnspecified
                                        ? "text-slate-500 dark:text-slate-400"
                                        : "font-semibold text-slate-700 dark:text-slate-300"
                                    }`}
                                  >
                                    {isLeader && (
                                      <Crown className="h-3.5 w-3.5" aria-label="Highest score" />
                                    )}
                                    {isUnspecified ? "N/A" : `${score}/${maxScore}`}
                                  </span>
                                  <div className="h-2 w-full max-w-[100px] rounded-full bg-slate-100 dark:bg-slate-800">
                                    <div
                                      className={`h-2 rounded-full ${
                                        isUnspecified ? "bg-slate-200 dark:bg-slate-700" : CANDIDATE_COLORS[i]
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  {displayComment && (
                                    <span className="text-xs text-slate-500 dark:text-slate-400 text-center line-clamp-2">
                                      {displayComment}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          }
                        )}
                      </tr>
                    );
                  })}

                  {/* Total Score Row */}
                  <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 font-semibold">
                    <td className="p-3 text-sm text-slate-900 dark:text-slate-100">Total Score</td>
                    {comparisonData.candidates.map(
                      (c: ComparisonCandidate) => (
                        <td
                          key={c.candidateId}
                          className="p-3 text-center text-lg text-slate-900 dark:text-slate-100"
                        >
                          {Number(c.totalScore).toFixed(0)}/100
                        </td>
                      )
                    )}
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Strengths & Gaps */}
            <div className="grid gap-4 md:grid-cols-2">
              {comparisonData.candidates.map(
                (c: ComparisonCandidate, i: number) => (
                  <div
                    key={c.candidateId}
                    className="rounded-lg border p-4"
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <div
                        className={`h-3 w-3 rounded-full ${CANDIDATE_COLORS[i]}`}
                      />
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatCandidateName(c.candidateName)}
                      </h4>
                      <span className="ml-auto text-[13px] text-slate-500 dark:text-slate-400">
                        Rank #{c.rank}
                      </span>
                    </div>

                    {c.strengths.length > 0 && (
                      <div className="mb-2">
                        <p className="mb-1 flex items-center gap-1.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-400">
                          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> Strengths
                        </p>
                        <ul className="space-y-0.5">
                          {c.strengths.slice(0, 3).map((s, j) => (
                            <li
                              key={j}
                              className="text-[13px] text-slate-600 dark:text-slate-400"
                            >
                              • {s}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {c.gaps.length > 0 && (
                      <div className="mb-2">
                        <p className="mb-1 flex items-center gap-1.5 text-[13px] font-medium text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Gaps
                        </p>
                        <ul className="space-y-0.5">
                          {c.gaps.slice(0, 3).map((g, j) => (
                            <li
                              key={j}
                              className="text-[13px] text-slate-600 dark:text-slate-400"
                            >
                              • {g}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {c.recommendation && (
                      <p className="mt-3 rounded-md bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-[13px] text-slate-700 dark:text-slate-300">
                        {c.recommendation}
                      </p>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
