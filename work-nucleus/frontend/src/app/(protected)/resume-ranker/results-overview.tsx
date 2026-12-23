import * as React from "react";
import { Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Presentational pieces for the Quick Resume Ranker results view (screen only).
// The printed report has its own markup in page.tsx.

export type FitFilter = "ALL" | "TOP" | "GOOD" | "REVIEW" | "KNOCKED_OUT";

export interface ResultStat {
  label: string;
  value: React.ReactNode;
  hint: string;
  tone?: "default" | "danger";
}

export function ResultsOverview({
  stats,
  summary,
}: {
  stats: ResultStat[];
  summary?: React.ReactNode;
}) {
  return (
    <Card className="print:hidden">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:p-6 lg:grid-cols-4 lg:gap-x-0 lg:divide-x lg:divide-slate-200 dark:lg:divide-slate-800">
        {stats.map((stat) => (
          <div key={stat.label} className="min-w-0 lg:px-6 lg:first:pl-0 lg:last:pr-0">
            <dt className="text-[13px] font-medium text-slate-600 dark:text-slate-300">{stat.label}</dt>
            <dd
              className={cn(
                "mt-1 text-2xl font-bold tracking-tight tabular-nums",
                stat.tone === "danger"
                  ? "text-red-700 dark:text-red-400"
                  : "text-slate-900 dark:text-slate-100"
              )}
            >
              {stat.value}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{stat.hint}</dd>
          </div>
        ))}
      </dl>

      {summary ? (
        <div className="border-t border-slate-200 px-5 py-4 sm:px-6 dark:border-slate-800">
          <h2 className="flex items-center gap-2 font-sans text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Sparkles className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            AI candidate pool assessment
          </h2>
          <div className="mt-1.5 max-w-5xl text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {summary}
          </div>
        </div>
      ) : null}
    </Card>
  );
}

const FILTER_DOTS: Record<Exclude<FitFilter, "ALL">, string> = {
  TOP: "bg-emerald-500",
  GOOD: "bg-amber-500",
  REVIEW: "bg-rose-400",
  KNOCKED_OUT: "bg-rose-700",
};

export function FitFilterBar({
  value,
  onChange,
  options,
}: {
  value: FitFilter;
  onChange: (next: FitFilter) => void;
  options: Array<{ value: FitFilter; label: string; count: number }>;
}) {
  return (
    <div role="group" aria-label="Filter by fit" className="flex flex-wrap items-center gap-2">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
              selected
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            )}
          >
            {option.value !== "ALL" ? (
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-2 rounded-full",
                  selected ? "bg-white" : FILTER_DOTS[option.value]
                )}
              />
            ) : null}
            {option.label}
            <span
              className={cn(
                "tabular-nums",
                selected ? "text-emerald-100" : "text-slate-500 dark:text-slate-400"
              )}
            >
              {option.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
