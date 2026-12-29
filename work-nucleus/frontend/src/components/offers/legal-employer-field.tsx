"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";

export interface OfferEmployerInfo {
  /** Name the letter uses when the field is left blank. */
  defaultName: string;
  isConfidential: boolean;
  hiddenClientName: string | null;
}

interface LegalEmployerFieldProps {
  employer?: OfferEmployerInfo | null;
  value: string;
  onChange: (value: string) => void;
}

/**
 * Lets HR name the legal employer on one offer. It always starts empty: on a confidential role the
 * hidden client may only be named if HR types it or presses the button.
 */
export function LegalEmployerField({ employer, value, onChange }: LegalEmployerFieldProps) {
  const id = useId();
  const clientName = employer?.hiddenClientName;

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
        Legal employer on this letter (optional)
      </label>
      <Input
        id={id}
        maxLength={160}
        autoComplete="off"
        placeholder="Registered company name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-hint`}
      />
      <div id={`${id}-hint`}>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          If left blank, the letter says{" "}
          {employer ? <strong>{employer.defaultName}</strong> : "the job's public company name"}.
        </p>
        {employer?.isConfidential && (
          <div className="mt-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <p>
              This role hides the client, and &ldquo;{employer.defaultName}&rdquo; isn&apos;t ideal
              on a legal contract. A name entered here is shown to this candidate on the offer,
              background check and joining pages. The job stays confidential for everyone else.
            </p>
            {clientName && value.trim() !== clientName && (
              <button
                type="button"
                onClick={() => onChange(clientName)}
                className="mt-1.5 font-semibold underline"
              >
                Name the client: {clientName}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
