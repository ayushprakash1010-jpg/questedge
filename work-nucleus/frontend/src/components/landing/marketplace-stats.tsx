import { ShieldCheck, Clock, CheckCircle2, Award } from "lucide-react";

const valuePillars = [
  {
    icon: Award,
    title: "Pay Only on Hire",
    sub: "No upfront retainers; release bounties only after verified tenure.",
    accent: "text-indigo-600 bg-indigo-50",
  },
  {
    icon: Clock,
    title: "Protected Claim Locks",
    sub: "Exclusive referral ownership secured with duplicate hash guards.",
    accent: "text-violet-600 bg-violet-50",
  },
  {
    icon: ShieldCheck,
    title: "Consent-First Privacy",
    sub: "Candidates inspect role details cleanly before sharing profiles.",
    accent: "text-emerald-600 bg-emerald-50",
  },
  {
    icon: CheckCircle2,
    title: "Milestone Tracking",
    sub: "Transparent status visibility from referral through bounty payout.",
    accent: "text-cyan-600 bg-cyan-50",
  },
];

export function MarketplaceStats() {
  return (
    <section aria-labelledby="stats-heading" className="border-y border-slate-200/80 bg-white py-9">
      <h2 id="stats-heading" className="sr-only">Key Marketplace Guarantees</h2>
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-slate-200/80">
          {valuePillars.map((pillar) => (
            <div
              key={pillar.title}
              className="flex flex-col items-center text-center lg:px-6"
            >
              <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${pillar.accent}`}>
                <pillar.icon className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="mt-2.5 text-sm font-bold text-slate-900">{pillar.title}</div>
              <div className="mt-1 max-w-[240px] text-xs text-slate-500 leading-relaxed">{pillar.sub}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
