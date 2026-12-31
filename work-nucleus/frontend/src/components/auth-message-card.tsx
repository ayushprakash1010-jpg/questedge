import type { LucideIcon } from "lucide-react";

interface AuthMessageCardProps {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
}

/** A sign-in message with the ways to go on. Uses plain links, because /auth is not a page. */
export function AuthMessageCard({ icon: Icon, title, children }: AuthMessageCardProps) {
  return (
    <section className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-600">{children}</div>
        <a
          href="/auth/login"
          className="mt-7 inline-flex w-full items-center justify-center rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
        >
          Back to Sign In
        </a>
        <a
          href="/auth/login?prompt=login"
          className="mt-4 inline-block text-sm font-medium text-emerald-800 underline underline-offset-4"
        >
          Use a different account
        </a>
      </div>
    </section>
  );
}
