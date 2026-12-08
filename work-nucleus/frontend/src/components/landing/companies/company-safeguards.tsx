import { BarChart3, FileCheck2, Shield } from "lucide-react";

const SAFEGUARDS = [
  {
    icon: BarChart3,
    title: "AI fit and rubric scoring",
    description:
      "Each referral is scored against the role's mandatory skills, with strengths and capability gaps listed so reviewers can see why.",
    tag: "Skill alignment · Gap analysis",
  },
  {
    icon: Shield,
    title: "SHA-256 duplicate shield",
    description:
      "Candidate emails are hashed with SHA-256 to block duplicate referrals without exposing contact details. The first valid referral holds an ownership lock on the role.",
    tag: "Email hashing · 180-day default lock",
  },
  {
    icon: FileCheck2,
    title: "DPDP-aligned BGV and offers",
    description:
      "Background checks start only after the candidate's OTP consent. Offers go out for e-signature, and candidates can export or erase their data.",
    tag: "OTP consent · E-sign offers",
  },
];

export function CompanySafeguards() {
  return (
    <section
      aria-labelledby="company-safeguards-heading"
      className="bg-[var(--qe-bg-surface)] py-16 lg:py-[96px]"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col gap-10 px-5 sm:px-8 xl:px-0">
        {/* Header */}
        <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-end">
          <div className="flex flex-col gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-primary)]">
              Enterprise safeguards &amp; AI tools
            </span>
            <h2
              id="company-safeguards-heading"
              className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-[40px] sm:leading-[48px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Built-in checks at every handoff
            </h2>
          </div>

          <p className="max-w-[380px] pb-1 text-[16px] leading-6 text-[var(--qe-text-secondary)]">
            AI scores are advisory. Your hiring team makes every final call.
          </p>
        </div>

        {/* 3 Safeguard Cards */}
        <div className="grid gap-6 lg:grid-cols-3">
          {SAFEGUARDS.map((item) => (
            <div
              key={item.title}
              className="flex flex-col gap-4 rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] p-7"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] bg-[var(--qe-brand-primary-subtle)] text-[var(--qe-brand-primary)]">
                <item.icon className="h-[22px] w-[22px]" aria-hidden="true" />
              </div>

              <h3
                className="pt-1 text-[20px] font-extrabold leading-[26px] tracking-[-0.02em] text-[var(--qe-text-primary)]"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {item.title}
              </h3>

              <p className="flex-1 text-[15px] leading-6 text-[var(--qe-text-secondary)]">
                {item.description}
              </p>

              <div className="border-t border-[var(--qe-border-subtle)] pt-3">
                <span
                  className="text-[12px] font-medium leading-4 text-[var(--qe-brand-ink)]"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  {item.tag}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
