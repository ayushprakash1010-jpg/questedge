"use client";

import { useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Lock, MapPin, RotateCcw, Search } from "lucide-react";

type ConsentPreviewState = "pending" | "approved" | "declined";

const BENEFITS = [
  "Check your role match and skill gaps before you apply",
  "Approve every referral before your CV is shared",
  "Track referrals, interviews, offers, and joining in one place",
];

const POPULAR_CHIPS = [
  { label: "Remote engineering", href: "/jobs?q=Engineering&workModel=Remote" },
  { label: "Product design", href: "/jobs?department=Design" },
  { label: "All open roles", href: "/jobs" },
];

const SHARE_ITEMS = ["CV", "Work history", "Contact details"];

export function CandidateHero() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const [consentState, setConsentState] = useState<ConsentPreviewState>("pending");

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (location.trim()) params.set("location", location.trim());
    const qs = params.toString();
    router.push(qs ? `/jobs?${qs}` : "/jobs");
  }

  return (
    <section
      aria-labelledby="candidate-hero-heading"
      className="bg-[var(--qe-bg-surface)] pb-16 pt-12 sm:pb-24 sm:pt-20 lg:pb-[112px] lg:pt-[96px]"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-10 px-5 sm:gap-12 sm:px-8 lg:flex-row lg:items-center lg:gap-16 xl:px-0">
        {/* Left Column */}
        <div className="flex w-full flex-col items-start lg:max-w-[640px]">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3 py-1.5">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--qe-brand-accent)]" />
            <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-brand-ink)]">
              Consent-first career marketplace
            </span>
          </div>

          <div className="flex w-full flex-col gap-6 pb-7 pt-6 sm:gap-7 sm:pb-9 sm:pt-7">
            <h1
              id="candidate-hero-heading"
              className="max-w-[640px] text-balance text-[34px] font-extrabold leading-[40px] tracking-[-0.035em] text-[var(--qe-text-primary)] sm:text-[48px] sm:leading-[54px] lg:text-[54px] lg:leading-[60px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              <span className="block">Get referred to great roles.</span>
              <span className="block text-[var(--qe-brand-primary)]">
                Skip the resume pile.
              </span>
            </h1>

            <ul className="flex flex-col gap-3 sm:gap-3.5">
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

          {/* Role & Location Search Bar */}
          <form
            onSubmit={handleSearch}
            className="flex w-full max-w-[640px] flex-col gap-2 rounded-[12px] border border-[var(--qe-border-strong)] bg-[var(--qe-bg-canvas)] p-2 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.18)] sm:h-16 sm:flex-row sm:items-center sm:gap-0 sm:py-2 sm:pl-5 sm:pr-2"
          >
            <label className="flex flex-1 items-center gap-2.5 px-2.5 py-2 sm:px-0 sm:py-0">
              <Search className="h-[18px] w-[18px] shrink-0 text-[var(--qe-text-muted)]" aria-hidden="true" />
              <input
                id="hero-role-query"
                name="q"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Role, skill, or department"
                aria-label="Role, skill, or department"
                className="w-full bg-transparent text-[15px] leading-6 text-[var(--qe-text-primary)] placeholder:text-[var(--qe-text-muted)] focus:outline-none sm:text-[16px]"
              />
            </label>

            <div className="hidden h-7 w-px shrink-0 bg-[var(--qe-border-subtle)] sm:block" />
            <div className="h-px w-full bg-[var(--qe-border-subtle)] sm:hidden" />

            <label className="flex items-center gap-2.5 px-2.5 py-2 sm:w-[180px] sm:shrink-0 sm:py-0 sm:pl-[18px] sm:pr-2">
              <MapPin className="h-[18px] w-[18px] shrink-0 text-[var(--qe-text-muted)]" aria-hidden="true" />
              <input
                id="hero-location-query"
                name="location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location"
                aria-label="Preferred location"
                className="w-full bg-transparent text-[15px] leading-6 text-[var(--qe-text-primary)] placeholder:text-[var(--qe-text-muted)] focus:outline-none sm:text-[16px]"
              />
            </label>

            <button
              type="submit"
              className="inline-flex h-12 shrink-0 items-center justify-center rounded-[8px] bg-[var(--qe-brand-primary)] px-6 text-[16px] font-semibold leading-5 text-[var(--qe-text-inverse)] transition-colors hover:bg-[var(--qe-brand-primary-hover)]"
            >
              Search jobs
            </button>
          </form>

          <div className="flex w-full items-center gap-1.5 overflow-x-auto pt-3 [scrollbar-width:none] sm:flex-wrap sm:gap-2 sm:overflow-visible sm:pt-4">
            <span className="hidden pr-1 text-[14px] leading-5 text-[var(--qe-text-muted)] sm:inline">
              Popular:
            </span>
            {POPULAR_CHIPS.map((chip) => (
              <Link
                key={chip.label}
                href={chip.href}
                className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--qe-text-secondary)] transition-colors hover:border-[var(--qe-brand-primary)] hover:text-[var(--qe-brand-primary)] sm:px-3 sm:py-[5px] sm:text-[13px] sm:leading-[18px]"
              >
                {chip.label}
              </Link>
            ))}
          </div>
        </div>

        {/* Right Column: Interactive Consent Preview Card */}
        <div className="w-full overflow-hidden rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] shadow-[0_32px_64px_-24px_rgba(15,23,42,0.18),0_2px_6px_rgba(15,23,42,0.04)] lg:w-[472px] lg:shrink-0">
          {/* Card Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--qe-border-subtle)] px-6 py-[18px] sm:px-7">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 shrink-0 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
              <span className="text-[14px] font-semibold leading-5 text-[var(--qe-brand-secondary)]">
                Private referral request
              </span>
            </div>

            {consentState === "pending" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--qe-signal-bg)] px-2.5 py-1 text-[12px] font-semibold leading-4 text-[var(--qe-signal-text)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--qe-accent-signal)]" />
                Awaiting you
              </span>
            )}
            {consentState === "approved" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--qe-brand-primary-subtle)] px-2.5 py-1 text-[12px] font-semibold leading-4 text-[var(--qe-brand-ink)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--qe-brand-primary)]" />
                Consent approved
              </span>
            )}
            {consentState === "declined" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-semibold leading-4 text-slate-700">
                Declined
              </span>
            )}
          </div>

          {/* Role Details */}
          <div className="flex flex-col gap-3 px-6 pb-6 pt-7 sm:px-7">
            <h2
              className="text-[22px] font-extrabold leading-[30px] tracking-[-0.02em] text-[var(--qe-text-primary)] sm:text-[24px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Staff Backend Engineer
            </h2>

            <div className="flex items-center gap-2 text-[15px] leading-[22px] text-[var(--qe-text-secondary)]">
              <MapPin className="h-4 w-4 shrink-0 text-[var(--qe-text-muted)]" aria-hidden="true" />
              <span>Bengaluru · Hybrid</span>
            </div>

            <div
              className="pt-1 text-[20px] font-bold leading-7 tracking-[-0.01em] text-[var(--qe-text-primary)]"
              style={{
                fontFamily: "var(--font-display)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              ₹42L–₹56L
            </div>
          </div>

          {/* Share Scope */}
          <div className="flex flex-col gap-2.5 px-6 pb-6 sm:px-7">
            <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]">
              Shared only if you approve
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {SHARE_ITEMS.map((item) => (
                <span
                  key={item}
                  className="rounded-[6px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-3 py-1.5 text-[14px] font-medium leading-5 text-[var(--qe-text-primary)]"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>

          {/* Interactive Preview Actions */}
          <div className="flex flex-col gap-3.5 border-t border-[var(--qe-border-subtle)] px-6 pb-6 pt-5 sm:px-7">
            {consentState === "pending" ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setConsentState("approved")}
                  className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-[8px] bg-[var(--qe-brand-primary)] px-4 text-[15px] font-semibold leading-5 text-[var(--qe-text-inverse)] transition-colors hover:bg-[var(--qe-brand-primary-hover)]"
                >
                  <Check className="h-4 w-4 stroke-[2.2]" aria-hidden="true" />
                  <span>Approve &amp; share</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConsentState("declined")}
                  className="inline-flex h-12 w-[112px] shrink-0 items-center justify-center rounded-[8px] border border-[var(--qe-border-strong)] bg-[var(--qe-bg-canvas)] text-[15px] font-semibold leading-5 text-[var(--qe-text-primary)] transition-colors hover:bg-[var(--qe-bg-surface)] sm:w-[120px]"
                >
                  Decline
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-4 py-3">
                <span className="text-[14px] font-medium text-[var(--qe-text-primary)]">
                  {consentState === "approved"
                    ? "Referral unlocked for this role only."
                    : "Profile kept private. No data shared."}
                </span>
                <button
                  type="button"
                  onClick={() => setConsentState("pending")}
                  className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-[var(--qe-brand-primary)] hover:underline"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset
                </button>
              </div>
            )}

            <p className="text-[13px] leading-[18px] text-[var(--qe-text-muted)]">
              Nothing is shared until you approve · Expires in 7 days
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
