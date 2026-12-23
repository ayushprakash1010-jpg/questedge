"use client";

import React, { useId, useState } from "react";

interface ScoringWeights {
  skillsMatch: number;
  experienceRelevance: number;
  projectRelevance: number;
  educationCertifications: number;
  domainIndustryFit: number;
  roleSeniorityFit: number;
  culturalSoftSignals: number;
  logisticsAvailability: number;
}

const DIMENSION_LABELS: Record<keyof ScoringWeights, string> = {
  skillsMatch: "Skills Match",
  experienceRelevance: "Experience",
  projectRelevance: "Projects",
  educationCertifications: "Education",
  domainIndustryFit: "Domain Fit",
  roleSeniorityFit: "Seniority Fit",
  culturalSoftSignals: "Cultural Signals",
  logisticsAvailability: "Logistics",
};

const DIMENSION_COLORS: Record<
  keyof ScoringWeights,
  { fill: string; dot: string; activeStroke: string }
> = {
  skillsMatch: { fill: "#059669", dot: "bg-[#059669]", activeStroke: "#047857" },
  experienceRelevance: { fill: "#2F5FD0", dot: "bg-[#2F5FD0]", activeStroke: "#24499F" },
  projectRelevance: { fill: "#0E3F2B", dot: "bg-[#0E3F2B]", activeStroke: "#082A1C" },
  educationCertifications: { fill: "#B4317A", dot: "bg-[#B4317A]", activeStroke: "#8E2560" },
  domainIndustryFit: { fill: "#D86B1F", dot: "bg-[#D86B1F]", activeStroke: "#B25516" },
  roleSeniorityFit: { fill: "#0F766E", dot: "bg-[#0F766E]", activeStroke: "#115E59" },
  culturalSoftSignals: { fill: "#E11D48", dot: "bg-[#E11D48]", activeStroke: "#BE123C" },
  logisticsAvailability: { fill: "#64748B", dot: "bg-[#64748B]", activeStroke: "#475569" },
};

const DEFAULT_WEIGHTS: ScoringWeights = {
  skillsMatch: 35,
  experienceRelevance: 25,
  projectRelevance: 20,
  educationCertifications: 5,
  domainIndustryFit: 5,
  roleSeniorityFit: 10,
  culturalSoftSignals: 0,
  logisticsAvailability: 0,
};

function polarToCartesian(cx: number, cy: number, r: number, angleInDegrees: number) {
  const rad = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutSlice(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startAngle: number,
  endAngle: number
) {
  if (endAngle - startAngle >= 359.99) {
    endAngle = startAngle + 359.99;
  }
  const outerStart = polarToCartesian(cx, cy, rOuter, startAngle);
  const outerEnd = polarToCartesian(cx, cy, rOuter, endAngle);
  const innerStart = polarToCartesian(cx, cy, rInner, startAngle);
  const innerEnd = polarToCartesian(cx, cy, rInner, endAngle);

  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArcFlag} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArcFlag} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

interface WeightCustomizerProps {
  weights: ScoringWeights;
  onChange: (weights: ScoringWeights) => void;
}

