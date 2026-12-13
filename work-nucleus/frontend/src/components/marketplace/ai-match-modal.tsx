"use client";

import { useEffect, useRef, useState } from "react";
import {
  X,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Briefcase,
  MapPin,
  TrendingUp,
  Bookmark,
  ShieldCheck,
  Building2,
  Calendar,
  Loader2,
  Clock,
  Info,
} from "lucide-react";
import {
  MatchEvaluationResult,
  MatchScoreBreakdown,
  Mandate,
  getCandidateMandateMatch,
} from "@/lib/marketplace-api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  formatCompensationRange,
  formatRequiredExperience,
  getCandidateApplyState,
} from "@/lib/mandate-utils";
import { ShareMandateButton } from "@/components/marketplace/share-mandate-button";

interface AiMatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  mandate: Mandate | null;
  onSave?: (id: string) => void;
  onApply?: (id: string) => void;
  isSaved?: boolean;
  isApplied?: boolean;
  preloadedMatch?: MatchEvaluationResult | null;
}

type BreakdownKey = keyof MatchScoreBreakdown;

const BREAKDOWN_DIMENSIONS: Array<{
  key: BreakdownKey;
  label: string;
  max: number;
  barClass: string;
}> = [
  {
    key: "skillsFit",
    label: "Skills Alignment",
    max: 40,
    barClass: "bg-emerald-500",
  },
  {
    key: "experienceFit",
    label: "Experience Depth",
    max: 25,
    barClass: "bg-emerald-600",
  },
  {
    key: "roleDomainFit",
    label: "Role & Domain Synergy",
    max: 20,
    barClass: "bg-teal-600",
  },
  {
    key: "preferencesFit",
    label: "Logistics & Notice Fit",
    max: 15,
    barClass: "bg-amber-500",
  },
];

function getBreakdownReason(
  key: BreakdownKey,
  match: MatchEvaluationResult,
  mandate: Mandate,
): string {
  const apiReason = match.breakdownReasons?.[key]?.trim();
  if (apiReason) return apiReason;

  const { scoreBreakdown, matchedSkills, missingSkills } = match;
  switch (key) {
    case "skillsFit": {
      if (matchedSkills.length === 0 && missingSkills.length === 0) {
        return `No specific required skills were listed on this role (${scoreBreakdown.skillsFit}/40 pts).`;
      }
      if (matchedSkills.length === 0) {
        return scoreBreakdown.skillsFit > 0
          ? `0 of ${missingSkills.length} listed role skills matched your profile (${missingSkills.slice(0, 3).join(", ")}). None of the required skills matched directly; points reflect older cached scoring.`
          : `Matched 0 skills from this role; missing ${missingSkills.slice(0, 3).join(", ")}${missingSkills.length > 3 ? ` +${missingSkills.length - 3} more` : ""}.`;
      }
      const matchedSample = matchedSkills.slice(0, 3).join(", ");
      return missingSkills.length > 0
        ? `Matched ${matchedSkills.length} skill${matchedSkills.length === 1 ? "" : "s"} (${matchedSample}); missing ${missingSkills.slice(0, 2).join(", ")}${missingSkills.length > 2 ? ` +${missingSkills.length - 2} more` : ""}.`
        : `Matched ${matchedSkills.length} skill${matchedSkills.length === 1 ? "" : "s"} (${matchedSample}); all listed requirements covered.`;
    }
    case "experienceFit": {
      if (match.relevance === "UNRELATED") {
        return `Experience carries minimal weight (${scoreBreakdown.experienceFit}/25 pts) because your background is in an unrelated field.`;
      }
      const reqExp = formatRequiredExperience(mandate.requiredExperience);
      return `Assesses years and relevance of experience against ${reqExp ? `${reqExp} required` : "role seniority"} (${scoreBreakdown.experienceFit}/25 pts).`;
    }
    case "roleDomainFit": {
      if (scoreBreakdown.roleDomainFit === 0) {
        return `No title or domain overlap between your profile background and "${mandate.title}".`;
      }
      if (scoreBreakdown.roleDomainFit >= 18) {
        return `Strong title and domain alignment with "${mandate.title}"${mandate.department ? ` (${mandate.department})` : ""}.`;
      }
      return `Partial or baseline role alignment with "${mandate.title}" (${scoreBreakdown.roleDomainFit}/20 pts).`;
    }
    case "preferencesFit": {
      if (match.relevance === "UNRELATED" && scoreBreakdown.preferencesFit === 0) {
        return "Logistics and notice are not counted because core skills and role track belong to a different field.";
      }
      return `Compares work model (${mandate.workModel || "Flexible"}), location (${mandate.location || "Any"}), notice period, and compensation (${scoreBreakdown.preferencesFit}/15 pts).`;
    }
  }
}

