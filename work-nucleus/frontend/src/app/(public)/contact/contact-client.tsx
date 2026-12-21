"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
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

const SUPPORT_EMAIL = "admin@questedge.in";

export function ContactClient() {
  const [submitted, setSubmitted] = useState(false);
  const [referenceId, setReferenceId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [reason, setReason] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");

  const formCardRef = useRef<HTMLDivElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);

  function selectTopicAndScroll(selectedReason: string) {
    setSubmitted(false);
    setReferenceId(null);
    setErrorMessage("");
    setReason(selectedReason);
    requestAnimationFrame(() => {
      formCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => {
        firstNameRef.current?.focus({ preventScroll: true });
      }, 250);
    });
  }

  function buildMailtoUrl() {
    const subject = `[QuestEdge Contact] ${reason || "Inquiry"} - ${firstName} ${lastName}`.trim();
    const body = `Name: ${firstName} ${lastName}\nEmail: ${email}\nTopic: ${reason}\n\n${message}`;
    return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage("");
    setCopied(false);

    try {
      const res = await fetch("/api/public/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason,
          firstName,
          lastName,
          email,
          message,
          website,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = Array.isArray(data?.message)
          ? data.message[0]
          : data?.message || data?.error;
        setErrorMessage(
          msg || "Unable to send your message right now. Please try again or email us directly.",
        );
        return;
      }

      setReferenceId(
        typeof data?.referenceId === "string" ? data.referenceId : null,
      );
      setSubmitted(true);
    } catch {
      setErrorMessage(
        "Unable to send your message right now. Please check your connection or email us directly.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset() {
    setSubmitted(false);
    setReferenceId(null);
    setErrorMessage("");
    setCopied(false);
    setReason("");
    setFirstName("");
    setLastName("");
    setEmail("");
    setMessage("");
    setWebsite("");
  }

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const cardBaseClass =
    "group flex flex-col items-center rounded-[16px] border bg-[var(--qe-bg-canvas)] p-6 text-center shadow-[0_6px_14px_-12px_rgba(14,63,43,0.15)] transition-all hover:border-[var(--qe-brand-primary)] hover:shadow-[0_12px_28px_-18px_rgba(4,120,87,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--qe-brand-primary)] focus-visible:ring-offset-2";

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
          <p className="mt-4 text-balance text-base leading-7 text-[var(--qe-text-secondary)] sm:text-lg">
            Choose a topic below to pre-fill the form — or email{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-semibold text-[var(--qe-brand-primary)] hover:underline hover:underline-offset-4"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            directly.
          </p>
        </div>

        {/* Quick Topic Cards */}
        <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-6 sm:mt-14 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => selectTopicAndScroll("company-setup")}
            className={`${cardBaseClass} ${
              reason === "company-setup" && !submitted
                ? "border-[var(--qe-brand-primary)] ring-1 ring-[var(--qe-brand-primary)]/20"
                : "border-[var(--qe-border-subtle)]"
            }`}
          >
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
            <span className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--qe-brand-primary)] group-hover:underline group-hover:underline-offset-4">
              Message company team →
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectTopicAndScroll("recruiter-join")}
            className={`${cardBaseClass} ${
              reason === "recruiter-join" && !submitted
                ? "border-[var(--qe-brand-primary)] ring-1 ring-[var(--qe-brand-primary)]/20"
                : "border-[var(--qe-border-subtle)]"
            }`}
          >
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
            <span className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--qe-brand-primary)] group-hover:underline group-hover:underline-offset-4">
              Message scout team →
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectTopicAndScroll("candidate-help")}
            className={`${cardBaseClass} ${
              reason === "candidate-help" && !submitted
                ? "border-[var(--qe-brand-primary)] ring-1 ring-[var(--qe-brand-primary)]/20"
                : "border-[var(--qe-border-subtle)]"
            }`}
          >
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
            <span className="mt-4 inline-flex items-center text-sm font-semibold text-[var(--qe-brand-primary)] group-hover:underline group-hover:underline-offset-4">
              Message candidate team →
            </span>
          </button>
        </div>

        {/* Contact Form */}
        <div ref={formCardRef} id="contact-form" className="mx-auto mt-12 max-w-2xl scroll-mt-24 sm:mt-14">
          <div className="rounded-[20px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] p-7 shadow-[0_6px_14px_-12px_rgba(14,63,43,0.15)] sm:p-10">
            {submitted ? (
              <div className="flex flex-col items-center py-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--qe-brand-primary-subtle)]">
                  <CheckCircle2 className="h-7 w-7 text-[var(--qe-brand-primary)]" aria-hidden="true" />
                </div>
                <h2
                  className="mt-5 text-2xl font-extrabold tracking-[-0.02em] text-[var(--qe-text-primary)]"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Message received
                </h2>
                {referenceId && (
                  <p className="mt-2 inline-flex items-center rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3 py-1 text-xs font-semibold text-[var(--qe-brand-ink)]">
                    Reference #{referenceId}
                  </p>
                )}
                <p className="mt-3 max-w-md text-sm leading-6 text-[var(--qe-text-secondary)]">
                  Thanks, {firstName}. Your inquiry has been logged with our
                  support team and we’ll reply to{" "}
                  <strong className="font-semibold text-[var(--qe-text-primary)]">
                    {email}
                  </strong>
                  .
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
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
                        Copy {SUPPORT_EMAIL}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-[var(--qe-brand-primary)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--qe-brand-primary-hover)]"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Send another message
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {/* Honeypot field — hidden from users, catches automated spam */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="contact-website">Website</label>
                  <input
                    id="contact-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                </div>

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
                      ref={firstNameRef}
                      id="contact-first"
                      name="firstName"
                      type="text"
                      autoComplete="given-name"
                      maxLength={80}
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
                      maxLength={80}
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
                    maxLength={200}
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
                    minLength={10}
                    maxLength={3000}
                    className="mt-1.5"
                    required
                    placeholder="How can we help you?"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                      <span>{errorMessage}</span>
                    </div>
                    <a
                      href={buildMailtoUrl()}
                      className="ml-6 inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 underline underline-offset-4 hover:text-red-900"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      Email {SUPPORT_EMAIL} directly instead
                    </a>
                  </div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  disabled={submitting}
                  className="h-12 w-full rounded-[8px] bg-[var(--qe-brand-primary)] text-base font-semibold text-white hover:bg-[var(--qe-brand-primary-hover)] disabled:opacity-60"
                >
                  {submitting ? "Sending message..." : "Send message"}
                </Button>
                <p className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-center text-xs text-[var(--qe-text-muted)]">
                  <span>Sent directly to the QuestEdge team · Direct email:</span>
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="font-medium text-[var(--qe-text-secondary)] hover:text-[var(--qe-brand-primary)] hover:underline"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    aria-label={`Copy ${SUPPORT_EMAIL}`}
                    className="inline-flex items-center gap-1 rounded border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--qe-text-secondary)] transition-colors hover:border-[var(--qe-border-strong)] hover:text-[var(--qe-text-primary)]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--qe-brand-primary)]" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
