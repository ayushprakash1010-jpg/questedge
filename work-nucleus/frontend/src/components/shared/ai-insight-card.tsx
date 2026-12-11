import * as React from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, Info, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// AI recommendation card — see design-system-v2/CLAUDE.md §7 (AI insight card).
// Three severities map 1:1 to the v2 `severityConfig` colors. The optional
// recommendation block sits at the bottom of the card with a tinted-white
// background so the recommendation reads as a distinct sub-block.

type Severity = "info" | "warning" | "critical";

interface SeverityConfig {
  bg: string;
  border: string;
  iconBg: string;
  iconColor: string;
  recBorder: string;
  recLabel: string;
  linkColor: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const severityConfig: Record<Severity, SeverityConfig> = {
  info: {
    bg: "bg-teal-50/50 dark:bg-teal-950/30",
    border: "border-teal-200 dark:border-teal-800",
    iconBg: "bg-teal-100 dark:bg-teal-900/40",
    iconColor: "text-teal-700 dark:text-teal-300",
    recBorder: "border-teal-200/40 dark:border-teal-800/60",
    recLabel: "text-teal-800 dark:text-teal-300",
    linkColor: "text-teal-700 dark:text-teal-300 hover:text-teal-900 dark:hover:text-teal-200",
    Icon: Info,
  },
  warning: {
    bg: "bg-amber-50/50 dark:bg-amber-950/30",
    border: "border-amber-200 dark:border-amber-800",
    iconBg: "bg-amber-100 dark:bg-amber-900/40",
    iconColor: "text-amber-600 dark:text-amber-400",
    recBorder: "border-amber-200/40",
    recLabel: "text-amber-900 dark:text-amber-200",
    linkColor: "text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200",
    Icon: AlertTriangle,
  },
  critical: {
    bg: "bg-red-50/50 dark:bg-red-950/30",
    border: "border-red-200 dark:border-red-800",
    iconBg: "bg-red-100 dark:bg-red-900/40",
    iconColor: "text-red-600 dark:text-red-400",
    recBorder: "border-red-200/40",
    recLabel: "text-red-700 dark:text-red-400",
    linkColor: "text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300",
    Icon: AlertCircle,
  },
};

export interface AiInsightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  severity: Severity;
  title: string;
  description: React.ReactNode;
  recommendation?: React.ReactNode;
  category?: string;
  /** Optional internal href for a direct action link at the bottom of the card */
  actionHref?: string;
  /** Label text shown next to the arrow icon on the action link */
  actionLabel?: string;
}

export function AiInsightCard({
  severity,
  title,
  description,
  recommendation,
  category,
  actionHref,
  actionLabel,
  className,
  ...props
}: AiInsightCardProps) {
  const cfg = severityConfig[severity];

  return (
    <div
      className={cn(
        "flex gap-3 rounded-xl border p-5 transition-shadow duration-200 hover:shadow-md",
        cfg.bg,
        cfg.border,
        className
      )}
      {...props}
    >
      <div
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
          cfg.iconBg
        )}
      >
        <cfg.Icon className={cn("h-3.5 w-3.5", cfg.iconColor)} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {description}
        </p>
        {recommendation ? (
          <div
            className={cn(
              "mt-2.5 rounded-lg border bg-white/70 px-3 py-2.5",
              cfg.recBorder
            )}
          >
            <p
              className={cn(
                "mb-0.5 text-[10px] font-bold uppercase tracking-wider",
                cfg.recLabel
              )}
            >
              Recommendation
            </p>
            <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {recommendation}
            </p>
          </div>
        ) : null}
        <div className="mt-2 flex items-center justify-between">
          {category ? (
            <Badge variant="outline" className="text-[10px]">
              {category}
            </Badge>
          ) : (
            <span />
          )}
          {actionHref && actionLabel && (
            <Link
              href={actionHref}
              className={cn(
                "flex items-center gap-1 text-[11px] font-semibold transition-colors",
                cfg.linkColor
              )}
              onClick={(e) => e.stopPropagation()}
            >
              {actionLabel}
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
