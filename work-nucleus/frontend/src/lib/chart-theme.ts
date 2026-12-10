import { useTheme } from "next-themes";

// Shared Recharts theme — Paper `05b · Components & data` (Evergreen scale).
// Palettes were validated for colorblind separation and surface contrast; keep
// hex values here so dashboards never re-declare chart colors inline.
//
// - funnelRamp: ordinal, one hue. Index 0 = first stage. Light mode reads
//   light → dark (later stages darker); dark mode reads dark → light so later
//   stages stay the most visible on slate surfaces.
// - categorical: max 4 series (3 for scatter). No purple — reserved for AI.
// - budget vs primary: neutral reference bar beside the Evergreen value bar.

export interface ChartTheme {
  mode: "light" | "dark";
  primary: string;
  funnelRamp: readonly string[];
  categorical: readonly string[];
  axisTick: string;
  grid: string;
  baseline: string;
  budget: string;
  labelInk: string;
  cursorFill: string;
  areaFillOpacity: number;
  tooltip: { background: string; border: string; label: string };
}

export const CHART_THEME: Record<"light" | "dark", ChartTheme> = {
  light: {
    mode: "light",
    primary: "#059669",
    funnelRamp: ["#3FB68B", "#059669", "#047857", "#065f46", "#0e3f2b"],
    categorical: ["#059669", "#2F5FD0", "#D86B1F", "#B4317A"],
    axisTick: "#64748B",
    grid: "#EEF2F0",
    baseline: "#CBD5E1",
    budget: "#CBD5E1",
    labelInk: "#334155",
    cursorFill: "rgba(5, 150, 105, 0.06)",
    areaFillOpacity: 0.18,
    tooltip: { background: "#FFFFFF", border: "#E2E8F0", label: "#0F172A" },
  },
  dark: {
    mode: "dark",
    primary: "#10B981",
    funnelRamp: ["#065f46", "#047857", "#059669", "#34d399", "#6ee7b7"],
    categorical: ["#10B981", "#5B8DEF", "#E2773A", "#E0609F"],
    axisTick: "#94A3B8",
    grid: "rgba(148, 163, 184, 0.14)",
    baseline: "#475569",
    budget: "#475569",
    labelInk: "#CBD5E1",
    cursorFill: "rgba(16, 185, 129, 0.08)",
    areaFillOpacity: 0.22,
    tooltip: { background: "#0F172A", border: "#334155", label: "#F1F5F9" },
  },
};

/**
 * Picks a ramp color for stage `index` of `count` ordered stages, spreading
 * fewer stages evenly across the ramp so the first and last stages always use
 * its two ends.
 */
export function rampColor(ramp: readonly string[], index: number, count: number): string {
  if (ramp.length === 0) return "#059669";
  if (count <= 1) return ramp[ramp.length - 1];
  const position = Math.round((index * (ramp.length - 1)) / (count - 1));
  return ramp[Math.min(Math.max(position, 0), ramp.length - 1)];
}

/** Resolves the chart theme from the app's next-themes state (respects forcedTheme). */
export function useChartTheme(): ChartTheme {
  const { resolvedTheme, forcedTheme } = useTheme();
  return (forcedTheme ?? resolvedTheme) === "dark" ? CHART_THEME.dark : CHART_THEME.light;
}
