"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  CheckCircle,
  AlertTriangle,
  Star,
  Mail,
  Phone,
  Globe,
  ExternalLink,
  Copy,
  Check,
  FileText,
  Briefcase,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ScoreBreakdownChart, { type ScoreBreakdown } from "./ScoreBreakdownChart";

interface RankedCandidateData {
  rank: number;
  candidateId: string;
  candidateName: string;
  totalScore: number;
  verdict: string;
  scoreBreakdown: ScoreBreakdown;
  strengths: string[];
  gaps: string[];
  standoutFactors: string[];
  comparisonNote: string;
  recommendation: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
  currentRole?: string;
  currentCompany?: string;
  experienceYears?: number | string;
  location?: string;
  skills?: string[];
  isDisqualified?: boolean;
  disqualificationReason?: string;
  knockoutStatus?: "PASS" | "FAIL" | "NEEDS_VERIFICATION";
  verificationFlags?: string[];
}

// The print: sizes keep the printed report as compact as it was before the
// on-screen text grew.
const sectionTitleClass =
  "mb-1.5 text-[13px] font-semibold text-slate-900 dark:text-slate-100 print:text-xs";
const bodyTextClass =
  "text-[13px] leading-relaxed text-slate-700 dark:text-slate-300 print:text-xs";
const contactChipClass =
  "inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[13px] text-slate-700 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-700 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors print:px-2 print:py-0.5 print:text-[11px]";

