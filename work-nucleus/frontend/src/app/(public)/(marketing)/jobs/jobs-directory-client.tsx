"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search, MapPin, Briefcase, Award, X,
  Clock, Sparkles, Target,
  ChevronLeft, ChevronRight, SlidersHorizontal,
} from "lucide-react";
import type { Mandate, MandateFilters, PaginatedResult } from "@/lib/marketplace-api";
import {
  formatMandateRewardLabel,
  getMandateSharePath,
  publicDiscoverMandates,
} from "@/lib/marketplace-api";
import { ShareMandateButton } from "@/components/marketplace/share-mandate-button";
import { buildJobsFilterKey } from "@/components/landing/shared/public-mandates";
import { formatRequiredExperience, PUBLIC_DOMAIN_FILTERS } from "@/lib/mandate-utils";

const WORK_MODELS = ["Remote", "Hybrid", "On-site"];
const DOMAINS = PUBLIC_DOMAIN_FILTERS;

function parseMinReward(value: string | null): number | undefined {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parsePage(value: string | null): number {
  const parsed = Number(value);
  return value && Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function normalizeLocation(location: string): string {
  return location.replace(/\s*,\s*/g, ", ").replace(/\s{2,}/g, " ").trim();
}

// ─── Mandate Card ─────────────────────────────────────────────────

const CARD_BUTTON_BASE =
  "inline-flex h-10 items-center justify-center rounded-lg px-3 text-[13px] font-semibold transition-colors";
const CARD_BUTTON_PRIMARY = `${CARD_BUTTON_BASE} bg-[var(--qe-brand-primary)] text-white hover:bg-[var(--qe-brand-primary-hover)]`;
const CARD_BUTTON_SECONDARY = `${CARD_BUTTON_BASE} border border-[var(--qe-border-strong)] bg-white text-[var(--qe-text-primary)] hover:bg-[var(--qe-bg-surface)]`;

function MandateCard({ mandate }: { mandate: Mandate }) {
  const rewardLabel = formatMandateRewardLabel(
    mandate.referralRewardAmount,
    mandate.referralRewardType,
    mandate.currency,
  );
  const canApply = mandate.acceptsDirectApply !== false;
  const canRefer = mandate.acceptsReferrals !== false;
  const roleHref = getMandateSharePath(mandate);
  const referReturnTo = `/recruiter/mandates/${mandate.id}`;
  const skills = mandate.mandatorySkills.slice(0, 3);
  const hasMore = mandate.mandatorySkills.length > 3;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      className="group spring-lift min-w-0 flex flex-col rounded-2xl border border-[var(--qe-border-subtle)] bg-white p-6 shadow-sm transition-all hover:border-[var(--qe-brand-accent)] hover:shadow-[0_16px_32px_-16px_rgba(5,150,105,0.18)]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--qe-bg-inverse)] text-sm font-bold text-white shadow-sm">
          {mandate.organization.name.charAt(0).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <Link
            href={roleHref}
            className="block truncate text-base font-semibold text-[var(--qe-text-primary)] group-hover:text-[var(--qe-brand-primary)] transition-colors"
          >
            {mandate.title}
          </Link>
          <p className="text-sm text-[var(--qe-text-muted)]">
            {mandate.organization.name}
            {mandate.organization.postedVia && (
              <span className="ml-1.5 text-xs text-slate-400">
                · via {mandate.organization.postedVia}
              </span>
            )}
          </p>
        </div>
        <ShareMandateButton variant="icon" mandate={mandate} className="shrink-0" />
      </div>

      {/* Meta row */}
      <div className="mt-4 flex min-w-0 flex-wrap gap-3 text-xs text-slate-500">
        {mandate.location && (
          <span
            className="flex min-w-0 max-w-full items-center gap-1"
            title={normalizeLocation(mandate.location)}
          >
            <MapPin className="h-3 w-3 shrink-0" />
            <span className="truncate">{normalizeLocation(mandate.location)}</span>
          </span>
        )}
        {mandate.workModel && (
          <span className="flex items-center gap-1">
            <Briefcase className="h-3 w-3 shrink-0" /> {mandate.workModel}
          </span>
        )}
        {formatRequiredExperience(mandate.requiredExperience) && (
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3 shrink-0" /> {formatRequiredExperience(mandate.requiredExperience)}
          </span>
        )}
      </div>

      {/* Skills */}
      <div className="mt-4 flex flex-wrap gap-1.5">
        {skills.map((skill) => (
          <span
            key={skill}
            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600"
          >
            {skill}
          </span>
        ))}
        {hasMore && (
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-400">
            +{mandate.mandatorySkills.length - 3} more
          </span>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-3 pt-4">
        {rewardLabel && (
          <div className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--qe-brand-primary-subtle)] px-3 py-1.5">
            <Award className="h-3.5 w-3.5 shrink-0 text-[var(--qe-brand-primary)]" aria-hidden="true" />
            <span className="text-xs font-medium text-[var(--qe-brand-ink)]">Reward</span>
            <span
              className="text-sm font-semibold text-[var(--qe-brand-ink)]"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {rewardLabel}
            </span>
          </div>
        )}
        {(canApply || canRefer) ? (
          <div className={`grid gap-2 ${canApply && canRefer ? "grid-cols-2" : "grid-cols-1"}`}>
            {canApply && (
              <Link href={`${roleHref}#apply-form`} className={CARD_BUTTON_PRIMARY}>
                Apply directly
              </Link>
            )}
            {canRefer && (
              <a
                href={`/auth/login?returnTo=${encodeURIComponent(referReturnTo)}`}
                className={canApply ? CARD_BUTTON_SECONDARY : CARD_BUTTON_PRIMARY}
              >
                Refer candidate
              </a>
            )}
          </div>
        ) : (
          <Link href={roleHref} className={CARD_BUTTON_SECONDARY}>
            View role details
          </Link>
        )}
      </div>
    </motion.div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────

function EmptyState({ onReset }: { onReset: () => void }) {
  return (
    <div className="col-span-full py-24 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100">
        <Search className="h-7 w-7 text-slate-400" />
      </div>
      <h3 className="mt-4 text-lg font-semibold text-slate-900">No open roles found</h3>
      <p className="mt-2 text-sm text-slate-500">Try adjusting your filters or search term.</p>
      <button
        onClick={onReset}
        className="mt-6 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
      >
        Clear all filters
      </button>
    </div>
  );
}

// ─── Main Interactive Directory ───────────────────────────────────

interface JobsDirectoryClientProps {
  initialResult: PaginatedResult<Mandate> | null;
  initialKey: string;
}

export function JobsDirectoryClient({
  initialResult,
  initialKey,
}: JobsDirectoryClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mandates, setMandates] = useState<Mandate[]>(initialResult?.data ?? []);
  const [total, setTotal] = useState(initialResult?.meta?.total ?? 0);
  const [totalPages, setTotalPages] = useState(initialResult?.meta?.totalPages ?? 1);
  const [loading, setLoading] = useState(!initialResult);
  const [error, setError] = useState<string | null>(null);

  // Filters (initialized from URL query params when navigated from landing search/chips)
  const initialQuery = searchParams.get("q") ?? "";
  const initialLocation = searchParams.get("location") ?? "";
  const initialWorkModel = searchParams.get("workModel") ?? "";
  const initialDomain = searchParams.get("department") ?? "";
  const initialMinReward = parseMinReward(searchParams.get("minReward"));
  const initialPage = parsePage(searchParams.get("page"));

  const [search, setSearch] = useState(initialQuery);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQuery);
  const [location, setLocation] = useState(initialLocation);
  const [workModel, setWorkModel] = useState(initialWorkModel);
  const [domain, setDomain] = useState(initialDomain);
  const [minReward, setMinReward] = useState<number | undefined>(initialMinReward);
  const [page, setPage] = useState(initialPage);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const lastFetchedKeyRef = useRef<string | null>(initialResult ? initialKey : null);

  // URL → state: only when query string changes from outside (links, back/forward).
  const searchParamsString = searchParams.toString();
  const prevParamsRef = useRef(searchParamsString);
  useEffect(() => {
    if (prevParamsRef.current === searchParamsString) return;
    prevParamsRef.current = searchParamsString;
    const params = new URLSearchParams(searchParamsString);
    const q = params.get("q") ?? "";
    setSearch(q);
    setDebouncedSearch(q);
    setLocation(params.get("location") ?? "");
    setWorkModel(params.get("workModel") ?? "");
    setDomain(params.get("department") ?? "");
    setMinReward(parseMinReward(params.get("minReward")));
    setPage(parsePage(params.get("page")));
  }, [searchParamsString]);

  // State → URL: mirror active filters so chips, sidebar, and search are shareable.
  useEffect(() => {
    const params = new URLSearchParams(prevParamsRef.current);
    const managed: Record<string, string> = {
      q: debouncedSearch,
      location,
      workModel,
      department: domain,
      minReward: minReward ? String(minReward) : "",
      page: page > 1 ? String(page) : "",
    };
    for (const [key, value] of Object.entries(managed)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const next = params.toString();
    if (next === prevParamsRef.current) return;
    prevParamsRef.current = next;
    router.replace(next ? `/jobs?${next}` : "/jobs", { scroll: false });
  }, [debouncedSearch, location, workModel, domain, minReward, page, router]);

  // Debounce search input to avoid hitting public API on every keystroke.
  useEffect(() => {
    if (search === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search, debouncedSearch]);

  const load = useCallback(async (force = false) => {
    const requestKey = buildJobsFilterKey({
      page,
      q: debouncedSearch,
      location,
      workModel,
      department: domain,
      minReward,
    });
    if (!force && lastFetchedKeyRef.current === requestKey) return;
    lastFetchedKeyRef.current = requestKey;

    setLoading(true);
    setError(null);
    try {
      const filters: MandateFilters = {
        page,
        limit: 12,
        ...(debouncedSearch && { q: debouncedSearch }),
        ...(location && { location }),
        ...(workModel && { workModel }),
        ...(domain && { department: domain }),
        ...(minReward && { minReward }),
      };
      const result = await publicDiscoverMandates(filters);
      if (lastFetchedKeyRef.current !== requestKey) return;
      setMandates(result.data);
      setTotal(result.meta.total);
      setTotalPages(result.meta.totalPages);
    } catch {
      if (lastFetchedKeyRef.current !== requestKey) return;
      lastFetchedKeyRef.current = null;
      setError("Unable to load open roles right now. Please try again.");
    } finally {
      if (lastFetchedKeyRef.current === requestKey || lastFetchedKeyRef.current === null) {
        setLoading(false);
      }
    }
  }, [page, debouncedSearch, location, workModel, domain, minReward]);

  useEffect(() => {
    load();
  }, [load]);

  const resetFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setLocation("");
    setWorkModel("");
    setDomain("");
    setMinReward(undefined);
    setPage(1);
  };

  const activeFilterCount = [search, location, workModel, domain, minReward].filter(Boolean).length;

  return (
    <div className="min-h-screen bg-[var(--qe-bg-surface)]">
      {/* ─── Hero strip ─── */}
      <div className="border-b border-[var(--qe-border-subtle)] bg-[var(--qe-bg-surface)] py-12 px-4 text-center sm:py-14">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3.5 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qe-brand-ink)]">
            <Sparkles className="h-3 w-3" /> Live marketplace
          </span>
          <h1
            className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[var(--qe-text-primary)] sm:text-4xl"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Browse open roles
          </h1>
          <p className="mt-3 text-balance text-base text-[var(--qe-text-secondary)]">
            {total > 0 ? (
              <>
                <span className="font-bold text-[var(--qe-text-primary)]">{total}</span> open {total === 1 ? "role" : "roles"} — apply directly or refer a trusted candidate
              </>
            ) : (
              "Explore open company roles — apply directly or refer trusted candidates from your network"
            )}
          </p>
        </motion.div>

        {/* Search bar */}
        <div className="mx-auto mt-8 max-w-2xl">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--qe-text-muted)]" />
            <input
              id="jobs-search-query"
              name="q"
              type="text"
              aria-label="Search roles by title, skill, or department"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by role, skill, or department..."
              className="w-full rounded-xl border border-[var(--qe-border-strong)] bg-white py-3.5 pl-11 pr-10 text-sm text-[var(--qe-text-primary)] shadow-[0_8px_24px_-12px_rgba(15,23,42,0.12)] placeholder:text-[var(--qe-text-muted)] focus:border-[var(--qe-brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--qe-brand-primary)]/20"
            />
            {search && (
              <button
                onClick={() => {
                  setSearch("");
                  setDebouncedSearch("");
                  setPage(1);
                }}
                className="absolute right-4 top-1/2 -translate-y-1/2"
                aria-label="Clear search query"
              >
                <X className="h-4 w-4 text-[var(--qe-text-muted)] hover:text-[var(--qe-text-primary)]" />
              </button>
            )}
          </div>
        </div>

        {/* Quick filter chips */}
        <div className="mx-auto mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
          {WORK_MODELS.map((wm) => (
            <button
              key={wm}
              onClick={() => {
                setWorkModel(workModel === wm ? "" : wm);
                setPage(1);
              }}
              className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition-all ${
                workModel === wm
                  ? "border-[var(--qe-brand-primary)] bg-[var(--qe-brand-primary)] text-white"
                  : "border-[var(--qe-border-subtle)] bg-white text-[var(--qe-text-secondary)] hover:border-[var(--qe-brand-primary)] hover:text-[var(--qe-brand-primary)]"
              }`}
            >
              {wm}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Recruiter Banner ─── */}
      <div className="border-b border-[var(--qe-border-subtle)] bg-white py-3.5 px-4 text-center">
        <p className="text-sm text-[var(--qe-text-secondary)]">
          <Target className="inline h-4 w-4 mr-1.5 mb-0.5 text-[var(--qe-brand-primary)]" />
          <strong className="text-[var(--qe-text-primary)]">Are you a talent scout?</strong> Refer candidates to open mandates and track your rewards.{" "}
          <a
            href="/auth/login?returnTo=/recruiter/discover"
            className="font-semibold text-[var(--qe-brand-ink)] underline underline-offset-2 hover:text-[var(--qe-brand-primary)]"
          >
            Start referring →
          </a>
        </p>
      </div>

      {/* ─── Content ─── */}
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Toolbar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-[var(--qe-text-secondary)]" aria-live="polite" aria-atomic="true">
              <span className="font-semibold text-[var(--qe-text-primary)]">{total}</span> open {total === 1 ? "role" : "roles"}
            </p>
            {location && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] px-3 py-1 text-xs font-medium text-[var(--qe-brand-ink)]">
                <MapPin className="h-3 w-3" />
                {location}
                <button
                  type="button"
                  onClick={() => {
                    setLocation("");
                    setPage(1);
                  }}
                  aria-label="Clear location filter"
                  className="ml-0.5 rounded-full p-0.5 hover:bg-emerald-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {activeFilterCount > 0 && (
              <button
                onClick={resetFilters}
                className="text-xs font-medium text-[var(--qe-brand-primary)] hover:underline"
              >
                Clear {activeFilterCount} filter{activeFilterCount > 1 ? "s" : ""}
              </button>
            )}
          </div>
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-expanded={sidebarOpen}
            aria-label="Toggle search filters"
            className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
              activeFilterCount > 0
                ? "border-[var(--qe-border-brand-subtle)] bg-[var(--qe-brand-primary-subtle)] text-[var(--qe-brand-ink)]"
                : "border-[var(--qe-border-subtle)] bg-white text-[var(--qe-text-secondary)] hover:bg-slate-50"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters
            {activeFilterCount > 0 && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--qe-brand-primary)] text-xs text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-col gap-6 md:flex-row">
          {/* ─── Sidebar Filters ─── */}
          <AnimatePresence>
            {sidebarOpen && (
              <motion.aside
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="w-full shrink-0 md:w-56"
              >
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:sticky md:top-24">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-semibold text-slate-900">Filters</h3>
                    {activeFilterCount > 0 && (
                      <button
                        onClick={resetFilters}
                        className="text-xs text-slate-400 hover:text-slate-600"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {/* Domain */}
                  <div className="mb-5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block mb-2">
                      Domain
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 md:grid-cols-1 md:space-y-0">
                      {DOMAINS.map((d) => (
                        <button
                          key={d}
                          onClick={() => {
                            setDomain(domain === d ? "" : d);
                            setPage(1);
                          }}
                          className={`w-full rounded-lg px-3 py-1.5 text-left text-xs transition-colors ${
                            domain === d
                              ? "bg-[var(--qe-brand-primary-subtle)] text-[var(--qe-brand-ink)] font-semibold"
                              : "text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Min Reward */}
                  <div>
                    <label
                      htmlFor="jobs-min-reward"
                      className="text-xs font-semibold uppercase tracking-wider text-slate-400 block mb-2"
                    >
                      Min Reward (₹)
                    </label>
                    <input
                      id="jobs-min-reward"
                      name="minReward"
                      type="number"
                      value={minReward ?? ""}
                      onChange={(e) => {
                        setMinReward(e.target.value ? Number(e.target.value) : undefined);
                        setPage(1);
                      }}
                      placeholder="e.g. 50000"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[var(--qe-brand-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--qe-brand-primary)]"
                    />
                  </div>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>

          {/* ─── Cards Grid ─── */}
          <div className="min-w-0 flex-1">
            {loading ? (
              <div className="grid gap-5 md:grid-cols-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-slate-200 bg-white p-6 animate-pulse"
                  >
                    <div className="flex gap-3">
                      <div className="h-10 w-10 rounded-xl bg-slate-200" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 w-3/4 rounded bg-slate-200" />
                        <div className="h-3 w-1/2 rounded bg-slate-100" />
                      </div>
                    </div>
                    <div className="mt-4 space-y-2">
                      <div className="h-3 w-full rounded bg-slate-100" />
                      <div className="h-3 w-2/3 rounded bg-slate-100" />
                    </div>
                    <div className="mt-4 flex gap-2">
                      <div className="h-6 w-16 rounded-full bg-slate-100" />
                      <div className="h-6 w-20 rounded-full bg-slate-100" />
                    </div>
                    <div className="mt-4 flex justify-between">
                      <div className="h-7 w-28 rounded-lg bg-slate-100" />
                      <div className="h-7 w-28 rounded-lg bg-slate-200" />
                    </div>
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
                <p className="text-sm font-medium text-red-700">{error}</p>
                <button
                  type="button"
                  onClick={() => load(true)}
                  className="mt-4 inline-flex items-center justify-center rounded-lg border border-[var(--qe-border-strong)] bg-white px-4 py-2 text-xs font-semibold text-[var(--qe-text-primary)] transition-colors hover:bg-[var(--qe-bg-surface)]"
                >
                  Try again
                </button>
              </div>
            ) : (
              <>
                <motion.div layout className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <AnimatePresence mode="popLayout">
                    {mandates.length === 0 ? (
                      <EmptyState onReset={resetFilters} />
                    ) : (
                      mandates.map((m) => <MandateCard key={m.id} mandate={m} />)
                    )}
                  </AnimatePresence>
                </motion.div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="mt-10 flex items-center justify-center gap-3">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors"
                    >
                      <ChevronLeft className="h-4 w-4" /> Previous
                    </button>
                    <span className="text-sm text-slate-600">
                      Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                    </span>
                    <button
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors"
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
