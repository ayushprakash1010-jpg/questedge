import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Card, CardContent, type CardProps } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// KPI summary card — Paper `05b · Components & data` (KpiCard).
// One neutral tone for most metrics, an amber `attention` tone only when the
// value is waiting on the user, and a red `danger` tone for problems. No
// rainbow accent stripes. Legacy `accent` keys (indigo, cyan, purple, …) stay
// valid and resolve to a tone so un-migrated pages compile unchanged; callers
// can still override `iconBg` / `iconColor` per card.

type Accent = NonNullable<CardProps["accent"]>;
type TrendDirection = "up" | "down" | "neutral";
export type KpiTone = "neutral" | "attention" | "danger";

const accentTone: Record<Accent, KpiTone> = {
  primary: "neutral",
  forest: "neutral",
  teal: "neutral",
  emerald: "neutral",
  purple: "neutral",
  indigo: "neutral",
  cyan: "neutral",
  amber: "attention",
  red: "danger",
};

const toneStyles: Record<
  KpiTone,
  { card: string; tileBg: string; tileColor: string; sub: string; dot?: string }
> = {
  neutral: {
    card: "",
    tileBg: "bg-mint-50 ring-1 ring-forest-100 dark:bg-slate-800 dark:ring-slate-700",
    tileColor: "text-emerald-700 dark:text-emerald-400",
    sub: "text-slate-500 dark:text-slate-400",
  },
  attention: {
    card: "border-amber-200 dark:border-amber-900/60",
    tileBg: "bg-amber-100 dark:bg-amber-950/60",
    tileColor: "text-amber-700 dark:text-amber-300",
    sub: "font-medium text-amber-800 dark:text-amber-300",
    dot: "bg-amber-600 dark:bg-amber-400",
  },
  danger: {
    card: "border-red-200 dark:border-red-900/60",
    tileBg: "bg-red-50 dark:bg-red-950/50",
    tileColor: "text-red-600 dark:text-red-300",
    sub: "font-medium text-red-700 dark:text-red-300",
    dot: "bg-red-600 dark:bg-red-400",
  },
};

const trendClass: Record<TrendDirection, { color: string; Icon: React.ComponentType<{ className?: string }> }> = {
  up: { color: "text-emerald-700 dark:text-emerald-400", Icon: ArrowUpRight },
  down: { color: "text-red-600 dark:text-red-400", Icon: ArrowDownRight },
  neutral: { color: "text-slate-500 dark:text-slate-400", Icon: Minus },
};

export interface KpiCardProps {
  title: string;
  value: React.ReactNode;
  subValue?: React.ReactNode;
  icon: React.ReactNode;
  /** Legacy color key; resolves to a tone. Prefer `tone`. */
  accent?: Accent;
  /** Explicit tone; overrides the tone derived from `accent`. */
  tone?: KpiTone;
  iconBg?: string;
  iconColor?: string;
  trend?: { label: string; direction?: TrendDirection };
  className?: string;
  onClick?: () => void;
}

export function KpiCard({
  title,
  value,
  subValue,
  icon,
  accent = "primary",
  tone,
  iconBg,
  iconColor,
  trend,
  className,
  onClick,
}: KpiCardProps) {
  const resolvedTone = tone ?? accentTone[accent] ?? "neutral";
  const styles = toneStyles[resolvedTone];
  const direction = trend?.direction ?? "up";
  const t = trendClass[direction];

  return (
    <Card
      onClick={onClick}
      className={cn(
        "card-hover",
        styles.card,
        onClick && "cursor-pointer",
        className
      )}
    >
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{title}</p>
            <p className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 dark:text-slate-50">
              {value}
            </p>
            {subValue ? (
              <p className={cn("mt-2 flex items-center gap-1.5 text-xs", styles.sub)}>
                {styles.dot ? (
                  <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", styles.dot)} />
                ) : null}
                <span className="min-w-0">{subValue}</span>
              </p>
            ) : null}
          </div>
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              iconBg ?? styles.tileBg,
              iconColor ?? styles.tileColor,
              "[&>svg]:h-[18px] [&>svg]:w-[18px]"
            )}
          >
            {icon}
          </div>
        </div>
        {trend ? (
          <div className="mt-3 flex items-center gap-1 text-xs font-medium">
            <t.Icon className={cn("h-3 w-3", t.color)} />
            <span className={t.color}>{trend.label}</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
