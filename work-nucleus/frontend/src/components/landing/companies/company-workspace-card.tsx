import { Lock } from "lucide-react";

const SHORTLISTED = [
  {
    initials: "AS",
    name: "A. Sharma",
    meta: "Consent verified · Panel round",
    fit: "Fit 86",
  },
  {
    initials: "RI",
    name: "R. Iyer",
    meta: "Consent verified · BGV in progress",
    fit: "Fit 81",
  },
];

export function CompanyWorkspaceCard() {
  return (
    <div className="overflow-hidden rounded-[16px] bg-[var(--qe-bg-canvas)] shadow-[0_32px_64px_-24px_rgba(0,0,0,0.5)]">
      {/* Workspace Header */}
      <div className="flex items-center justify-between gap-4 border-b border-[var(--qe-border-subtle)] px-6 py-5 sm:px-7">
        <div className="flex flex-col gap-1">
          <h3
            className="text-[18px] font-extrabold leading-6 tracking-[-0.015em] text-[var(--qe-text-primary)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Lead ML Engineer
          </h3>
          <p className="text-[14px] leading-5 text-[var(--qe-text-muted)]">
            Bengaluru · Hybrid · 2 openings
          </p>
        </div>
        <span className="shrink-0 rounded-[6px] border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-2 py-1 text-[12px] font-semibold leading-4 tracking-[0.06em] text-[var(--qe-brand-ink)]">
          LIVE
        </span>
      </div>

      {/* Workspace Metrics */}
      <div className="flex border-b border-[var(--qe-border-subtle)]">
        <div className="flex flex-1 flex-col gap-1.5 px-6 py-5 sm:px-7 sm:py-6">
          <span
            className="text-[28px] font-bold leading-9 tracking-[-0.02em] text-[var(--qe-text-primary)] sm:text-[30px]"
            style={{
              fontFamily: "var(--font-display)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            4
          </span>
          <span className="text-[14px] font-medium leading-5 text-[var(--qe-text-secondary)]">
            Verified referrals
          </span>
        </div>
        <div className="w-px shrink-0 bg-[var(--qe-border-subtle)]" />
        <div className="flex flex-1 flex-col gap-1.5 px-6 py-5 sm:px-7 sm:py-6">
          <span
            className="text-[28px] font-bold leading-9 tracking-[-0.02em] text-[var(--qe-brand-primary)] sm:text-[30px]"
            style={{
              fontFamily: "var(--font-display)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            2
          </span>
          <span className="text-[14px] font-medium leading-5 text-[var(--qe-text-secondary)]">
            Shortlisted
          </span>
        </div>
      </div>

      {/* Shortlist */}
      <div className="flex flex-col gap-1 px-6 pb-5 pt-4 sm:px-7">
        <span className="pb-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]">
          Shortlisted
        </span>

        {SHORTLISTED.map((candidate, idx) => (
          <div
            key={candidate.initials}
            className={`flex items-center gap-3 py-2.5 ${
              idx < SHORTLISTED.length - 1
                ? "border-b border-[var(--qe-border-subtle)]"
                : ""
            }`}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--qe-brand-secondary-subtle)] text-[12px] font-semibold leading-4 text-[var(--qe-brand-secondary)]">
              {candidate.initials}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px] font-semibold leading-[22px] text-[var(--qe-text-primary)]">
                {candidate.name}
              </span>
              <span className="text-[13px] leading-[18px] text-[var(--qe-text-muted)]">
                {candidate.meta}
              </span>
            </div>
            <span
              className="shrink-0 text-right text-[13px] font-semibold leading-5 text-[var(--qe-brand-ink)]"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {candidate.fit}
            </span>
          </div>
        ))}
      </div>

      {/* Referral reward note */}
      <div className="flex items-center justify-between gap-3 bg-[var(--qe-brand-secondary-subtle)] px-6 py-3.5 sm:px-7">
        <div className="flex items-center gap-2.5">
          <Lock className="h-4 w-4 shrink-0 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
          <span className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
            Referral reward released after tenure
          </span>
        </div>
        <span
          className="shrink-0 text-[13px] font-semibold leading-5 text-[var(--qe-brand-secondary)]"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          8.33% of CTC
        </span>
      </div>
    </div>
  );
}
