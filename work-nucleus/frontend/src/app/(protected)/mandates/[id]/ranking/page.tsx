"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Trophy,
  Clock,
  Users,
  Loader2,
  RefreshCw,
  BarChart3,
  Download,
  GitCompare,
  ChevronsDownUp,
  ChevronsUpDown,
  Sliders,
} from "lucide-react";
import RankingTrigger, { type CandidateOption } from "@/components/hiring-plans/resume-ranking/RankingTrigger";
import RankedCandidateCard from "@/components/hiring-plans/resume-ranking/RankedCandidateCard";
import ComparisonView from "@/components/hiring-plans/resume-ranking/ComparisonView";
import WeightCustomizer, {
  DEFAULT_WEIGHTS,
  type ScoringWeights,
} from "@/components/hiring-plans/resume-ranking/WeightCustomizer";
import { toast } from "@/components/ui/toaster";
import { readResponseError } from "@/lib/api";

interface RankingSession {
  id: string;
  status: string;
  candidateCount: number;
  poolSummary: string | null;
  processingTimeMs: number | null;
  createdAt: string;
  completedAt: string | null;
  createdBy: { name: string; email: string };
  topCandidate: string | null;
  topScore: number | null;
}

interface Mandate {
  id: string;
  title: string;
  department: string | null;
}

