import { Check, Clock } from "lucide-react";

export interface TimelineStage {
  title: string;
  subtitle: string;
  date: string;
  status: "done" | "active" | "pending-amber" | "upcoming";
}

interface TimelineStatusCardProps {
  title: string;
  subtitle: string;
  refCode: string;
  stages: TimelineStage[];
  footerNote?: {
    label: string;
    value: string;
  };
}

export function TimelineStatusCard({
  title,
  subtitle,
  refCode,
  stages,
  footerNote,
}: TimelineStatusCardProps) {
  return (
    <div className="overflow-hidden rounded-[16px] bg-[var(--qe-bg-canvas)] shadow-[0_32px_64px_-24px_rgba(0,0,0,0.5)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 border-b border-[var(--qe-border-subtle)] px-6 py-5 sm:px-7">
        <div className="flex flex-col gap-1">
          <h3
            className="text-[18px] font-extrabold leading-6 tracking-[-0.015em] text-[var(--qe-text-primary)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {title}
          </h3>
          <p className="text-[14px] leading-5 text-[var(--qe-text-muted)]">{subtitle}</p>
        </div>
        <span
          className="shrink-0 rounded-[6px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-2 py-1 text-[12px] font-semibold leading-4 tracking-[0.02em] text-[var(--qe-text-secondary)]"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {refCode}
        </span>
      </div>

      {/* Stages */}
      <div className="flex flex-col px-6 pb-1 pt-6 sm:px-7">
        {stages.map((stage, idx) => {
          const isLast = idx === stages.length - 1;
          const connectorDone = stage.status === "done";

          return (
            <div key={stage.title} className="flex gap-4">
              {/* Vertical Rail */}
              <div className="flex w-6 shrink-0 flex-col items-center">
                {stage.status === "done" && (
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--qe-brand-primary)] text-white">
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
                  </div>
                )}
                {stage.status === "active" && (
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-[var(--qe-brand-primary)] bg-[var(--qe-brand-primary-subtle)]">
                    <div className="h-2 w-2 rounded-full bg-[var(--qe-brand-primary)]" />
                  </div>
                )}
                {stage.status === "pending-amber" && (
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-[var(--qe-accent-signal)] bg-[#FEF3C7] text-[var(--qe-accent-signal)]">
                    <Clock className="h-3.5 w-3.5 stroke-[2.2]" aria-hidden="true" />
                  </div>
                )}
                {stage.status === "upcoming" && (
                  <div className="h-6 w-6 shrink-0 rounded-full border-2 border-[var(--qe-border-strong)] bg-white" />
                )}

                {!isLast && (
                  <div
                    className={`w-[2px] flex-1 ${
                      connectorDone
                        ? "bg-[var(--qe-brand-primary)]"
                        : "bg-[var(--qe-border-subtle)]"
                    }`}
                  />
                )}
              </div>

              {/* Stage Text */}
              <div
                className={`flex min-w-0 flex-1 flex-col gap-0.5 ${
                  isLast ? "pb-6" : "pb-[22px]"
                }`}
              >
                <div
                  className={`text-[15px] font-semibold leading-6 ${
                    stage.status === "upcoming"
                      ? "text-[var(--qe-text-muted)]"
                      : "text-[var(--qe-text-primary)]"
                  }`}
                >
                  {stage.title}
                </div>
                <div
                  className={`text-[14px] leading-snug ${
                    stage.status === "active"
                      ? "font-medium text-[var(--qe-brand-primary)]"
                      : stage.status === "pending-amber"
                        ? "font-medium text-[#B45309]"
                        : "text-[var(--qe-text-muted)]"
                  }`}
                >
                  {stage.subtitle}
                </div>
              </div>

              {/* Date Lane */}
              <div
                className={`w-16 shrink-0 text-right text-[13px] leading-6 sm:w-24 ${
                  stage.status === "active" || stage.status === "pending-amber"
                    ? "font-semibold text-[var(--qe-text-primary)]"
                    : stage.status === "upcoming"
                      ? "font-medium text-[var(--qe-text-muted)]"
                      : "font-medium text-[var(--qe-text-secondary)]"
                }`}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {stage.date}
              </div>
            </div>
          );
        })}
      </div>

      {/* Optional Footer Strip */}
      {footerNote && (
        <div className="flex items-center justify-between bg-[var(--qe-brand-secondary-subtle)] px-6 py-3.5 sm:px-7">
          <span className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
            {footerNote.label}
          </span>
          <span
            className="text-[15px] font-bold leading-5 text-[var(--qe-brand-secondary)]"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {footerNote.value}
          </span>
        </div>
      )}
    </div>
  );
}
