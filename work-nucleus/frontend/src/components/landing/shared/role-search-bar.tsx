"use client";

import { useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MapPin, Search } from "lucide-react";

const POPULAR_CHIPS = [
  { label: "Remote engineering", href: "/jobs?q=Engineering&workModel=Remote" },
  { label: "Product design", href: "/jobs?department=Design" },
  { label: "All open roles", href: "/jobs" },
];

export function RoleSearchBar() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (location.trim()) params.set("location", location.trim());
    const qs = params.toString();
    router.push(qs ? `/jobs?${qs}` : "/jobs");
  }

  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
      <form
        onSubmit={handleSearch}
        role="search"
        className="flex w-full flex-col gap-2 rounded-[12px] border border-[var(--qe-border-strong)] bg-[var(--qe-bg-canvas)] p-2 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.18)] sm:h-16 sm:flex-row sm:items-center sm:gap-0 sm:py-2 sm:pl-5 sm:pr-2 xl:max-w-[680px] xl:flex-1"
      >
        <label className="flex flex-1 items-center gap-2.5 px-2.5 py-2 sm:px-0 sm:py-0">
          <Search
            className="h-[18px] w-[18px] shrink-0 text-[var(--qe-text-muted)]"
            aria-hidden="true"
          />
          <input
            id="jobs-role-query"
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
          <MapPin
            className="h-[18px] w-[18px] shrink-0 text-[var(--qe-text-muted)]"
            aria-hidden="true"
          />
          <input
            id="jobs-location-query"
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

      <div className="flex w-full flex-wrap items-center gap-1.5 sm:gap-2 xl:w-auto xl:shrink-0 xl:flex-nowrap xl:justify-end">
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
  );
}