function verdictBadge(verdict: string, score?: number, isDisqualified?: boolean) {
  if (isDisqualified) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 px-2.5 py-0.5 rounded-full text-xs print:text-[11px] font-semibold border bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
        Knocked Out
      </span>
    );
  }

  let effectiveVerdict = verdict;
  if (typeof score === "number" && !isNaN(score)) {
    if (score >= 85) effectiveVerdict = "EXCELLENT_FIT";
    else if (score >= 70) effectiveVerdict = "STRONG_FIT";
    else if (score >= 55) effectiveVerdict = "PARTIAL_FIT";
    else effectiveVerdict = "WEAK_FIT";
  }

  const map: Record<string, { bg: string; text: string; label: string }> = {
    EXCELLENT_FIT: { bg: "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60", text: "text-emerald-700 dark:text-emerald-400", label: "Excellent Fit" },
    STRONG_FIT: { bg: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-900/60", text: "text-teal-800 dark:text-teal-300", label: "Strong Fit" },
    GOOD_FIT: { bg: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-900/60", text: "text-teal-800 dark:text-teal-300", label: "Strong Fit" },
    PARTIAL_FIT: { bg: "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60", text: "text-amber-700 dark:text-amber-400", label: "Moderate Fit" },
    WEAK_FIT: { bg: "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60", text: "text-rose-700 dark:text-rose-400", label: "Weak Fit / Mismatch" },
  };
  const v = map[effectiveVerdict] || map.PARTIAL_FIT;
  return (
    <span className={`inline-flex shrink-0 items-center px-2.5 py-0.5 rounded-full text-xs print:text-[11px] font-semibold border ${v.bg} ${v.text}`}>
      {v.label}
    </span>
  );
}

function scoreBadgeColor(score: number, isDisqualified?: boolean): string {
  if (isDisqualified) return "text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800";
  if (score >= 85) return "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60";
  if (score >= 70) return "text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-900/60";
  if (score >= 55) return "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60";
  return "text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60";
}

function getCardTierClasses(score: number, isDisqualified?: boolean): { leftBorder: string } {
  // The dark: copies are needed because the card's own dark border colour would win otherwise.
  if (isDisqualified) return { leftBorder: "border-l-rose-500 dark:border-l-rose-500" };
  if (score >= 85) return { leftBorder: "border-l-emerald-500 dark:border-l-emerald-500" };
  if (score >= 70) return { leftBorder: "border-l-teal-600 dark:border-l-teal-600" };
  if (score >= 55) return { leftBorder: "border-l-amber-500 dark:border-l-amber-500" };
  return { leftBorder: "border-l-rose-500 dark:border-l-rose-500" };
}

export function formatCandidateName(name?: string): string {
  if (!name) return "Candidate";
  const trimmed = name.trim();
  const lettersOnly = trimmed.replace(/[^A-Za-z]/g, "");
  if (
    lettersOnly.length > 0 &&
    (lettersOnly === lettersOnly.toUpperCase() ||
      lettersOnly === lettersOnly.toLowerCase())
  ) {
    return trimmed
      .toLowerCase()
      .split(/\s+/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }
  return trimmed;
}

function getSubtitle(c: RankedCandidateData): string {
  const parts: string[] = [];
  if (c.currentRole && c.currentCompany) {
    parts.push(`${c.currentRole} @ ${c.currentCompany}`);
  } else if (c.currentRole) {
    parts.push(c.currentRole);
  } else if (c.currentCompany) {
    parts.push(c.currentCompany);
  }

  if (c.experienceYears !== undefined && c.experienceYears !== null && c.experienceYears !== "") {
    const yrStr = String(c.experienceYears).trim();
    const yrLower = yrStr.toLowerCase();
    if (yrLower.includes("exp") || yrLower.includes("yr")) {
      parts.push(yrStr);
    } else {
      parts.push(`${yrStr} ${Number(yrStr) === 1 ? "yr" : "yrs"} exp`);
    }
  } else if (c.scoreBreakdown?.experienceRelevance?.evidence?.[0]) {
    parts.push(c.scoreBreakdown.experienceRelevance.evidence[0]);
  }

  if (c.location) {
    parts.push(c.location);
  }

  return parts.join(" • ");
}

function getTopSkills(c: RankedCandidateData): string[] {
  if (Array.isArray(c.skills) && c.skills.length > 0) {
    return c.skills.slice(0, 3);
  }
  if (Array.isArray(c.scoreBreakdown?.skillsMatch?.evidence)) {
    const extracted: string[] = [];
    for (const ev of c.scoreBreakdown.skillsMatch.evidence) {
      if (typeof ev === "string") {
        const cleaned = ev
          .replace(/^(strong|deep|hands-on|good|solid|proven)\s+/i, "")
          .replace(/\s+(skills|proficiency|expertise|experience|knowledge)$/i, "")
          .trim();
        if (cleaned && cleaned.length <= 25) extracted.push(cleaned);
      }
    }
    if (extracted.length > 0) return extracted.slice(0, 3);
  }
  return [];
}

interface RankedCandidateCardProps {
  candidate: RankedCandidateData;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onViewResume?: () => void;
  isCompared?: boolean;
  onToggleCompare?: () => void;
  isHighlighted?: boolean;
}

const LEGACY_FLAG_LABELS: Record<string, string> = {
  NEEDS_VERIFICATION: "Verify unlisted eligibility & logistics details during screening",
  LOGISTICS_FAIL: "Confirm location, work model & relocation alignment during screening",
  WORK_AUTH_FAIL: "Confirm work authorization / visa sponsorship eligibility during screening",
  SECURITY_ALERT: "Suspicious prompt-injection text in resume was ignored during evaluation",
};

function formatVerificationFlagForDisplay(flag: string): string {
  const trimmed = flag.trim();
  const upper = trimmed.toUpperCase();
  if (LEGACY_FLAG_LABELS[upper]) return LEGACY_FLAG_LABELS[upper];
  if (/^[A-Z][A-Z0-9_]{2,}$/.test(trimmed)) {
    const words = trimmed.toLowerCase().replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return trimmed;
}

export default function RankedCandidateCard({
  candidate,
  defaultExpanded = false,
  expanded: controlledExpanded,
  onToggleExpand,
  onViewResume,
  isCompared = false,
  onToggleCompare,
  isHighlighted = false,
}: RankedCandidateCardProps) {
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const toggle = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded(!internalExpanded);
    }
  };
  const [copied, setCopied] = useState(false);
  const c = candidate;
  const displayName = formatCandidateName(c.candidateName);

  const handleCopySummary = (e: React.MouseEvent) => {
    e.stopPropagation();
    const summaryText = [
      `Candidate: ${displayName} (Rank #${c.rank})`,
      `Score: ${Math.round(c.totalScore)}/100 • Verdict: ${c.verdict.replace(/_/g, " ")}`,
      c.email ? `Email: ${c.email}` : "",
      c.phone ? `Phone: ${c.phone}` : "",
      c.linkedin ? `LinkedIn: ${c.linkedin}` : "",
      c.github ? `GitHub: ${c.github}` : "",
      "",
      "Top Strengths:",
      ...(c.strengths || []).map((s) => `• ${s}`),
      "",
      "Identified Gaps:",
      ...(c.gaps || []).map((g) => `• ${g}`),
      c.recommendation ? `\nRecommendation: ${c.recommendation}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    if (navigator?.clipboard) {
      navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isDisqualified = Boolean(
    c.isDisqualified || (c.scoreBreakdown as any)?.isDisqualified
  );
  const disqualificationReason =
    c.disqualificationReason ||
    (c.scoreBreakdown as any)?.disqualificationReason ||
    "Did not meet required criteria";
  const verificationFlags: string[] = Array.isArray(c.verificationFlags)
    ? c.verificationFlags
    : Array.isArray((c.scoreBreakdown as any)?.verificationFlags)
      ? (c.scoreBreakdown as any).verificationFlags
      : [];

  const subtitle = getSubtitle(c);
  const topSkills = getTopSkills(c);
  const topStrength = c.strengths && c.strengths.length > 0 ? c.strengths[0] : null;
  const tier = getCardTierClasses(c.totalScore, isDisqualified);
  const detailsId = `candidate-details-${c.candidateId}`;
  const CopyIcon = copied ? Check : Copy;

  let borderStateClass = isDisqualified
    ? "border-rose-200 dark:border-rose-900/60 shadow-xs hover:shadow-md"
    : "border-slate-200 dark:border-slate-800 shadow-xs hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700";

  if (isHighlighted) {
    borderStateClass =
      "border-emerald-600 ring-4 ring-emerald-400/30 shadow-lg shadow-emerald-600/10";
  } else if (isCompared) {
    borderStateClass =
      "border-emerald-300 dark:border-emerald-800 ring-2 ring-emerald-600/20 shadow-xs hover:shadow-md";
  }

  return (
    <div
      id={`candidate-card-${c.candidateId}`}
      className={`rounded-xl border border-l-4 bg-white dark:bg-slate-900 ${tier.leftBorder} ${borderStateClass} transition-all duration-200 ease-out print:shadow-none print:border-slate-300 print:bg-white print:transform-none break-inside-avoid print:mb-5`}
    >
      {/* Primary Card Bar (clickable to toggle expand) */}
      <div
        className="px-4 sm:px-5 py-3.5 cursor-pointer print:cursor-default"
        onClick={toggle}
      >
        <div className="flex items-start justify-between gap-3">
          {/* Left: Checkbox + Rank + Name/Badges + Subtitle */}
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="flex shrink-0 flex-col-reverse items-center gap-2 sm:flex-row sm:items-start sm:gap-3">
              {/* Compare Checkbox */}
              {onToggleCompare && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={Boolean(isCompared)}
                  aria-label={`Select ${displayName} to compare`}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onToggleCompare();
                  }}
                  className={`mt-0.5 shrink-0 flex items-center justify-center w-5 h-5 rounded-sm border transition-colors print:hidden cursor-pointer ${
                    isCompared
                      ? "bg-emerald-700 border-emerald-700 text-white"
                      : "bg-white dark:bg-slate-900 border-slate-400 dark:border-slate-600 hover:border-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/60"
                  }`}
                  title={isCompared ? "Deselect candidate" : "Select candidate to compare (up to 4)"}
                >
                  {isCompared && <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />}
                </button>
              )}

              {/* Rank Number */}
              <div className="flex shrink-0 items-center justify-center min-w-8 h-6">
                <span
                  className={`leading-none font-bold tabular-nums ${
                    isDisqualified
                      ? "text-xs text-rose-700 dark:text-rose-400 bg-rose-100 dark:bg-rose-900/40 px-1.5 py-1 rounded-sm border border-rose-300 dark:border-rose-800"
                      : c.rank <= 3
                        ? "text-lg sm:text-xl text-emerald-700 dark:text-emerald-400"
                        : "text-lg sm:text-xl text-slate-800 dark:text-slate-200"
                  }`}
                >
                  {isDisqualified ? "KO" : `#${c.rank}`}
                </span>
              </div>
            </div>

            {/* Name, Fit Badge, Subtitle */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="min-w-0 break-words text-base font-bold text-slate-900 dark:text-slate-100">
                  {displayName}
                </h3>
                {verdictBadge(c.verdict, c.totalScore, isDisqualified)}
                {!isDisqualified && verificationFlags.length > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-full text-xs print:text-[11px] font-semibold border bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    Verify in Screening ({verificationFlags.length})
                  </span>
                )}
              </div>

              {subtitle ? (
                <p className="mt-0.5 flex items-start gap-1.5 text-[13px] text-slate-600 dark:text-slate-400 print:text-xs">
                  <Briefcase
                    className="mt-0.5 hidden sm:block w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="line-clamp-3 sm:line-clamp-1">{subtitle}</span>
                </p>
              ) : (
                <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400 print:text-xs">
                  Evaluated Candidate
                </p>
              )}
            </div>
          </div>

          {/* Right: Quick Actions, Score, Expand */}
          <div className="flex items-center gap-1.5 shrink-0">
            {onViewResume && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onViewResume();
                }}
                className="hidden sm:inline-flex px-2.5 text-[13px]"
                title="View original resume"
                aria-label={`View resume of ${displayName}`}
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span className="hidden lg:inline">View Resume</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCopySummary}
              className="hidden sm:inline-flex px-2.5 text-[13px]"
              title="Copy evaluation summary for Slack/Email"
              aria-label={copied ? "Copied!" : `Copy summary of ${displayName}`}
            >
              <CopyIcon className="w-4 h-4" aria-hidden="true" />
              <span className="hidden lg:inline">{copied ? "Copied!" : "Copy Summary"}</span>
            </Button>

            <span
              className={`inline-flex items-baseline ml-1 px-2.5 py-1 rounded-lg font-bold tabular-nums border ${scoreBadgeColor(
                c.totalScore,
                isDisqualified
              )}`}
            >
              <span className="text-base leading-5 print:text-sm">{Math.round(c.totalScore)}</span>
              <span className="text-xs font-semibold">/100</span>
            </span>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
              aria-expanded={isExpanded}
              aria-controls={detailsId}
              aria-label={`${isExpanded ? "Hide" : "Show"} details for ${displayName}`}
              className="-mr-1.5 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors print:hidden"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Knockout reason, or what to check in screening */}
        {isDisqualified ? (
          <p className="mt-2.5 px-2.5 py-1.5 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-[13px] leading-snug text-rose-900 dark:text-rose-200 print:text-xs">
            <span className="font-semibold">Failed required:</span> {disqualificationReason}
          </p>
        ) : verificationFlags.length > 0 ? (
          <p className="mt-2.5 px-2.5 py-1.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 text-[13px] leading-snug text-amber-900 dark:text-amber-200 print:text-xs">
            <span className="font-semibold">Verify:</span>{" "}
            {Array.from(new Set(verificationFlags.map(formatVerificationFlagForDisplay))).join(" · ")}
          </p>
        ) : null}

        {/* Collapsed Signal Strip (ONLY visible when collapsed, hidden when expanded and hidden in print) */}
        {!isExpanded && (topSkills.length > 0 || topStrength) && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
            {/* Top 3 Skill Chips */}
            {topSkills.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {topSkills.map((skill, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center px-2 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}

            {/* Top 1 Strength Preview */}
            {topStrength && (
              <div className="flex items-center gap-1.5 text-[13px] text-slate-600 dark:text-slate-400 min-w-0 basis-full sm:basis-0 sm:grow sm:justify-end">
                <CheckCircle
                  className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">{topStrength}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expanded details (shown on screen when expanded, ALWAYS visible in print so all candidates show full details) */}
      <div
        id={detailsId}
        className={`border-t border-slate-100 dark:border-slate-800 print:border-slate-200 px-4 sm:px-5 py-4 space-y-5 print:space-y-4 ${
          isExpanded ? "block" : "hidden print:block"
        }`}
      >
        {/* Phones have no room for these in the card header */}
        <div className="flex flex-wrap gap-2 sm:hidden print:hidden">
          {onViewResume && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onViewResume}
              className="text-[13px]"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              View Resume
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopySummary}
            className="text-[13px]"
          >
            <CopyIcon className="w-4 h-4" aria-hidden="true" />
            {copied ? "Copied!" : "Copy Summary"}
          </Button>
        </div>

        {/* Contact links row */}
        {(c.email || c.phone || c.linkedin || c.github) && (
          <div className="flex flex-wrap items-center gap-2">
            {c.email && (
              <a
                href={`mailto:${c.email}`}
                onClick={(e) => e.stopPropagation()}
                className={contactChipClass}
                title={`Email ${displayName}`}
              >
                <Mail className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span className="truncate max-w-[260px] print:max-w-none">{c.email}</span>
              </a>
            )}
            {c.phone && (
              <a
                href={`tel:${c.phone}`}
                onClick={(e) => e.stopPropagation()}
                className={contactChipClass}
                title={`Call ${displayName}`}
              >
                <Phone className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span>{c.phone}</span>
              </a>
            )}
            {c.linkedin && (
              <a
                href={c.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className={contactChipClass}
                title="LinkedIn Profile"
              >
                <Globe className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span>LinkedIn</span>
              </a>
            )}
            {c.github && (
              <a
                href={c.github}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className={contactChipClass}
                title="GitHub Profile"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span>GitHub</span>
              </a>
            )}
          </div>
        )}

        {/* Strengths & Gaps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
          {/* Strengths */}
          <div>
            <h4 className={sectionTitleClass}>Strengths</h4>
            <div className="space-y-1.5">
              {(c.strengths || []).map((s, i) => (
                <div key={i} className={`flex items-start gap-2 ${bodyTextClass}`}>
                  <CheckCircle
                    className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1 print:mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{s}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Gaps */}
          <div>
            <h4 className={sectionTitleClass}>Gaps & missing areas</h4>
            <div className="space-y-1.5">
              {(c.gaps || []).map((g, i) => (
                <div key={i} className={`flex items-start gap-2 ${bodyTextClass}`}>
                  <AlertTriangle
                    className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-1 print:mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{g}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Standout Factors */}
        {c.standoutFactors && c.standoutFactors.length > 0 && (
          <div>
            <h4 className={sectionTitleClass}>Standout factors</h4>
            <div className="flex flex-wrap gap-1.5">
              {(c.standoutFactors || []).map((f, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-md text-[13px] print:text-xs font-medium text-amber-900 dark:text-amber-200"
                >
                  <Star className="w-3.5 h-3.5 shrink-0 text-amber-500 fill-amber-400" aria-hidden="true" />
                  {f}
                </span>
              ))}
            </div>
          </div>
        )}

        {(c.comparisonNote || c.recommendation) && (
          <div
            className={`grid grid-cols-1 gap-3 print:gap-4 ${
              c.comparisonNote && c.recommendation ? "lg:grid-cols-2 print:grid-cols-1" : ""
            }`}
          >
            {/* Why This Rank */}
            {c.comparisonNote && (
              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
                <h4 className={sectionTitleClass}>Why this rank</h4>
                <p className={bodyTextClass}>{c.comparisonNote}</p>
              </div>
            )}

            {/* Recommendation */}
            {c.recommendation && (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 rounded-lg p-3.5">
                <h4 className={sectionTitleClass}>Recommendation</h4>
                <p className={bodyTextClass}>{c.recommendation}</p>
              </div>
            )}
          </div>
        )}

        {/* Detailed Score Breakdown */}
        <div>
          <h4 className={sectionTitleClass}>Score breakdown</h4>
          <ScoreBreakdownChart
            scoreBreakdown={c.scoreBreakdown}
            showEvidence
          />
        </div>
      </div>
    </div>
  );
}

export type { RankedCandidateData };
