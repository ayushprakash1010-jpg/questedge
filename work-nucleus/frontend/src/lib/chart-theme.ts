// Shared Recharts theme — Paper `05b · Components & data` (Evergreen scale).
// Palettes were validated for colorblind separation and surface contrast; keep
// hex values here so dashboards never re-declare chart colors inline.
//
// - funnelRamp: ordinal, one hue. Index 0 = first stage; later stages are darker.
// - categorical: max 4 series (3 for scatter). No purple — reserved for AI.
// - budget vs primary: neutral reference bar beside the Evergreen value bar.

export interface ChartTheme {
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

export const CHART_THEME: ChartTheme = {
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
