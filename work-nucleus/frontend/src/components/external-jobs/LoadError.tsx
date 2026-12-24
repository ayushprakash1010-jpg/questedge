import { AlertTriangle, RefreshCw } from "lucide-react";

/** Shown when a list could not be loaded, so that a failed request does not look like an empty list. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/40">
        <AlertTriangle className="h-8 w-8 text-amber-600 dark:text-amber-400" />
      </div>
      <h3 className="mb-1 text-xl font-bold text-slate-800 dark:text-slate-200">
        We couldn&apos;t load {what}
      </h3>
      <p className="mb-6 max-w-sm text-sm text-slate-500 dark:text-slate-400">
        This is a problem on our side or with your connection. Please try again in a moment.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-600"
      >
        <RefreshCw className="h-4 w-4" /> Try Again
      </button>
    </div>
  );
}
