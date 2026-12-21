import Link from "next/link";
import { QuestEdgeLogo } from "@/components/QuestEdgeLogo";

const PLATFORM_LINKS = [
  { label: "Home", href: "/" },
  { label: "Candidates", href: "/for-candidates" },
  { label: "Companies", href: "/companies" },
  { label: "Talent Scouts", href: "/scouts" },
  { label: "Jobs", href: "/jobs" },
];

const PORTAL_LINKS = [
  { label: "Candidate Portal", href: "/auth/login?returnTo=/candidate/dashboard", externalAuth: true },
  { label: "Company Portal", href: "/auth/login?returnTo=/dashboard", externalAuth: true },
  { label: "Talent Scout Portal", href: "/auth/login?returnTo=/recruiter/dashboard", externalAuth: true },
  { label: "Contact Support", href: "/contact", externalAuth: false },
];

const LEGAL_LINKS = [
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Terms of Service", href: "/terms-of-service" },
  { label: "Cookie Policy", href: "/cookie-policy" },
  { label: "DPDP & GDPR", href: "/gdpr" },
];

export function LandingFooter() {
  return (
    <footer className="qe-public border-t border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] text-[var(--qe-text-secondary)]">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-12 px-5 pb-10 pt-16 sm:px-8 xl:px-0">
        <div className="flex flex-col items-start justify-between gap-10 lg:flex-row">
          {/* Brand Block */}
          <div className="flex max-w-[400px] flex-col items-start gap-4">
            <QuestEdgeLogo href="/" size="md" />
            <p className="text-[15px] leading-[22px] text-[var(--qe-text-secondary)]">
              The consent-first referral hiring marketplace.
            </p>
            <a
              href="https://www.linkedin.com/company/145508519"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Follow QuestEdge on LinkedIn"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--qe-border-subtle)] py-1.5 pl-2 pr-3 text-[13px] font-semibold leading-[18px] text-[var(--qe-text-primary)] transition-colors hover:border-[var(--qe-border-strong)] hover:bg-[var(--qe-bg-surface)]"
            >
              <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"
                  fill="var(--qe-brand-secondary)"
                />
              </svg>
              <span>Follow on LinkedIn</span>
            </a>
          </div>

          {/* 3 Structured Columns */}
          <div className="grid w-full grid-cols-2 gap-8 sm:grid-cols-3 sm:gap-14 lg:w-auto">
            <div className="flex min-w-[140px] flex-col gap-3.5">
              <h3 className="pb-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-[var(--qe-text-primary)]">
                Platform
              </h3>
              {PLATFORM_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="text-[15px] leading-5 text-[var(--qe-text-secondary)] transition-colors hover:text-[var(--qe-brand-primary)]"
                >
                  {link.label}
                </Link>
              ))}
            </div>

            <div className="flex min-w-[150px] flex-col gap-3.5">
              <h3 className="pb-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-[var(--qe-text-primary)]">
                Portals
              </h3>
              {PORTAL_LINKS.map((link) =>
                link.externalAuth ? (
                  <a
                    key={link.label}
                    href={link.href}
                    className="text-[15px] leading-5 text-[var(--qe-text-secondary)] transition-colors hover:text-[var(--qe-brand-primary)]"
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link
                    key={link.label}
                    href={link.href}
                    className="text-[15px] leading-5 text-[var(--qe-text-secondary)] transition-colors hover:text-[var(--qe-brand-primary)]"
                  >
                    {link.label}
                  </Link>
                ),
              )}
            </div>

            <div className="flex min-w-[140px] flex-col gap-3.5">
              <h3 className="pb-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-[var(--qe-text-primary)]">
                Legal
              </h3>
              {LEGAL_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="text-[15px] leading-5 text-[var(--qe-text-secondary)] transition-colors hover:text-[var(--qe-brand-primary)]"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Hairline */}
        <div className="flex flex-col justify-between gap-2 border-t border-[var(--qe-border-subtle)] pt-6 text-[14px] leading-5 text-[var(--qe-text-muted)] sm:flex-row sm:items-center">
          <p>&copy; {new Date().getFullYear()} QuestEdge Technologies. All rights reserved.</p>
          <p>Consent-first referrals · Tenure-gated hiring payouts.</p>
        </div>
      </div>
    </footer>
  );
}
