"use client";

import { useState } from "react";
import { ArrowRight, Calculator, Check, Lock } from "lucide-react";

const BENEFITS = [
  "See who fits — and why — with AI skill scores and gap clarity",
  "Run interviews, OTP-consented BGV, and e-signed offers in one place",
  "No upfront retainers, no duplicate fees — pay only once a hire stays",
];

const MIN_CTC = 1000000;
const MAX_CTC = 10000000;

function formatInr(amount: number) {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function CompanyHero() {
  const [ctc, setCtc] = useState(3000000);

  const agencyFee = Math.round(ctc * 0.2);
  const questedgeBounty = Math.round(ctc / 12); // 8.33% of CTC · 1 month
  const estimatedSavings = agencyFee - questedgeBounty;
  const sliderPct = ((ctc - MIN_CTC) / (MAX_CTC - MIN_CTC)) * 100;

  return (
    <section
      aria-labelledby="company-hero-heading"
      className="bg-[var(--qe-bg-surface)] pb-16 pt-12 sm:pb-24 sm:pt-20 lg:pb-[112px] lg:pt-[96px]"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-12 px-5 sm:px-8 lg:flex-row lg:items-center lg:gap-16 xl:px-0">
        {/* Left Column */}
        <div className="flex w-full flex-col items-start lg:max-w-[640px]">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3 py-1.5">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--qe-brand-accent)]" />
            <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-brand-ink)]">
              Zero-retainer referral hiring
            </span>
          </div>

          <div className="flex w-full flex-col gap-7 pb-9 pt-7">
            <h1
              id="company-hero-heading"
              className="max-w-[640px] text-balance text-[34px] font-extrabold leading-[40px] tracking-[-0.035em] text-[var(--qe-text-primary)] sm:text-[48px] sm:leading-[54px] lg:text-[54px] lg:leading-[60px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              <span className="block">Ditch noisy job boards.</span>
              <span className="block text-[var(--qe-brand-primary)]">
                Interview candidates who actually fit.
              </span>
            </h1>

            <ul className="flex flex-col gap-3.5">
              {BENEFITS.map((item) => (
                <li key={item} className="flex items-center gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--qe-brand-primary-subtle)] text-[var(--qe-brand-primary)]">
                    <Check className="h-3 w-3 stroke-[2.4]" aria-hidden="true" />
                  </span>
                  <span className="text-[16px] leading-6 text-[var(--qe-text-secondary)] sm:text-[17px] sm:leading-[26px]">
                    {item}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
            <a
              href="/auth/login?returnTo=/dashboard"
              className="inline-flex h-[52px] items-center justify-center gap-2 rounded-[8px] bg-[var(--qe-brand-primary)] px-6 text-[16px] font-semibold leading-5 text-[var(--qe-text-inverse)] transition-colors hover:bg-[var(--qe-brand-primary-hover)]"
            >
              <span>Post a role</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
            <a
              href="#cost-estimator"
              className="inline-flex h-[52px] items-center justify-center rounded-[8px] border border-[var(--qe-border-strong)] bg-[var(--qe-bg-canvas)] px-6 text-[16px] font-semibold leading-5 text-[var(--qe-text-primary)] transition-colors hover:bg-[var(--qe-bg-surface)]"
            >
              Estimate hiring savings
            </a>
          </div>
        </div>

        {/* Right Column: Interactive Hiring Cost Estimator */}
        <div
          id="cost-estimator"
          className="scroll-mt-24 w-full overflow-hidden rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] shadow-[0_32px_64px_-24px_rgba(15,23,42,0.18),0_2px_6px_rgba(15,23,42,0.04)] lg:w-[472px] lg:shrink-0"
        >
          {/* Card Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--qe-border-subtle)] px-6 py-[18px] sm:px-7">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 shrink-0 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
              <span className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
                Illustrative hiring cost estimator
              </span>
            </div>
            <span className="rounded-full border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-2.5 py-1 text-[12px] font-semibold leading-4 text-[var(--qe-text-muted)]">
              Example
            </span>
          </div>

          {/* Slider Section */}
          <div className="flex flex-col gap-3.5 px-6 pb-5 pt-6 sm:px-7">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="company-ctc-slider"
                className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]"
              >
                Role CTC (Annual)
              </label>
              <span
                className="text-[20px] font-bold leading-7 text-[var(--qe-text-primary)]"
                style={{
                  fontFamily: "var(--font-display)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatInr(ctc)}
              </span>
            </div>

            <div className="relative flex h-5 items-center">
              <div className="h-1 w-full rounded-full bg-[var(--qe-border-subtle)]" />
              <div
                className="pointer-events-none absolute left-0 h-1 rounded-full bg-[var(--qe-brand-primary)]"
                style={{ width: `${sliderPct}%` }}
              />
              <input
                id="company-ctc-slider"
                type="range"
                min={MIN_CTC}
                max={MAX_CTC}
                step={100000}
                value={ctc}
                onChange={(e) => setCtc(Number(e.target.value))}
                className="absolute inset-0 h-5 w-full cursor-pointer opacity-0"
                aria-label="Annual role CTC in INR"
              />
              <div
                className="pointer-events-none absolute h-4 w-4 rounded-full border-[3px] border-[var(--qe-brand-primary)] bg-[var(--qe-bg-canvas)] shadow-[0_1px_3px_rgba(15,23,42,0.2)]"
                style={{ left: `calc(${sliderPct}% - 8px)` }}
              />
            </div>
          </div>

          {/* Fee Comparison Rows */}
          <div className="flex flex-col gap-3 px-6 pb-6 pt-1 sm:px-7">
            <div className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-4 py-3.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-medium leading-[22px] text-[var(--qe-text-secondary)]">
                  Traditional agency
                </span>
                <span className="text-[12px] leading-4 text-[var(--qe-text-muted)]">
                  20% of CTC
                </span>
              </div>
              <span
                className="text-[17px] font-semibold leading-6 text-[var(--qe-text-muted)] line-through"
                style={{
                  fontFamily: "var(--font-display)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatInr(agencyFee)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-[8px] border-[1.5px] border-[var(--qe-brand-accent)] bg-[var(--qe-bg-canvas)] px-4 py-3.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold leading-[22px] text-[var(--qe-text-primary)]">
                  Company referral bounty
                </span>
                <span className="text-[12px] font-medium leading-4 text-[var(--qe-brand-ink)]">
                  8.33% of CTC benchmark
                </span>
              </div>
              <span
                className="text-[17px] font-bold leading-6 text-[var(--qe-text-primary)]"
                style={{
                  fontFamily: "var(--font-display)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatInr(questedgeBounty)}
              </span>
            </div>
          </div>

          {/* Savings Row */}
          <div className="flex items-end justify-between gap-3 border-t border-[var(--qe-border-subtle)] px-6 py-5 sm:px-7">
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]">
                Estimated savings
              </span>
              <span className="text-[14px] leading-5 text-[var(--qe-text-secondary)]">
                per hire, vs agency fee
              </span>
            </div>
            <span
              className="text-[28px] font-bold leading-9 tracking-[-0.02em] text-[var(--qe-brand-primary)] sm:text-[34px] sm:leading-10"
              style={{
                fontFamily: "var(--font-display)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatInr(estimatedSavings)}
            </span>
          </div>

          {/* Tenure Strip */}
          <div className="flex items-center gap-2.5 bg-[var(--qe-brand-secondary-subtle)] px-6 py-3.5 sm:px-7">
            <Lock className="h-4 w-4 shrink-0 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
            <span className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
              Payable only after company-confirmed tenure
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
