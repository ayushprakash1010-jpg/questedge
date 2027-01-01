"use client";

import { useState } from "react";
import { Calculator, Check, Lock } from "lucide-react";

const MIN_HIRES = 1;
const MAX_HIRES = 20;
const AVG_ROLE_CTC = 2400000;
const AVG_BOUNTY = 200000;

function formatInr(amount: number) {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function ScoutEarningsSection() {
  const [hiresPerYear, setHiresPerYear] = useState(4);
  const annualEarnings = hiresPerYear * AVG_BOUNTY;
  const sliderPct = ((hiresPerYear - MIN_HIRES) / (MAX_HIRES - MIN_HIRES)) * 100;

  return (
    <section
      id="earnings-estimator"
      aria-labelledby="earnings-estimator-heading"
      className="scroll-mt-24 border-t border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] py-16 lg:py-[88px]"
    >
      <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 xl:px-0">
        <div className="flex flex-col items-start gap-5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-primary)]">
            Transparent rewards
          </span>
          <h2
            id="earnings-estimator-heading"
            className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-[40px] sm:leading-[48px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Estimate what your network can earn.
          </h2>
          <p className="max-w-[46ch] text-pretty text-[17px] leading-[27px] text-[var(--qe-text-secondary)]">
            See reward structures upfront before sending a private consent link. Ownership is locked via SHA-256 email hashing.
          </p>
          <ul className="flex flex-col gap-3 pt-1">
            {[
              "Browse open mandates with transparent reward terms",
              "Get candidate consent with a private invite link",
              "Protect ownership and track payouts in one dashboard",
            ].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--qe-brand-primary-subtle)] text-[var(--qe-brand-primary)]">
                  <Check className="h-3 w-3 stroke-[2.4]" aria-hidden="true" />
                </span>
                <span className="text-[15px] leading-6 text-[var(--qe-text-secondary)]">
                  {item}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mx-auto w-full max-w-[490px] overflow-hidden rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] shadow-[0_32px_64px_-24px_rgba(15,23,42,0.16),0_2px_6px_rgba(15,23,42,0.04)] lg:ml-auto lg:mr-0">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--qe-border-subtle)] px-6 py-[18px] sm:px-7">
            <div className="flex min-w-0 items-center gap-2">
              <Calculator className="h-4 w-4 shrink-0 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
              <span className="whitespace-nowrap text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
                Scout earnings estimator
              </span>
            </div>
            <span className="shrink-0 whitespace-nowrap rounded-full border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-2.5 py-1 text-[12px] font-semibold leading-4 text-[var(--qe-text-muted)]">
              Example
            </span>
          </div>

          <div className="flex flex-col gap-3.5 px-6 pb-5 pt-6 sm:px-7">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="scout-hires-slider"
                className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]"
              >
                Referrals Hired / Year
              </label>
              <span
                className="text-[20px] font-bold leading-7 text-[var(--qe-text-primary)]"
                style={{
                  fontFamily: "var(--font-display)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {hiresPerYear}
              </span>
            </div>

            <div className="relative flex h-5 items-center">
              <div className="h-1 w-full rounded-full bg-[var(--qe-border-subtle)]" />
              <div
                className="pointer-events-none absolute left-0 h-1 rounded-full bg-[var(--qe-brand-primary)]"
                style={{ width: `${sliderPct}%` }}
              />
              <input
                id="scout-hires-slider"
                name="hiresPerYear"
                type="range"
                min={MIN_HIRES}
                max={MAX_HIRES}
                step={1}
                value={hiresPerYear}
                onChange={(e) => setHiresPerYear(Number(e.target.value))}
                className="absolute inset-0 h-5 w-full cursor-pointer opacity-0"
                aria-label="Successful referrals hired per year"
              />
              <div
                className="pointer-events-none absolute h-4 w-4 rounded-full border-[3px] border-[var(--qe-brand-primary)] bg-[var(--qe-bg-canvas)] shadow-[0_1px_3px_rgba(15,23,42,0.2)]"
                style={{ left: `calc(${sliderPct}% - 8px)` }}
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 px-6 pb-6 pt-1 sm:px-7">
            <div className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-4 py-3.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-medium leading-[22px] text-[var(--qe-text-primary)]">
                  Average role CTC
                </span>
                <span className="text-[12px] leading-4 text-[var(--qe-text-muted)]">
                  Example assumption
                </span>
              </div>
              <span
                className="shrink-0 whitespace-nowrap text-[17px] font-semibold leading-6 text-[var(--qe-text-primary)]"
                style={{
                  fontFamily: "var(--font-display)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatInr(AVG_ROLE_CTC)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-[8px] border-[1.5px] border-[var(--qe-brand-accent)] bg-[var(--qe-bg-canvas)] px-4 py-3.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold leading-[22px] text-[var(--qe-text-primary)]">
                  Illustrative referral reward per hire
                </span>
                <span className="text-[12px] font-medium leading-4 text-[var(--qe-brand-ink)]">
                  8.33% of CTC · 1 month
                </span>
              </div>
              <span
                className="shrink-0 whitespace-nowrap text-[17px] font-bold leading-6 text-[var(--qe-text-primary)]"
                style={{
                  fontFamily: "var(--font-display)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatInr(AVG_BOUNTY)}
              </span>
            </div>
          </div>

          <div className="flex items-end justify-between gap-3 border-t border-[var(--qe-border-subtle)] px-6 py-5 sm:px-7">
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]">
                Estimated annual earnings
              </span>
              <span className="text-[14px] leading-5 text-[var(--qe-text-secondary)]">
                {hiresPerYear} {hiresPerYear === 1 ? "hire" : "hires"} &times; {formatInr(AVG_BOUNTY)}
              </span>
            </div>
            <span
              className="shrink-0 whitespace-nowrap text-[28px] font-bold leading-9 tracking-[-0.02em] text-[var(--qe-brand-primary)] sm:text-[34px] sm:leading-10"
              style={{
                fontFamily: "var(--font-display)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatInr(annualEarnings)}
            </span>
          </div>

          <div className="flex items-center gap-2.5 bg-[var(--qe-brand-secondary-subtle)] px-6 py-3.5 sm:px-7">
            <Lock className="h-4 w-4 shrink-0 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
            <span className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
              Settled after hire and company tenure approval
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
