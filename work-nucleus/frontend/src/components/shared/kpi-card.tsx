import * as React from "react";
import Link from "next/link";
import { Card, CardContent, type CardProps } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// KPI summary card — Paper `05b · Components & data` (KpiCard).
// One neutral tone for most metrics, an amber `attention` tone only when the
// value is waiting on the user, and a red `danger` tone for problems. No
// rainbow accent stripes. Legacy `accent` keys (indigo, cyan, purple, …) stay
// valid and resolve to a tone so un-migrated pages compile unchanged; callers
// can still override `iconBg` / `iconColor` per card.

type Accent = NonNullable<CardProps["accent"]>;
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

export interface KpiCardProps {
  title: string;
  value: React.ReactNode;
  /** Keep it to one short line: an extra row stretches every card beside it. */
  subValue?: React.ReactNode;
  icon: React.ReactNode;
  /** Legacy color key; resolves to a tone. Prefer `tone`. */
  accent?: Accent;
  /** Explicit tone; overrides the tone derived from `accent`. */
  tone?: KpiTone;
  iconBg?: string;
  iconColor?: string;
  className?: string;
  /** Turns the whole card into a link, so the keyboard can reach it too. */
  href?: string;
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
  className,
  href,
}: KpiCardProps) {
  const resolvedTone = tone ?? accentTone[accent] ?? "neutral";
  const styles = toneStyles[resolvedTone];

  const card = (
    <Card className={cn("card-hover", href && "h-full", styles.card, className)}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{title}</p>
            <p className="mt-2 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 dark:text-slate-50">
              {value}
            </p>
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
        {subValue ? (
          <p className={cn("mt-2 flex items-center gap-1.5 text-xs", styles.sub)}>
            {styles.dot ? (
              <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", styles.dot)} />
            ) : null}
            <span className="min-w-0">{subValue}</span>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );

  if (!href) return card;
  // The focus ring comes from the global :focus-visible style.
  return (
    <Link href={href} className="block rounded-xl">
      {card}
    </Link>
  );
}
