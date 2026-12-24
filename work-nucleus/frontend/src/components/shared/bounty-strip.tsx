import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";
import { formatInr, type Amount } from "@/lib/currency";
import { cn } from "@/lib/utils";

// Where referral bounty money stands, on the Company and Talent Scouts dashboards.
// Never use it on candidate pages: candidates must not see bounty amounts.

export interface BountyStripProps {
  title: string;
  /** When bounties are released, shown next to a lock. */
  note: string;
  /** Leave out when the viewer isn't allowed to open the page. */
  link?: { label: string; href: string };
  potential: Amount;
  pendingApproval: Amount;
  approved: Amount;
  paid: Amount;
  average: { label: string; amount: Amount };
}

export function BountyStrip({
  title,
  note,
  link,
  potential,
  pendingApproval,
  approved,
  paid,
  average,
}: BountyStripProps) {
  const columns = [
    { label: "Potential pool", amount: potential, color: "text-slate-900 dark:text-slate-100" },
    { label: "Pending approval", amount: pendingApproval, color: "text-amber-700 dark:text-amber-400" },
    { label: "Approved rewards", amount: approved, color: "text-forest-900 dark:text-emerald-300" },
    { label: "Paid", amount: paid, color: "text-forest-900 dark:text-emerald-300" },
    { ...average, color: "text-emerald-700 dark:text-emerald-400" },
  ];

  return (
    <div className="space-y-3.5 rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-[15px] font-bold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-forest-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-forest-900 dark:bg-emerald-950/60 dark:text-emerald-300">
            <Lock className="h-3 w-3" />
            {note}
          </span>
        </div>
        {link && (
          <Link
            href={link.href}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            {link.label}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 lg:gap-0 lg:divide-x lg:divide-slate-100 dark:lg:divide-slate-800">
        {columns.map((column) => (
          <div key={column.label} className="lg:px-5 lg:first:pl-0 lg:last:pr-0">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{column.label}</dt>
            <dd className={cn("mt-1 font-mono text-base font-semibold tabular-nums", column.color)}>
              {formatInr(column.amount)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
