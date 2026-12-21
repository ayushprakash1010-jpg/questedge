"use client";

import { useState } from "react";
import { Check, Lock, MapPin, RotateCcw } from "lucide-react";

type ConsentPreviewState = "pending" | "approved" | "declined";

const SHARE_ITEMS = ["CV", "Work history", "Contact details"];

export function CandidateConsentSection() {
  const [consentState, setConsentState] = useState<ConsentPreviewState>("pending");

  return (
    <section
      aria-labelledby="consent-preview-heading"
      className="border-b border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] py-16 lg:py-[88px]"
    >
      <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 xl:px-0">
        <div className="flex flex-col items-start gap-5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--qe-brand-primary)]">
            Consent-first control
          </span>
          <h2
            id="consent-preview-heading"
            className="text-[32px] font-extrabold leading-[40px] tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-[40px] sm:leading-[48px]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Nothing is shared until you say yes.
          </h2>
          <p className="max-w-[46ch] text-[17px] leading-[27px] text-[var(--qe-text-secondary)]">
            When a Talent Scout wants to refer you, you receive a private request first. Try approving or declining this sample request.
          </p>
          <ul className="flex flex-col gap-3 pt-1">
            {[
              "Check your role match and skill gaps before you apply",
              "Approve every referral before your CV is shared",
              "Track referrals, interviews, offers, and joining in one place",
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
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--qe-brand-accent)]" />
                Consent approved
              </span>
            )}
            {consentState === "declined" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-semibold leading-4 text-slate-700">
                Declined
              </span>
            )}
          </div>

          <div className="flex flex-col gap-3 px-6 pb-6 pt-7 sm:px-7">
            <h3
              className="text-[22px] font-extrabold leading-[30px] tracking-[-0.02em] text-[var(--qe-text-primary)] sm:text-[24px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Staff Backend Engineer
            </h3>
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

          <div className="flex flex-col gap-2.5 px-6 pb-6 sm:px-7">
            <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--qe-text-muted)]">
              {consentState === "pending"
                ? "Shared only if you approve"
                : consentState === "approved"
                  ? "Shared for this role"
                  : "Kept private"}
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
              {consentState === "pending"
                ? "Nothing is shared until you approve · Expires in 7 days"
                : consentState === "approved"
                  ? "Shared for this role only · Recorded in your consent log"
                  : "No details were shared · Invitation closed"}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
