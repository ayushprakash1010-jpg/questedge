import { useId } from "react";
import { Button } from "@/components/ui/button";

/** The id of a job form field's wrapper, so a problem listed elsewhere can lead to it. */
export const fieldElementId = (field: string) => `mandate-field-${field}`;

/** What must be removed from a field before the job can be public. */
export function FieldIssues({ messages = [] }: { messages?: string[] }) {
  return (
    <div role="alert">
      {messages.map((message) => (
        <p key={message} className="text-xs font-medium text-red-700 dark:text-red-400">
          {message}
        </p>
      ))}
    </div>
  );
}

/** Shown when the user edited fields while AI was filling in the form. Their text is kept. */
export function AiVersionBanner({
  fields,
  onUse,
  onDismiss,
}: {
  fields: string;
  onUse: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-xl border border-purple-200 dark:border-purple-900/60 bg-purple-50/70 dark:bg-purple-950/40 px-4 py-3 text-sm text-purple-950 dark:text-purple-100 sm:flex-row sm:items-center sm:justify-between"
    >
      <p>
        You edited <strong>{fields}</strong> while AI was working, so we kept your version.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onUse}>
          Use the AI version
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
          Keep mine
        </Button>
      </div>
    </div>
  );
}

/** AI can promise benefits the company does not give, so someone has to read them first. */
export function OfferReview({
  offers,
  isConfirmed,
  onConfirm,
}: {
  offers: string[];
  isConfirmed: boolean;
  onConfirm: (isConfirmed: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
      <p className="font-semibold">Check the benefits before publishing</p>
      <p className="mt-0.5">AI may have written these, and candidates will read them as a promise.</p>
      <ul className="mt-2 list-disc space-y-1 pl-4">
        {offers.map((offer, index) => (
          <li key={index}>{offer}</li>
        ))}
      </ul>
      <label htmlFor={id} className="mt-3 flex cursor-pointer items-start gap-2 text-sm font-medium">
        <input
          id={id}
          type="checkbox"
          checked={isConfirmed}
          onChange={(e) => onConfirm(e.target.checked)}
          className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 dark:border-slate-700 accent-emerald-700"
        />
        These benefits are correct and we can offer them.
      </label>
    </div>
  );
}
