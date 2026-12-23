"use client";

import React from "react";
import { Lock, SlidersHorizontal, AlertTriangle } from "lucide-react";

export interface ShortlistingRules {
  locationCompatibility: "REQUIRED" | "RELAXED";
  mandatorySkills: "REQUIRED" | "RELAXED";
  minimumExperience: "REQUIRED" | "RELAXED";
  seniorityLevel: "REQUIRED" | "RELAXED";
  requiredEducation: "REQUIRED" | "RELAXED";
  requiredCertification: "REQUIRED" | "RELAXED";
  workAuthorization: "REQUIRED" | "RELAXED";
}

export const DEFAULT_SHORTLISTING_RULES: ShortlistingRules = {
  locationCompatibility: "RELAXED",
  mandatorySkills: "RELAXED",
  minimumExperience: "RELAXED",
  seniorityLevel: "RELAXED",
  requiredEducation: "RELAXED",
  requiredCertification: "RELAXED",
  workAuthorization: "RELAXED",
};

const RULE_CONFIG: Array<{
  key: keyof ShortlistingRules;
  label: string;
  description: string;
}> = [
  {
    key: "locationCompatibility",
    label: "Location compatibility",
    description: "Location & work model (onsite, hybrid, or remote)",
  },
  {
    key: "mandatorySkills",
    label: "Mandatory skills",
    description: "Core must-have technical and functional skills",
  },
  {
    key: "minimumExperience",
    label: "Minimum experience",
    description: "Must meet or exceed required minimum years",
  },
  {
    key: "seniorityLevel",
    label: "Seniority level",
    description: "Career level, scope, and title alignment",
  },
  {
    key: "requiredEducation",
    label: "Required education",
    description: "Degree, academic branch, or level",
  },
  {
    key: "requiredCertification",
    label: "Required certification",
    description: "Mandatory licenses, certifications, credentials",
  },
  {
    key: "workAuthorization",
    label: "Work authorization",
    description: "Work visa, permit, or legal eligibility",
  },
];

interface ShortlistingRulesProps {
  rules: ShortlistingRules;
  onChange: (rules: ShortlistingRules) => void;
}

export default function ShortlistingRulesComponent({
  rules,
  onChange,
}: ShortlistingRulesProps) {
  const handleToggle = (key: keyof ShortlistingRules, mode: "REQUIRED" | "RELAXED") => {
    onChange({
      ...rules,
      [key]: mode,
    });
  };

  const requiredCount = Object.values(rules).filter((v) => v === "REQUIRED").length;

  return (
    // Sized by its container, not the screen: it sits in columns of very different widths.
    <div className="@container space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5">
      {/* Header with Title and Subtitle */}
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Shortlisting rules (knockout criteria)
          </h4>
          {requiredCount > 0 && (
            <span className="text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-900/60">
              {requiredCount} {requiredCount === 1 ? "knockout gate" : "knockout gates"} active
            </span>
          )}
        </div>
        <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
          Choose how strictly each JD requirement should affect shortlisting.{" "}
          <span className="font-medium text-slate-700 dark:text-slate-300">Required</span> must match,
          or the candidate is knocked out.{" "}
          <span className="font-medium text-slate-700 dark:text-slate-300">Relaxed</span> is only a
          ranking preference.
        </p>
      </div>

      {/* List of Rules */}
      <div className="grid grid-cols-1 @4xl:grid-cols-2 gap-2">
        {RULE_CONFIG.map(({ key, label, description }) => {
          const isRequired = rules[key] === "REQUIRED";

          return (
            <div
              key={key}
              className={`flex flex-col @sm:flex-row @sm:items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 rounded-lg border transition-colors ${
                isRequired
                  ? "bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  {label}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                  {description}
                </p>
              </div>

              {/* Segmented toggle: only Required is filled, so active knockouts stand out */}
              <div
                role="group"
                aria-label={label}
                className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => handleToggle(key, "REQUIRED")}
                  aria-pressed={isRequired}
                  className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
                    isRequired
                      ? "bg-emerald-700 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                  title="Candidate is rejected outright if this criteria is not met"
                >
                  <Lock
                    className={`w-3.5 h-3.5 ${isRequired ? "text-white" : "text-slate-400 dark:text-slate-500"}`}
                    aria-hidden="true"
                  />
                  <span>Required</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggle(key, "RELAXED")}
                  aria-pressed={!isRequired}
                  className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
                    !isRequired
                      ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                  title="Soft criteria: factored into score breakdown without disqualifying candidate"
                >
                  <SlidersHorizontal
                    className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500"
                    aria-hidden="true"
                  />
                  <span>Relaxed</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {requiredCount > 0 && (
        <div className="bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3.5 py-3 text-[13px] leading-relaxed text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <span>
            <strong>Gatekeeper Active:</strong> {requiredCount}{" "}
            {requiredCount === 1 ? "rule is" : "rules are"} set to <strong>Required</strong>.
            Confirmed mismatches are tagged as <em>Knocked Out</em>; details missing from a static CV (like visa/location) are flagged <em>Verify in Screening</em> instead of auto-rejected.
          </span>
        </div>
      )}
    </div>
  );
}
