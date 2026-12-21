"use client";

import { useState } from "react";
import {
  Building2,
  Check,
  ChevronDown,
  Copy,
  Mail,
  MessageSquare,
  RotateCcw,
  Target,
  UserCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

export function ContactClient() {
  const [draftOpened, setDraftOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reason, setReason] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  function getRecipientEmail(selectedReason: string) {
    if (selectedReason === "recruiter-join") return "recruiters@questedge.com";
    if (selectedReason === "candidate-help") return "candidates@questedge.com";
    return "companies@questedge.com";
  }

  const recipient = getRecipientEmail(reason);

  function buildMailtoUrl() {
    const subject = `[QuestEdge Contact] ${reason || "Inquiry"} - ${firstName} ${lastName}`.trim();
    const body = `Name: ${firstName} ${lastName}\nEmail: ${email}\nTopic: ${reason}\n\n${message}`;
    return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (typeof window !== "undefined") {
      window.location.href = buildMailtoUrl();
    }
    setCopied(false);
    setDraftOpened(true);
  }

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(recipient);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="qe-public min-h-screen bg-[var(--qe-bg-surface)] py-16 sm:py-24">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8 xl:px-0">
        {/* Header */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qe-brand-ink)]">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Contact us
          </span>
          <h1
            className="mt-4 text-3xl font-extrabold tracking-[-0.035em] text-[var(--qe-text-primary)] sm:text-5xl"
            style={{ fontFamily: "var(--font-display)" }}
          >
            We’re here to help
          </h1>
          <p className="mt-4 text-base leading-7 text-[var(--qe-text-secondary)] sm:text-lg">
            Reach the right QuestEdge team — Companies, Talent Scouts, and Candidates.
          </p>
        </div>

        {/* Quick Contact Cards */}
        <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-6 sm:mt-14 sm:grid-cols-3">
          <div className="rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] p-6 text-center shadow-[0_6px_14px_-12px_rgba(14,63,43,0.15)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[10px] bg-[var(--qe-brand-secondary-subtle)]">
              <Building2 className="h-6 w-6 text-[var(--qe-brand-secondary)]" aria-hidden="true" />
            </div>
            <h2
              className="mt-4 text-lg font-bold tracking-[-0.02em] text-[var(--qe-text-primary)]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Companies
            </h2>
            <p className="mt-2 text-sm leading-6 text-[var(--qe-text-secondary)]">
              Need help posting mandates, setting up billing, or managing referrals?
            </p>
            <a
              href="mailto:companies@questedge.com"
              className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--qe-brand-primary)] hover:underline hover:underline-offset-4"
            >
              companies@questedge.com →
            </a>
          </div>

          <div className="rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] p-6 text-center shadow-[0_6px_14px_-12px_rgba(14,63,43,0.15)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[10px] bg-[#ecfdf5]">
              <Target className="h-6 w-6 text-[#0f766e]" aria-hidden="true" />
            </div>
            <h2
              className="mt-4 text-lg font-bold tracking-[-0.02em] text-[var(--qe-text-primary)]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Talent Scouts
            </h2>
            <p className="mt-2 text-sm leading-6 text-[var(--qe-text-secondary)]">
              Questions about KYC verification, payouts, or referral ownership?
            </p>
            <a
              href="mailto:recruiters@questedge.com"
              className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--qe-brand-primary)] hover:underline hover:underline-offset-4"
            >
              recruiters@questedge.com →
            </a>
          </div>

          <div className="rounded-[16px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] p-6 text-center shadow-[0_6px_14px_-12px_rgba(14,63,43,0.15)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[10px] bg-[var(--qe-brand-primary-subtle)]">
              <UserCircle className="h-6 w-6 text-[var(--qe-brand-primary)]" aria-hidden="true" />
            </div>
            <h2
              className="mt-4 text-lg font-bold tracking-[-0.02em] text-[var(--qe-text-primary)]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Candidates
            </h2>
            <p className="mt-2 text-sm leading-6 text-[var(--qe-text-secondary)]">
              Need help with consent requests, profile management, or job tracking?
            </p>
            <a
              href="mailto:candidates@questedge.com"
              className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--qe-brand-primary)] hover:underline hover:underline-offset-4"
            >
              candidates@questedge.com →
            </a>
          </div>
        </div>

        {/* Contact Form */}
        <div className="mx-auto mt-12 max-w-2xl sm:mt-14">
          <div className="rounded-[20px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] p-7 shadow-[0_6px_14px_-12px_rgba(14,63,43,0.15)] sm:p-10">
            {draftOpened ? (
              <div className="flex flex-col items-center py-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--qe-brand-primary-subtle)]">
                  <Mail className="h-7 w-7 text-[var(--qe-brand-primary)]" aria-hidden="true" />
                </div>
                <h2
                  className="mt-5 text-2xl font-extrabold tracking-[-0.02em] text-[var(--qe-text-primary)]"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Email draft opened
                </h2>
                <p className="mt-2 max-w-md text-sm leading-6 text-[var(--qe-text-secondary)]">
                  Your mail app should open with a pre-filled message to{" "}
                  <strong className="font-semibold text-[var(--qe-text-primary)]">
                    {recipient}
                  </strong>
                  . If it didn’t open automatically, copy the address below or
                  email us directly.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <a
                    href={buildMailtoUrl()}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[var(--qe-brand-primary)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--qe-brand-primary-hover)]"
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    Open mail app again
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] border border-[var(--qe-border-strong)] bg-white px-4 text-sm font-semibold text-[var(--qe-text-primary)] transition-colors hover:bg-[var(--qe-bg-surface)]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4 text-[var(--qe-brand-primary)]" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        Copy {recipient}
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setDraftOpened(false)}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--qe-brand-primary)] hover:underline hover:underline-offset-4"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit or write another message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div>
                  <Label htmlFor="contact-reason">What’s this about?</Label>
                  <div className="relative mt-1.5">
                    <select
                      id="contact-reason"
                      name="reason"
                      autoComplete="off"
                      required
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="block w-full appearance-none rounded-[8px] border border-[var(--qe-border-strong)] bg-white py-2.5 pl-3 pr-10 text-sm text-[var(--qe-text-primary)] focus:border-[var(--qe-brand-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--qe-brand-primary)]"
                    >
                      <option value="">Select a reason...</option>
                      <option value="company-setup">I want to post mandates as a company</option>
                      <option value="recruiter-join">I want to join as a talent scout</option>
                      <option value="candidate-help">I need help with my candidate application</option>
                      <option value="billing">I have a billing or payment question</option>
                      <option value="support">Technical support</option>
                      <option value="press">Partnership / press inquiry</option>
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--qe-text-muted)]"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="contact-first">First name</Label>
                    <Input
                      id="contact-first"
                      name="firstName"
                      type="text"
                      autoComplete="given-name"
                      className="mt-1.5"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="contact-last">Last name</Label>
                    <Input
                      id="contact-last"
                      name="lastName"
                      type="text"
                      autoComplete="family-name"
                      className="mt-1.5"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="contact-email">Email address</Label>
                  <Input
                    id="contact-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    className="mt-1.5"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div>
                  <Label htmlFor="contact-message">Message</Label>
                  <Textarea
                    id="contact-message"
                    name="message"
                    autoComplete="off"
                    rows={5}
                    className="mt-1.5"
                    required
                    placeholder="How can we help you?"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </div>

                <Button
                  type="submit"
                  size="lg"
                  className="h-12 w-full rounded-[8px] bg-[var(--qe-brand-primary)] text-base font-semibold text-white hover:bg-[var(--qe-brand-primary-hover)]"
                >
                  Open email draft
                </Button>
                <p className="text-center text-xs text-[var(--qe-text-muted)]">
                  {reason ? (
                    <>
                      Opens your default mail app addressed to{" "}
                      <span className="font-medium text-[var(--qe-text-secondary)]">
                        {recipient}
                      </span>
                      .
                    </>
                  ) : (
                    "Opens your default mail app addressed to the matching QuestEdge team."
                  )}
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
