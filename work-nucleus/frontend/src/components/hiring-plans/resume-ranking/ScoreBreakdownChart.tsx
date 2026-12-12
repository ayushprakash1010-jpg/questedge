"use client";

import React from "react";
import {
  Wrench,
  Briefcase,
  FolderKanban,
  GraduationCap,
  Building2,
  BarChart3,
  Handshake,
  MapPin,
} from "lucide-react";

interface DimensionScore {
  score: number;
  maxScore: number;
  evidence: string[];
  comment: string;
}

interface ScoreBreakdown {
  skillsMatch: DimensionScore;
  experienceRelevance: DimensionScore;
  projectRelevance: DimensionScore;
  educationCertifications: DimensionScore;
  domainIndustryFit: DimensionScore;
  roleSeniorityFit: DimensionScore;
  culturalSoftSignals: DimensionScore;
  logisticsAvailability: DimensionScore;
}

const DIMENSION_CONFIG: Array<{
  key: keyof ScoreBreakdown;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "skillsMatch", label: "Skills Match", Icon: Wrench },
  { key: "experienceRelevance", label: "Experience", Icon: Briefcase },
  { key: "projectRelevance", label: "Projects", Icon: FolderKanban },
  { key: "educationCertifications", label: "Education", Icon: GraduationCap },
  { key: "domainIndustryFit", label: "Domain Fit", Icon: Building2 },
  { key: "roleSeniorityFit", label: "Seniority", Icon: BarChart3 },
  { key: "culturalSoftSignals", label: "Cultural", Icon: Handshake },
  { key: "logisticsAvailability", label: "Logistics", Icon: MapPin },
];

function barColor(ratio: number): string {
  if (ratio >= 0.8) return "bg-emerald-500";
  if (ratio >= 0.6) return "bg-teal-600";
  if (ratio >= 0.4) return "bg-amber-500";
  return "bg-red-400";
}

interface ScoreBreakdownChartProps {
  scoreBreakdown: ScoreBreakdown;
  compact?: boolean;
  showEvidence?: boolean;
}

export default function ScoreBreakdownChart({
  scoreBreakdown,
  compact = false,
  showEvidence = false,
}: ScoreBreakdownChartProps) {
  if (!scoreBreakdown) return null;

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2.5"}>
      {DIMENSION_CONFIG.map(({ key, label, Icon }) => {
        const dim = scoreBreakdown[key];
        if (!dim) return null;

        const rawComment = (dim.comment || "").trim();
        const commentLower = rawComment.toLowerCase();
        const isExcludedWeight = Number(dim.maxScore) === 0;

        const isExplicitConflict =
          commentLower.includes("conflict") ||
          commentLower.includes("mismatch") ||
          commentLower.includes("cannot") ||
          commentLower.includes("unwilling") ||
          commentLower.includes("refused") ||
          commentLower.includes("unavailable");

        // Omitted / not mentioned signals (e.g. logistics omitted in resume)
        const isUnspecified =
          !isExcludedWeight &&
          dim.score === 0 &&
          !isExplicitConflict &&
          (commentLower.includes("neutral") ||
            commentLower.includes("not specified") ||
            commentLower.includes("not mentioned") ||
            commentLower.includes("unspecified") ||
            commentLower.includes("no info") ||
            commentLower.includes("omitted") ||
            commentLower.includes("n/a") ||
            commentLower === "neutral." ||
            commentLower === "" ||
            key === "logisticsAvailability");

        const displayComment = isExcludedWeight
          ? rawComment || "Excluded (0% default weight)"
          : isUnspecified && (commentLower === "neutral." || commentLower === "neutral" || !rawComment)
            ? "Not specified in resume"
            : rawComment;

        const isNeutralDisplay = isExcludedWeight || isUnspecified;
        const ratio = dim.maxScore > 0 ? dim.score / dim.maxScore : 0;
        const pct = isNeutralDisplay ? 0 : Math.round(ratio * 100);

        return (
          <div key={key}>
            <div className="flex items-center gap-2">
              {!compact && <Icon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />}
              <span
                className={`${
                  compact ? "text-[11px] w-16" : "text-xs w-24"
                } text-slate-600 dark:text-slate-400 shrink-0`}
              >
                {label}
              </span>
              <div
                className={`flex-1 ${
                  compact ? "h-2" : "h-3"
                } bg-slate-100 dark:bg-slate-800 print:bg-slate-100 print:border print:border-slate-300 rounded-full overflow-hidden`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isNeutralDisplay ? "bg-slate-200 dark:bg-slate-700" : barColor(ratio)
                  }`}
                  style={{
                    width: `${pct}%`,
                    WebkitPrintColorAdjust: "exact",
                    printColorAdjust: "exact",
                  }}
                />
              </div>
              <span
                className={`${
                  compact ? "text-[10px]" : "text-xs"
                } ${
                  isNeutralDisplay
                    ? "font-medium text-slate-400 dark:text-slate-500"
                    : "font-mono text-slate-700 dark:text-slate-300"
                } w-12 text-right shrink-0`}
                title={
                  isExcludedWeight
                    ? "Excluded (0% weight)"
                    : isUnspecified
                      ? "Not specified in resume (neutral)"
                      : undefined
                }
              >
                {isExcludedWeight ? "0% wt" : isUnspecified ? "N/A" : `${dim.score}/${dim.maxScore}`}
              </span>
            </div>
            {showEvidence && displayComment && (
              <p
                className={`text-[11px] ${
                  isNeutralDisplay ? "text-slate-400 dark:text-slate-500 italic" : "text-slate-500 dark:text-slate-400"
                } ml-8 mt-0.5`}
              >
                {displayComment}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export type { ScoreBreakdown, DimensionScore };
