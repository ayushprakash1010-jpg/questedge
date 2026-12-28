"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { Menu, X } from "lucide-react";
import { QuestEdgeLogo } from "@/components/QuestEdgeLogo";

const NAV_LINKS = [
  { label: "Candidates", href: "/for-candidates" },
  { label: "Companies", href: "/companies" },
  { label: "Talent Scouts", href: "/scouts" },
  { label: "Jobs", href: "/jobs" },
];

function getContextualActions(pathname: string) {
  if (pathname.startsWith("/companies")) {
    return {
      signInHref: "/auth/login?returnTo=/dashboard",
      ctaLabel: "Start hiring",
      ctaHref: "/auth/login?returnTo=/dashboard",
    };
  }
  if (pathname.startsWith("/scouts")) {
    return {
      signInHref: "/auth/login?returnTo=/recruiter/discover",
      ctaLabel: "Start referring",
      ctaHref: "/auth/login?returnTo=/recruiter/discover",
    };
  }
  if (pathname.startsWith("/for-candidates")) {
    return {
      signInHref: "/auth/login?returnTo=/candidate/dashboard",
      ctaLabel: "Create profile",
      ctaHref: "/auth/login?returnTo=/candidate/dashboard",
    };
  }
  if (pathname === "/") {
    return {
      signInHref: "/auth/login?returnTo=/candidate/dashboard",
      ctaLabel: "Search jobs",
      ctaHref: "/jobs",
    };
  }
  return {
    signInHref: "/auth/login?returnTo=/candidate/dashboard",
    ctaLabel: "Join free",
    ctaHref: "/auth/login?returnTo=/candidate/dashboard",
  };
}

function isLinkActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function LandingHeader() {
  const pathname = usePathname() || "/";
  const [mobileOpen, setMobileOpen] = useState(false);
  const { signInHref, ctaLabel, ctaHref } = getContextualActions(pathname);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <header className="qe-public sticky top-0 z-40 border-b border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)]/95 backdrop-blur-md">
      <div className="mx-auto flex h-[76px] max-w-[1200px] items-center justify-between px-5 sm:px-8 lg:grid lg:grid-cols-[1fr_auto_1fr] xl:px-0">
        <div className="shrink-0 lg:justify-self-start">
          <QuestEdgeLogo href="/" size="md" priority />
        </div>

        {/* Desktop Audience Switcher */}
        <nav className="hidden items-center gap-7 lg:flex lg:justify-self-center xl:gap-9" aria-label="Main Navigation">
          {NAV_LINKS.map((link) => {
            const active = isLinkActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 whitespace-nowrap text-[15px] font-medium leading-5 transition-colors ${
                  active
                    ? "text-[var(--qe-brand-primary)]"
                    : "text-[var(--qe-text-secondary)] hover:text-[var(--qe-text-primary)]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Desktop Actions */}
        <div className="hidden items-center gap-5 lg:flex lg:justify-self-end xl:gap-6">
          <a
            href={signInHref}
            className="shrink-0 whitespace-nowrap text-[15px] font-medium leading-5 text-[var(--qe-text-primary)] transition-colors hover:text-[var(--qe-brand-primary)]"
          >
            Sign in
          </a>
          <a
            href={ctaHref}
            className="inline-flex min-w-[160px] shrink-0 items-center justify-center whitespace-nowrap rounded-[8px] bg-[var(--qe-brand-primary)] px-5 py-2.5 text-[15px] font-semibold leading-5 text-[var(--qe-text-inverse)] transition-colors hover:bg-[var(--qe-brand-primary-hover)]"
          >
            {ctaLabel}
          </a>
        </div>

        {/* Mobile Actions + Menu Toggle */}
        <div className="flex items-center gap-2.5 lg:hidden">
          <a
            href={ctaHref}
            className="inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[8px] bg-[var(--qe-brand-primary)] px-3.5 py-2 text-[13px] font-semibold leading-4 text-[var(--qe-text-inverse)] sm:min-w-[136px]"
          >
            {ctaLabel}
          </a>
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[8px] border border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] text-[var(--qe-text-primary)]"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-[var(--qe-border-subtle)] bg-[var(--qe-bg-canvas)] px-5 pb-5 pt-3 lg:hidden">
          <nav className="flex flex-col gap-1" aria-label="Mobile Navigation">
            {NAV_LINKS.map((link) => {
              const active = isLinkActive(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`rounded-[8px] px-3 py-2.5 text-[15px] transition-colors ${
                    active
                      ? "bg-[var(--qe-brand-primary-subtle)] font-semibold text-[var(--qe-brand-primary)]"
                      : "font-medium text-[var(--qe-text-secondary)] hover:bg-[var(--qe-bg-surface)] hover:text-[var(--qe-text-primary)]"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
            <div className="my-2 border-t border-[var(--qe-border-subtle)]" />
            <a
              href={signInHref}
              onClick={() => setMobileOpen(false)}
              className="rounded-[8px] px-3 py-2.5 text-[15px] font-medium text-[var(--qe-text-primary)] hover:bg-[var(--qe-bg-surface)]"
            >
              Sign in
            </a>
          </nav>
        </div>
      )}
    </header>
  );
}
