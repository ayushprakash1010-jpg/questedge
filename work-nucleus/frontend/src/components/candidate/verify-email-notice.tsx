import { MailWarning } from "lucide-react";

/** Tells a candidate why their private requests are missing: their email is not confirmed yet. */
export function VerifyEmailNotice() {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/20"
    >
      <MailWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
      <div className="space-y-0.5">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Verify your email to see referral requests, offers and background checks
        </p>
        <p className="text-[13px] leading-relaxed text-amber-900 dark:text-amber-200/90">
          Open the verification email you got when you signed up, then refresh this page after a
          minute or two. Links we emailed you still work in the meantime.
        </p>
      </div>
    </div>
  );
}