export function AiMatchModal({
  isOpen,
  onClose,
  mandate,
  onSave,
  onApply,
  isSaved = false,
  isApplied = false,
  preloadedMatch = null,
}: AiMatchModalProps) {
  const [match, setMatch] = useState<MatchEvaluationResult | null>(preloadedMatch);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTooltip, setActiveTooltip] = useState<{
    key: BreakdownKey;
    pinned: boolean;
  } | null>(null);
  const tooltipCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modalRef = useFocusTrap<HTMLDivElement>({ isOpen, onClose });

  const clearTooltipTimer = () => {
    if (tooltipCloseTimerRef.current) {
      clearTimeout(tooltipCloseTimerRef.current);
      tooltipCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearTooltipTimer();
    setActiveTooltip(null);
    return () => clearTooltipTimer();
  }, [isOpen, mandate?.id]);

  // Dismiss any open breakdown tooltip on Escape before the modal trap closes the dialog
  useEffect(() => {
    if (!isOpen || !activeTooltip) return;
    const handleEscapeTooltip = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        clearTooltipTimer();
        setActiveTooltip(null);
      }
    };
    document.addEventListener("keydown", handleEscapeTooltip, { capture: true });
    return () =>
      document.removeEventListener("keydown", handleEscapeTooltip, { capture: true });
  }, [isOpen, activeTooltip]);

  useEffect(() => {
    if (!isOpen || !mandate) return;

    if (preloadedMatch) {
      setMatch(preloadedMatch);
      return;
    }

    let isMounted = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();
        const data = await getCandidateMandateMatch(accessToken, mandate.id);
        if (isMounted) {
          setMatch(data);
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err?.message || "Failed to calculate match score");
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [isOpen, mandate?.id, preloadedMatch]);

  if (!isOpen || !mandate) return null;

  const applyState = getCandidateApplyState({
    status: mandate.status,
    applicationDeadline: mandate.applicationDeadline,
    acceptsDirectApply: mandate.acceptsDirectApply,
    isApplied,
    appliedLabel: "Already Applied",
    defaultLabel: "Apply to Role",
  });

  const score = match?.matchScore ?? 0;
  const verdict = match?.verdict ?? "POTENTIAL_MATCH";
  const isUnrelatedField = match?.relevance === "UNRELATED";

  const getVerdictBadge = () => {
    if (isUnrelatedField) {
      return {
        label: "Different Field",
        gradient: "from-slate-500 to-slate-700",
        bg: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700",
        barBg: "bg-slate-400",
      };
    }
    switch (verdict) {
      case "STRONG_MATCH":
        return {
          label: "Strong Match",
          gradient: "from-emerald-500 to-teal-600",
          bg: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
          barBg: "bg-emerald-500",
        };
      case "GOOD_MATCH":
        return {
          label: "Good Match",
          gradient: "from-teal-600 to-emerald-600",
          bg: "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800",
          barBg: "bg-teal-600",
        };
      case "POTENTIAL_MATCH":
        return {
          label: "Potential Match",
          gradient: "from-amber-500 to-orange-500",
          bg: "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800",
          barBg: "bg-amber-500",
        };
      default:
        return {
          label: "Low Fit",
          gradient: "from-slate-500 to-slate-700",
          bg: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
          barBg: "bg-slate-400",
        };
    }
  };

  const verdictConfig = getVerdictBadge();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-match-modal-title"
        aria-describedby="ai-match-modal-description"
        tabIndex={-1}
        className="relative w-full max-w-3xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800 outline-none"
        onClick={(e) => {
          e.stopPropagation();
          if (activeTooltip?.pinned) {
            clearTooltipTimer();
            setActiveTooltip(null);
          }
        }}
      >
        {/* Header */}
        <div className="relative px-6 py-5 bg-gradient-to-r from-slate-900 via-slate-800 to-[#0E3F2B] text-white flex items-start justify-between">
          <div className="space-y-1 pr-6">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-500/20 text-purple-200 border border-purple-400/30">
                <Sparkles className="h-3 w-3 text-purple-300" />
                AI Role Match Analysis
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {match?.isAiGenerated ? "QuestEdge AI" : "Semantic Match Engine"}
              </span>
            </div>
            <h2 id="ai-match-modal-title" className="text-xl font-bold tracking-tight text-white">
              {mandate.title}
            </h2>
            <div id="ai-match-modal-description" className="flex flex-wrap items-center gap-3 text-xs text-slate-300 pt-1">
              <span className="flex items-center gap-1 font-medium">
                <Building2 className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                {mandate.organization?.name || "Company"}
              </span>
              {mandate.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                  {mandate.location} ({mandate.workModel || "Flexible"})
                </span>
              )}
              {formatRequiredExperience(mandate.requiredExperience) && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                  {formatRequiredExperience(mandate.requiredExperience)}
                </span>
              )}
              {formatCompensationRange(mandate.compensationMin, mandate.compensationMax, mandate.currency) && (
                <span className="flex items-center gap-1 text-emerald-300 font-semibold">
                  {formatCompensationRange(mandate.compensationMin, mandate.compensationMax, mandate.currency)} CTC
                </span>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close match analysis modal"
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 dark:text-slate-500 hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <OrganizationOverviewCard
            organization={mandate.organization}
            variant="compact"
          />
          {mandate.educationRequirement && (
            <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300">
                Education / Minimum Qualification
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                {mandate.educationRequirement}
              </p>
            </div>
          )}
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center space-y-3">
              <Loader2 className="h-10 w-10 text-purple-600 dark:text-purple-400 animate-spin" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                Analyzing competency fit with QuestEdge AI...
              </p>
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Evaluating skills, experience depth, notice period, and requirements
              </p>
            </div>
          ) : error ? (
            <div className="p-6 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl text-center space-y-2">
              <AlertTriangle className="h-8 w-8 text-red-500 mx-auto" />
              <p className="text-sm font-semibold text-red-800 dark:text-red-300">{error}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setError(null);
                  setLoading(true);
                }}
              >
                Retry Analysis
              </Button>
            </div>
          ) : match ? (
            <>
              {/* Score Summary Banner */}
              <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-50 dark:from-slate-900 to-emerald-50/40 dark:to-emerald-950/30 border border-emerald-100 dark:border-emerald-900/60 flex flex-col sm:flex-row items-center gap-5">
                {/* Radial Gauge */}
                <div className="relative flex items-center justify-center shrink-0 w-28 h-28 rounded-full bg-white dark:bg-slate-900 shadow-md border border-slate-100 dark:border-slate-800">
                  <div className="text-center">
                    <span className="text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
                      {score}%
                    </span>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Match Fit
                    </span>
                  </div>
                </div>

                <div className="flex-1 text-center sm:text-left space-y-2">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${verdictConfig.bg}`}
                    >
                      {verdictConfig.label}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Evaluation score derived from verified qualifications
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {match.aiSummary}
                  </p>
                  {isUnrelatedField && (
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Outside your current career track — experience is weighted minimally and logistics are not counted unless you add this role to your target preferences.
                    </p>
                  )}
                </div>
              </div>

              {/* 4 Score Breakdown Meters */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Match Breakdown
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Hover or tap info for scoring reason
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {BREAKDOWN_DIMENSIONS.map(({ key, label, max, barClass }) => {
                    const rawValue = match.scoreBreakdown[key];
                    const value = Math.min(max, Math.max(0, Number(rawValue) || 0));
                    const isLogisticsNotCounted =
                      isUnrelatedField && key === "preferencesFit" && value === 0;
                    const widthPct = Math.min(100, Math.max(0, (value / max) * 100));
                    const reason = getBreakdownReason(key, match, mandate);
                    const isTooltipOpen = activeTooltip?.key === key;
                    const tooltipId = `match-breakdown-tip-${key}`;

                    const openHoverTip = () => {
                      clearTooltipTimer();
                      setActiveTooltip((prev) =>
                        prev?.pinned && prev.key !== key ? prev : { key, pinned: prev?.key === key ? prev.pinned : false },
                      );
                    };

                    const scheduleCloseTip = () => {
                      clearTooltipTimer();
                      tooltipCloseTimerRef.current = setTimeout(() => {
                        setActiveTooltip((prev) =>
                          prev?.key === key && !prev.pinned ? null : prev,
                        );
                      }, 180);
                    };

                    return (
                      <div
                        key={key}
                        className="relative p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900"
                      >
                        <div className="flex justify-between items-center text-xs mb-1.5 gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                              {label}
                            </span>
                            <button
                              type="button"
                              aria-label={
                                isLogisticsNotCounted
                                  ? `Why ${label} is not counted`
                                  : `Why ${label} scored ${value} out of ${max}`
                              }
                              aria-describedby={tooltipId}
                              onPointerEnter={(e) => {
                                if (e.pointerType === "mouse") openHoverTip();
                              }}
                              onPointerLeave={(e) => {
                                if (e.pointerType === "mouse") scheduleCloseTip();
                              }}
                              onFocus={() => {
                                clearTooltipTimer();
                                setActiveTooltip((prev) =>
                                  prev?.key === key ? prev : { key, pinned: false },
                                );
                              }}
                              onBlur={() => {
                                clearTooltipTimer();
                                setActiveTooltip((prev) =>
                                  prev?.key === key ? null : prev,
                                );
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                clearTooltipTimer();
                                setActiveTooltip((prev) =>
                                  prev?.key === key && prev.pinned
                                    ? null
                                    : { key, pinned: true },
                                );
                              }}
                              className="inline-flex items-center justify-center rounded-full p-0.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 transition-colors shrink-0"
                            >
                              <Info className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <span className="font-bold text-slate-900 dark:text-slate-100 shrink-0">
                            {isLogisticsNotCounted ? (
                              <span className="text-slate-500 dark:text-slate-400 font-semibold">
                                Not counted
                              </span>
                            ) : (
                              `${value} / ${max} pts`
                            )}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${barClass} rounded-full transition-all duration-500`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <div
                          id={tooltipId}
                          role="tooltip"
                          onPointerEnter={(e) => {
                            if (e.pointerType === "mouse") openHoverTip();
                          }}
                          onPointerLeave={(e) => {
                            if (e.pointerType === "mouse") scheduleCloseTip();
                          }}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => e.stopPropagation()}
                          className={
                            isTooltipOpen
                              ? "absolute left-2 right-2 top-full mt-1.5 z-30 rounded-lg border border-slate-700/90 bg-slate-900 text-slate-100 dark:bg-slate-800 dark:border-slate-700 px-3 py-2 text-[11px] leading-relaxed shadow-lg pointer-events-auto"
                              : "sr-only"
                          }
                        >
                          {reason}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Matched vs Missing Skills */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-emerald-100 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/30 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    Matched Skills ({match.matchedSkills.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {match.matchedSkills.length > 0 ? (
                      match.matchedSkills.map((s) => (
                        <span
                          key={s}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shadow-2xs"
                        >
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                          {s}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-slate-500">None detected</span>
                    )}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-amber-100 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/30 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    Missing / Desired Skills ({match.missingSkills.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {match.missingSkills.length > 0 ? (
                      match.missingSkills.map((s) => (
                        <span
                          key={s}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shadow-2xs"
                        >
                          {s}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                        All mandatory requirements satisfied!
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Strengths & Growth Areas */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Evaluation Insights
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Key Strengths
                    </div>
                    <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
                      {match.strengths.map((str, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="text-emerald-500 font-bold shrink-0">•</span>
                          <span>{str}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      Areas for Consideration
                    </div>
                    <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
                      {match.gaps.length > 0 ? (
                        match.gaps.map((gap, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="text-amber-500 font-bold shrink-0">•</span>
                            <span>{gap}</span>
                          </li>
                        ))
                      ) : (
                        <li className="text-emerald-600 dark:text-emerald-400 font-medium">
                          No significant qualification gaps identified.
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onClose}
              className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Close
            </Button>
            <ShareMandateButton
              variant="outline"
              label="Share"
              shareContext="candidate"
              mandate={mandate}
            />
          </div>

          <div className="flex items-center gap-2">
            {onSave && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onSave(mandate.id)}
                className={isSaved ? "text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800" : "text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"}
              >
                <Bookmark className="h-4 w-4 mr-1.5" />
                {isSaved ? "Saved" : "Save Job"}
              </Button>
            )}
            {onApply && (
              <Button
                size="sm"
                disabled={applyState.disabled}
                title={applyState.title}
                onClick={() => onApply(mandate.id)}
                className={
                  applyState.disabled
                    ? "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 cursor-default"
                    : "bg-emerald-700 hover:bg-emerald-800 text-white font-semibold shadow-xs"
                }
              >
                <CheckCircle2 className="h-4 w-4 mr-1.5" />
                {applyState.label}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
