import * as React from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Trophy,
  UploadCloud,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Presentational pieces for the Quick Resume Ranker setup view.
// State and handlers live in page.tsx.

/** Toolbar and section buttons: 36px tall, 13px text. */
export const toolButtonClass = "h-9 px-3 text-[13px]";

function StepBadge({
  step,
  done,
  invalid = false,
}: {
  step: number;
  done: boolean;
  invalid?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums",
        invalid
          ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900/60"
          : done
            ? "bg-emerald-700 text-white"
            : "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700"
      )}
    >
      {invalid ? (
        <AlertTriangle className="h-3.5 w-3.5" />
      ) : done ? (
        <Check className="h-4 w-4" />
      ) : (
        step
      )}
    </span>
  );
}

export function SectionHeader({
  step,
  done,
  titleId,
  title,
  description,
  actions,
}: {
  step: number;
  done: boolean;
  titleId: string;
  title: string;
  description: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-slate-200 px-5 py-4 sm:px-6 dark:border-slate-800">
      <div className="flex min-w-0 grow basis-32 items-center gap-3">
        <StepBadge step={step} done={done} />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <div className="mt-0.5 min-h-5 text-[13px] leading-5 text-slate-500 dark:text-slate-400">
            {description}
          </div>
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Same header, but the whole row opens and closes the section. */
export function SectionToggle({
  step,
  done,
  title,
  description,
  open,
  panelId,
  onToggle,
}: {
  step: number;
  done: boolean;
  title: string;
  description: string;
  open: boolean;
  panelId: string;
  onToggle: () => void;
}) {
  return (
    <h2>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className={cn(
          "flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50 sm:px-6 dark:hover:bg-slate-800/60",
          open ? "rounded-t-xl border-b border-slate-200 dark:border-slate-800" : "rounded-xl"
        )}
      >
        <StepBadge step={step} done={done} invalid={!done} />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </span>
          <span
            className={cn(
              "mt-0.5 block font-sans text-[13px]",
              done ? "text-slate-500 dark:text-slate-400" : "font-medium text-red-700 dark:text-red-300"
            )}
          >
            {description}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 font-sans text-[13px] font-medium text-slate-600 dark:text-slate-300">
          {open ? "Hide" : "Configure"}
          <ChevronDown
            className={cn("h-4 w-4 transition-transform", open && "rotate-180")}
            aria-hidden="true"
          />
        </span>
      </button>
    </h2>
  );
}

export function Field({
  label,
  htmlFor,
  required = false,
  meta,
  className,
  children,
}: {
  label: string;
  /** Leave out when the control names itself (SkillComboboxInput does). */
  htmlFor?: string;
  required?: boolean;
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const labelClass = "text-[13px] font-medium text-slate-700 dark:text-slate-300";
  const labelText = (
    <>
      {label}
      {required ? (
        <span className="ml-0.5 text-red-600 dark:text-red-400" aria-hidden="true">
          *
        </span>
      ) : null}
    </>
  );
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        {htmlFor ? (
          <label htmlFor={htmlFor} className={labelClass}>
            {labelText}
          </label>
        ) : (
          <span className={labelClass}>{labelText}</span>
        )}
        {meta ? (
          <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">{meta}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function ProgressSweep() {
  return (
    <div className="h-1 overflow-hidden bg-emerald-100 dark:bg-emerald-950" aria-hidden="true">
      <div className="h-full w-1/2 animate-brand-indeterminate bg-emerald-600 dark:bg-emerald-500" />
    </div>
  );
}

export function StatusBanner({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/40"
    >
      <div className="flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] font-medium text-emerald-900 dark:text-emerald-200">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
        <span className="min-w-0 truncate">{children}</span>
      </div>
      <ProgressSweep />
    </div>
  );
}

/** Click target for the file picker. Drops are handled by the surrounding card. */
export function ResumeDropZone({
  count,
  max,
  dragging,
  disabled,
  onBrowse,
}: {
  count: number;
  max: number;
  dragging: boolean;
  disabled: boolean;
  onBrowse: () => void;
}) {
  const isEmpty = count === 0;
  const slotsLeft = max - count;

  if (slotsLeft <= 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-4 py-3 text-center text-[13px] text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
        All {max} slots are used. Remove a resume to add another.
      </p>
    );
  }

  return (
    <button
      type="button"
      onClick={onBrowse}
      disabled={disabled}
      className={cn(
        "flex w-full flex-1 flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        isEmpty ? "min-h-64 py-8" : "min-h-20 py-4",
        dragging
          ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40"
          : "border-slate-300 bg-slate-50/60 hover:border-emerald-600 hover:bg-emerald-50/50 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-emerald-600 dark:hover:bg-emerald-950/30"
      )}
    >
      {isEmpty ? (
        <UploadCloud
          aria-hidden="true"
          className={cn(
            "mb-3 h-9 w-9",
            dragging ? "text-emerald-700 dark:text-emerald-400" : "text-slate-400 dark:text-slate-500"
          )}
        />
      ) : null}
      <span
        className={cn(
          "font-semibold text-slate-900 dark:text-slate-100",
          isEmpty ? "text-[15px]" : "text-[13px]"
        )}
      >
        {dragging
          ? "Drop to add resumes"
          : isEmpty
            ? "Drag and drop resumes here, or click to browse"
            : "Drop more resumes here, or click to browse"}
      </span>
      <span className="mt-1 max-w-sm text-[13px] text-slate-500 dark:text-slate-400">
        {isEmpty
          ? `PDF, DOCX or TXT, up to ${max}. Name, role, experience, contact details and skills are picked up for you.`
          : `PDF, DOCX or TXT. ${slotsLeft} ${slotsLeft === 1 ? "slot" : "slots"} left.`}
      </span>
    </button>
  );
}

export interface RunCheck {
  id: string;
  label: string;
  done: boolean;
  onSelect: () => void;
}

/** Always-visible footer: what is still missing, any error, and the Rank button. */
export function RunBar({
  checks,
  busyMessage,
  error,
  onDismissError,
  resumeCount,
  canRank,
  loading,
  onRank,
}: {
  checks: RunCheck[];
  busyMessage: string | null;
  error: string | null;
  onDismissError: () => void;
  resumeCount: number;
  canRank: boolean;
  loading: boolean;
  onRank: () => void;
}) {
  const nextCheck = checks.find((check) => !check.done);

  return (
    // Sticks above <main>'s bottom padding, which clears the phone navigation except at
    // 640-767px. The page-colored strip hides content scrolling past underneath.
    <div className="sticky bottom-[env(safe-area-inset-bottom)] z-20 before:absolute before:-inset-x-1 before:-bottom-6 before:top-1/2 before:bg-background sm:max-md:bottom-[calc(3rem+env(safe-area-inset-bottom))]">
      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
        {loading ? <ProgressSweep /> : null}

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 border-b border-red-200 bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-800 sm:px-5 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{error}</span>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss message"
              className="-mr-1 shrink-0 rounded-md p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
          <div id="ranker-run-status" className="min-w-0 flex-1">
            {busyMessage ? (
              <p
                role="status"
                className="flex items-center gap-2.5 text-[13px] font-medium text-slate-700 dark:text-slate-200"
              >
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-emerald-700 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="line-clamp-2">{busyMessage}</span>
              </p>
            ) : (
              <>
                <ul className="hidden flex-wrap items-center gap-x-6 gap-y-1 md:flex">
                  {checks.map((check) => (
                    <li key={check.id}>
                      <RunCheckButton check={check} />
                    </li>
                  ))}
                </ul>
                <div className="md:hidden">
                  {nextCheck ? (
                    <RunCheckButton check={nextCheck} />
                  ) : (
                    <p className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                      Ready to rank
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          <Button
            type="button"
            size="lg"
            onClick={onRank}
            disabled={!canRank}
            aria-describedby="ranker-run-status"
            className={cn(
              "shrink-0 px-5 font-semibold",
              loading
                ? "disabled:opacity-80"
                : "disabled:bg-slate-200 disabled:text-slate-500 disabled:opacity-100 disabled:shadow-none dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
            )}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Analyzing...
              </>
            ) : (
              <>
                <Trophy className="h-4 w-4" aria-hidden="true" />
                {resumeCount === 0
                  ? "Rank Resumes"
                  : `Rank ${resumeCount} Resume${resumeCount !== 1 ? "s" : ""}`}
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

function RunCheckButton({ check }: { check: RunCheck }) {
  return (
    <button
      type="button"
      onClick={check.onSelect}
      className="group flex items-center gap-2 rounded-md text-left text-[13px]"
    >
      {check.done ? (
        <CheckCircle2
          className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
      ) : (
        <span
          aria-hidden="true"
          className="h-4 w-4 shrink-0 rounded-full border-2 border-amber-500 dark:border-amber-400"
        />
      )}
      <span
        className={cn(
          "group-hover:underline",
          check.done
            ? "text-slate-600 dark:text-slate-300"
            : "font-medium text-amber-800 dark:text-amber-300"
        )}
      >
        {check.label}
      </span>
    </button>
  );
}