export default function RankingPage() {
  const params = useParams();
  const mandateId = params.id as string;

  const [tab, setTab] = useState<"new" | "history">("new");
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [candidates, setCandidates] = useState<CandidateOption[]>([]);
  const [sessions, setSessions] = useState<RankingSession[]>([]);
  const [results, setResults] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showCompare, setShowCompare] = useState(false);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [showReRankPanel, setShowReRankPanel] = useState(false);
  const [reRankWeights, setReRankWeights] = useState<ScoringWeights>({ ...DEFAULT_WEIGHTS });
  const [reRanking, setReRanking] = useState(false);

  useEffect(() => {
    if (results?.session?.customWeights && typeof results.session.customWeights === "object") {
      setReRankWeights({
        ...DEFAULT_WEIGHTS,
        ...results.session.customWeights,
      });
    } else {
      setReRankWeights({ ...DEFAULT_WEIGHTS });
    }
  }, [results?.session?.id, results?.session?.customWeights]);

  const handleReRank = async () => {
    const sessionId = results?.session?.id;
    if (!sessionId) return;
    const total = Object.values(reRankWeights).reduce((s, v) => s + v, 0);
    if (total !== 100) {
      toast.error(`Scoring weights must sum to 100% (currently ${total}%).`);
      return;
    }
    setReRanking(true);
    try {
      const res = await fetch(`/api/resume-ranking/session/${encodeURIComponent(sessionId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customWeights: reRankWeights }),
      });
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to re-rank candidates"));
      }
      const updated = await res.json();
      const prevWeights = results?.session?.customWeights || DEFAULT_WEIGHTS;
      const usedFreshAi =
        (Number(prevWeights.culturalSoftSignals || 0) === 0 &&
          reRankWeights.culturalSoftSignals > 0) ||
        (Number(prevWeights.logisticsAvailability || 0) === 0 &&
          reRankWeights.logisticsAvailability > 0);
      setResults(updated);
      setShowReRankPanel(false);
      toast.success(
        usedFreshAi
          ? "Re-ranked candidates with fresh AI evaluation!"
          : "Re-ranked candidates instantly using updated weights!",
      );
      fetch(`/api/resume-ranking/sessions/${mandateId}`)
        .then((r) => r.json())
        .then((d) => setSessions(d.data || []))
        .catch(() => {});
    } catch (err: any) {
      toast.error(err?.message || "Failed to re-rank candidates");
    } finally {
      setReRanking(false);
    }
  };

  useEffect(() => {
    if (results?.rankings && Array.isArray(results.rankings)) {
      const initialMap: Record<string, boolean> = {};
      results.rankings.forEach((r: any, idx: number) => {
        const id = r.candidateId || `cand-${idx}`;
        initialMap[id] = idx === 0;
      });
      setExpandedCardIds(initialMap);
    }
  }, [results]);

  const allExpanded =
    results?.rankings?.length > 0 &&
    results.rankings.every((r: any, idx: number) => {
      const id = r.candidateId || `cand-${idx}`;
      return Boolean(expandedCardIds[id]);
    });

  const toggleExpandAll = () => {
    if (!results?.rankings) return;
    const nextVal = !allExpanded;
    const newMap: Record<string, boolean> = {};
    results.rankings.forEach((r: any, idx: number) => {
      const id = r.candidateId || `cand-${idx}`;
      newMap[id] = nextVal;
    });
    setExpandedCardIds(newMap);
  };

  // Fetch mandate info and candidates
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [mandateRes, candidatesRes, sessionsRes] = await Promise.all([
        fetch(`/api/mandates/${mandateId}`),
        fetch(`/api/candidates?mandateId=${mandateId}&limit=100`),
        fetch(`/api/resume-ranking/sessions/${mandateId}`),
      ]);

      if (mandateRes.ok) {
        const m = await mandateRes.json();
        setMandate({ id: m.id, title: m.title, department: m.department });
      } else {
        toast.error(await readResponseError(mandateRes, "Failed to load mandate details"));
      }

      if (candidatesRes.ok) {
        const data = await candidatesRes.json();
        // Referred candidates who haven't accepted yet can't be ranked
        const rankable = (data.data || data || []).filter((c: any) => !c.isCandidateHidden);
        const candidateList = rankable.map((c: any) => ({
          id: c.candidateProfileId || c.id,
          name: c.name || c.candidateProfile?.name || "Unknown",
          email: c.email || c.candidateProfile?.email || "",
          source: c.source || "DIRECT",
          hasResume: !!(c.resumeUrl || c.candidateProfile?.resumeUrl),
          hasProfileData: !!(
            c.currentCompany || c.currentRole || c.experienceYears ||
            c.candidateProfile?.currentCompany || c.candidateProfile?.headline ||
            (c.skills && (Array.isArray(c.skills) ? c.skills.length > 0 : true)) ||
            (c.candidateProfile?.skills && (Array.isArray(c.candidateProfile.skills) ? c.candidateProfile.skills.length > 0 : true))
          ),
        }));
        setCandidates(candidateList);
      } else {
        toast.error(await readResponseError(candidatesRes, "Failed to load candidates for ranking"));
      }

      if (sessionsRes.ok) {
        const sessData = await sessionsRes.json();
        setSessions(sessData.data || []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load ranking data");
    } finally {
      setLoading(false);
    }
  }, [mandateId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Check for carried-forward ranking from Quick Rank session
  useEffect(() => {
    try {
      const pendingKey = `mandate_pending_ranking_${mandateId}`;
      const pending = sessionStorage.getItem(pendingKey);
      if (pending) {
        const parsed = JSON.parse(pending);
        sessionStorage.removeItem(pendingKey);
        setResults(parsed);
      }
    } catch (e) {}
  }, [mandateId]);

  const handleRankingComplete = (data: any) => {
    setResults(data);
    setTab("new");
    // Refresh sessions list
    fetch(`/api/resume-ranking/sessions/${mandateId}`)
      .then((r) => r.json())
      .then((d) => setSessions(d.data || []))
      .catch(() => {});
  };

  const viewSession = async (sessionId: string) => {
    try {
      const res = await fetch(`/api/resume-ranking/session/${sessionId}`);
      if (res.ok) {
        const data = await res.json();
        setResults(data);
        setTab("history");
      }
    } catch (err) {
      console.error("Failed to load session:", err);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-6 h-6 animate-spin text-emerald-700 dark:text-emerald-400" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link
          href={`/mandates/${mandateId}`}
          className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Trophy className="w-5 h-5 text-yellow-500" />
            AI Resume Ranking
          </h1>
          {mandate && (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {mandate.title}
              {mandate.department ? ` · ${mandate.department}` : ""}
            </p>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 rounded-lg p-1 w-fit">
        <button
          onClick={() => { setTab("new"); setResults(null); }}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            tab === "new"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
              : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          New Ranking
        </button>
        <button
          onClick={() => setTab("history")}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            tab === "history"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
              : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          History ({sessions.length})
        </button>
      </div>

      {/* New Ranking Tab */}
      {tab === "new" && !results && (
        <RankingTrigger
          mandateId={mandateId}
          candidates={candidates}
          onRankingComplete={handleRankingComplete}
        />
      )}

      {/* Results View */}
      {results && (
        <div className="space-y-4">
          {/* Pool Summary */}
          {(results.session?.poolSummary || results.summary) && (
            <div className="bg-gradient-to-r from-emerald-50 dark:from-emerald-950/40 to-emerald-50 dark:to-emerald-950/40 rounded-xl border border-emerald-100 dark:border-emerald-900/60 p-4">
              <h3 className="text-sm font-semibold text-emerald-950 dark:text-emerald-100 flex items-center gap-2 mb-2">
                <BarChart3 className="w-4 h-4" />
                Pool Summary
              </h3>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {results.session?.poolSummary || results.summary}
              </p>
              {results.session?.processingTimeMs && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  Analyzed in {(results.session.processingTimeMs / 1000).toFixed(1)}s
                </p>
              )}
            </div>
          )}

          {/* JD Coverage */}
          {results.jdCoverage && (
            <div className="flex gap-3 flex-wrap">
              {[
                {
                  label: "Pool Strength",
                  value: results.jdCoverage.poolStrength,
                  color: results.jdCoverage.poolStrength === "EXCELLENT"
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60"
                    : results.jdCoverage.poolStrength === "GOOD"
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60"
                    : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/60",
                },
                {
                  label: "Strong Fits",
                  value: results.jdCoverage.strongFitCount,
                  color: "bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
                },
                {
                  label: "Skill Coverage",
                  value: `${Math.round(
                    ((Number(results.jdCoverage.avgMustHaveCoverage || 0) > 1
                      ? Number(results.jdCoverage.avgMustHaveCoverage) / 100
                      : Number(results.jdCoverage.avgMustHaveCoverage || 0)) || 0) * 100,
                  )}%`,
                  color: "bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${stat.color}`}
                >
                  {stat.label}: {stat.value}
                </div>
              ))}
            </div>
          )}

          {/* Back button + Action buttons */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <button
              onClick={() => setResults(null)}
              className="text-xs text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> New Ranking
            </button>
            <div className="flex items-center gap-2">
              {results.rankings && results.rankings.length > 0 && (
                <button
                  type="button"
                  onClick={toggleExpandAll}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title={allExpanded ? "Collapse all candidate cards" : "Expand all candidate cards"}
                >
                  {allExpanded ? (
                    <>
                      <ChevronsDownUp className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>Collapse All</span>
                    </>
                  ) : (
                    <>
                      <ChevronsUpDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>Expand All</span>
                    </>
                  )}
                </button>
              )}
              {results.session?.id && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowReRankPanel((v) => !v)}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      showReRankPanel
                        ? "border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-950/30 text-purple-800 dark:text-purple-200"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5" /> Adjust Weights &amp; Re-Rank
                  </button>
                  <button
                    onClick={() => setShowCompare(true)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <GitCompare className="w-3.5 h-3.5" /> Compare
                  </button>
                  <button
                    onClick={() => {
                      const link = document.createElement("a");
                      link.href = `/api/resume-ranking/session/${results.session.id}/export`;
                      link.download = `ranking-${results.session.id.substring(0, 8)}.csv`;
                      link.click();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                </>
              )}
            </div>
          </div>

          {showReRankPanel && results.session?.id && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-purple-200 dark:border-purple-900/60 p-4 space-y-4 shadow-sm">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Adjust Scoring Weights &amp; Re-Rank
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {(() => {
                      const prevWeights = results?.session?.customWeights || DEFAULT_WEIGHTS;
                      const needsFreshAi =
                        (Number(prevWeights.culturalSoftSignals || 0) === 0 &&
                          reRankWeights.culturalSoftSignals > 0) ||
                        (Number(prevWeights.logisticsAvailability || 0) === 0 &&
                          reRankWeights.logisticsAvailability > 0);
                      return needsFreshAi
                        ? "Raising previously 0%-weighted Cultural or Logistics criteria runs a fresh AI evaluation with your updated weights."
                        : "Re-calculates candidate rankings instantly from captured dimension scores without re-running Gemini.";
                    })()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleReRank}
                  disabled={
                    reRanking ||
                    Object.values(reRankWeights).reduce((s, v) => s + v, 0) !== 100
                  }
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-gradient-to-r from-purple-600 to-purple-700 hover:brightness-110 text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {reRanking ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Re-Ranking...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      Apply &amp; Re-Rank
                    </>
                  )}
                </button>
              </div>
              <WeightCustomizer weights={reRankWeights} onChange={setReRankWeights} />
            </div>
          )}

          {/* Ranked Cards */}
          <div className="space-y-3">
            {(results.rankings || []).map((r: any, i: number) => {
              const candId = r.candidateId || `cand-${i}`;
              const matchedCandidate = candidates.find(
                (c) =>
                  c.id === r.candidateId ||
                  c.name.toLowerCase() === (r.candidateName || "").toLowerCase()
              );
              return (
                <RankedCandidateCard
                  key={candId}
                  candidate={r}
                  expanded={Boolean(expandedCardIds[candId])}
                  onToggleExpand={() =>
                    setExpandedCardIds((prev) => ({
                      ...prev,
                      [candId]: !prev[candId],
                    }))
                  }
                  onViewResume={
                    matchedCandidate?.hasResume
                      ? () => {
                          const targetId = matchedCandidate.id;
                          const nameParam = encodeURIComponent(
                            r.candidateName || "Candidate"
                          );
                          window.open(
                            `/resume-viewer?candidateId=${targetId}&name=${nameParam}`,
                            "_blank"
                          );
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      )}

      {/* History Tab */}
      {tab === "history" && !results && (
        <div className="space-y-3">
          {sessions.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center">
              <Trophy className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-400">No ranking sessions yet.</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                Create your first ranking from the &quot;New Ranking&quot; tab.
              </p>
            </div>
          ) : (
            sessions.map((s) => (
              <button
                key={s.id}
                onClick={() => viewSession(s.id)}
                className="w-full bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-emerald-300 hover:shadow-sm transition-all"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-2 h-2 rounded-full ${
                        s.status === "COMPLETED"
                          ? "bg-emerald-500"
                          : s.status === "PROCESSING"
                          ? "bg-amber-500 animate-pulse"
                          : "bg-red-500"
                      }`}
                    />
                    <div>
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {s.candidateCount} candidates ranked
                      </span>
                      {s.topCandidate && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 ml-2">
                          Top: {s.topCandidate} ({s.topScore ? Math.round(Number(s.topScore)) : '—'}/100)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500">
                    <Clock className="w-3 h-3" />
                    {new Date(s.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </div>
                {s.poolSummary && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 line-clamp-2">
                    {s.poolSummary}
                  </p>
                )}
              </button>
            ))
          )}
        </div>
      )}
      {/* Comparison Modal (Feature 3) */}
      {showCompare && results?.rankings && results.session?.id && (
        <ComparisonView
          sessionId={results.session.id}
          rankings={results.rankings}
          onClose={() => setShowCompare(false)}
        />
      )}
    </div>
  );
}