export default function WeightCustomizer({ weights, onChange }: WeightCustomizerProps) {
  const [hoveredKey, setHoveredKey] = useState<keyof ScoringWeights | null>(null);
  const idPrefix = useId();

  const total = Object.values(weights).reduce((s, v) => s + v, 0);
  const isValid = total === 100;

  const handleChange = (key: keyof ScoringWeights, value: number) => {
    onChange({ ...weights, [key]: value });
  };

  const handleReset = () => onChange({ ...DEFAULT_WEIGHTS });

  // Calculate slice angles for the Donut Chart
  const keys = Object.keys(DIMENSION_LABELS) as Array<keyof ScoringWeights>;
  const divisor = total > 0 ? total : 100;

  let currentAngle = 0;
  const slices = keys.map((key) => {
    const val = Math.max(0, weights[key]);
    const sweepAngle = (val / divisor) * 360;
    const startAngle = currentAngle;
    const endAngle = currentAngle + sweepAngle;
    currentAngle = endAngle;

    return {
      key,
      label: DIMENSION_LABELS[key],
      value: val,
      color: DIMENSION_COLORS[key].fill,
      activeColor: DIMENSION_COLORS[key].activeStroke,
      startAngle,
      endAngle,
      sweepAngle,
    };
  });

  const activeHoveredSlice = hoveredKey ? slices.find((s) => s.key === hoveredKey) : null;

  return (
    // Sized by its container, not the screen: it sits in columns of very different widths.
    <div className="@container space-y-3">
      {/* Header with Total status and Reset */}
      <div className="flex items-start justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Weight distribution
          </h4>
          <span
            className={`text-xs px-2 py-0.5 rounded-full font-semibold tabular-nums transition-colors ${
              isValid
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60"
                : "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60"
            }`}
          >
            {total}% allocated
          </span>
          {!isValid && (
            <span className="text-[13px] text-red-700 dark:text-red-400 font-medium">
              Must equal 100%
            </span>
          )}
          <p className="basis-full text-[13px] text-slate-500 dark:text-slate-400">
            Adjust sliders to reallocate criteria weights (0% excludes from score)
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="shrink-0 text-[13px] text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 font-medium hover:underline cursor-pointer"
        >
          Reset defaults
        </button>
      </div>

      {/* Main Container: Donut Wheel on Left + Sliders on Right */}
      <div className="grid grid-cols-1 @xl:grid-cols-[10rem_minmax(0,1fr)] gap-5 items-center bg-slate-50/70 dark:bg-slate-800/50 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
        {/* Left: Donut Wheel */}
        <div className="flex items-center justify-center">
          <div className="relative w-40 h-40 flex items-center justify-center">
            {/* Hover Tooltip Pill pointing to active slice */}
            {activeHoveredSlice && (
              <div className="absolute -top-3 z-10 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-700 text-white text-xs font-medium shadow-md flex items-center gap-1.5 animate-in fade-in zoom-in-95 duration-150">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeHoveredSlice.color }}
                />
                <span className="whitespace-nowrap">{activeHoveredSlice.label}</span>
                <span className="tabular-nums text-emerald-300 font-semibold">
                  {activeHoveredSlice.value}%
                </span>
              </div>
            )}

            <svg
              viewBox="0 0 200 200"
              className="w-full h-full transform -rotate-90"
              aria-hidden="true"
            >
              {slices.map((slice) => {
                if (slice.sweepAngle <= 0.1) return null;
                const isHovered = hoveredKey === slice.key;
                const path = describeDonutSlice(
                  100,
                  100,
                  54,
                  isHovered ? 86 : 80,
                  slice.startAngle,
                  slice.endAngle
                );

                return (
                  <path
                    key={slice.key}
                    d={path}
                    fill={slice.color}
                    opacity={hoveredKey && !isHovered ? 0.35 : 1}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredKey(slice.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  />
                );
              })}
            </svg>

            {/* Center Donut Info */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-2">
              <span
                className={`text-xl font-bold tabular-nums leading-none tracking-tight transition-colors ${
                  activeHoveredSlice
                    ? "text-slate-900 dark:text-slate-100"
                    : isValid
                    ? "text-slate-800 dark:text-slate-200"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {hoveredKey ? `${weights[hoveredKey]}%` : `${total}%`}
              </span>
              <span
                className={`text-xs mt-1 leading-tight transition-colors max-w-[72px] ${
                  isValid || activeHoveredSlice
                    ? "text-slate-600 dark:text-slate-300"
                    : "text-red-700 dark:text-red-400"
                }`}
              >
                {hoveredKey ? DIMENSION_LABELS[hoveredKey] : "Allocated"}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Sliders */}
        <div className="grid grid-cols-1 @md:grid-cols-2 gap-2.5">
          {keys.map((key) => {
            const isHovered = hoveredKey === key;
            const colorMeta = DIMENSION_COLORS[key];

            return (
              <div
                key={key}
                onMouseEnter={() => setHoveredKey(key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={`px-2.5 py-2 rounded-lg border bg-white dark:bg-slate-900 transition-colors ${
                  isHovered
                    ? "border-emerald-400 dark:border-emerald-700"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                {/* Row 1: Label + Percentage */}
                <div className="flex items-center justify-between gap-1.5 mb-1.5 text-[13px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${colorMeta.dot}`}
                      style={{ backgroundColor: colorMeta.fill }}
                    />
                    <label
                      htmlFor={`${idPrefix}-${key}`}
                      className="font-medium text-slate-800 dark:text-slate-200 truncate cursor-pointer"
                    >
                      {DIMENSION_LABELS[key]}
                    </label>
                  </div>
                  <span
                    className={`font-semibold tabular-nums shrink-0 ${
                      weights[key] > 0
                        ? "text-slate-900 dark:text-slate-100"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {weights[key]}%
                  </span>
                </div>

                {/* Row 2: Full Width Range Slider */}
                <div className="relative flex items-center pt-0.5">
                  <input
                    id={`${idPrefix}-${key}`}
                    type="range"
                    min={0}
                    max={50}
                    value={weights[key]}
                    aria-valuetext={`${weights[key]}%`}
                    onChange={(e) =>
                      handleChange(key, parseInt(e.target.value, 10))
                    }
                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-emerald-700 focus:outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export { DEFAULT_WEIGHTS };
export type { ScoringWeights };
