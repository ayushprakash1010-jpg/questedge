"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getOrgMandates, publishMandate, pauseMandate, deleteMandate, Mandate } from "@/lib/marketplace-api";
import { MandateCard } from "@/components/marketplace/MandateCard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SkillComboboxInput } from "@/components/ui/skill-combobox-input";
import {
  Plus,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  X,
  TrendingUp,
  Users,
  FileText,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { useUser } from "@auth0/nextjs-auth0/client";
import { CardGridSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";

// ── Stat Card ────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  icon: Icon,
  color,
  sub,
}: {
  label: string;
  value: number | string;
  icon: React.ElementType;
  color: string;
  sub?: string;
}) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex items-start gap-4">
      <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${color}`}>
        <Icon className="h-5 w-5 text-white" />
      </div>
      <div>
        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">{label}</p>
        <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">{value}</p>
        {sub && <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

// ── Status filter pill ───────────────────────────────────────────

const STATUS_OPTIONS = [
  { label: "All", value: "" },
  { label: "Active", value: "ACTIVE" },
  { label: "Draft", value: "DRAFT" },
  { label: "Paused", value: "PAUSED" },
  { label: "Filled", value: "FILLED" },
  { label: "Closed", value: "CLOSED" },
];

const WORK_MODEL_OPTIONS = ["Remote", "Hybrid", "On-site"] as const;
const EMPLOYMENT_TYPE_OPTIONS = ["Full-time", "Contract", "Part-time", "Internship"] as const;

const SORT_OPTIONS: Record<string, { label: string; sortBy: string; sortOrder: "asc" | "desc" }> = {
  newest: { label: "Newest created", sortBy: "createdAt", sortOrder: "desc" },
  updated: { label: "Recently updated", sortBy: "updatedAt", sortOrder: "desc" },
  deadline: { label: "Deadline soonest", sortBy: "applicationDeadline", sortOrder: "asc" },
  reward: { label: "Highest reward", sortBy: "referralRewardAmount", sortOrder: "desc" },
  title: { label: "Title (A–Z)", sortBy: "title", sortOrder: "asc" },
};

// ── Page ─────────────────────────────────────────────────────────

export default function MandatesPage() {
  const router = useRouter();
  const { user } = useUser();
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [workModelFilter, setWorkModelFilter] = useState("");
  const [employmentTypeFilter, setEmploymentTypeFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [debouncedDepartment, setDebouncedDepartment] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [debouncedLocation, setDebouncedLocation] = useState("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [sortOption, setSortOption] = useState<string>("newest");
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Debounce text filters to avoid redundant requests while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setDebouncedDepartment(departmentFilter);
      setDebouncedLocation(locationFilter);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, departmentFilter, locationFilter]);

  const advancedFilterCount =
    (workModelFilter ? 1 : 0) +
    (employmentTypeFilter ? 1 : 0) +
    (departmentFilter.trim() ? 1 : 0) +
    (locationFilter.trim() ? 1 : 0) +
    selectedSkills.length;

  const hasAnyFilter = Boolean(searchQuery.trim() || statusFilter || advancedFilterCount > 0);

  const resetAllFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setStatusFilter("");
    setWorkModelFilter("");
    setEmploymentTypeFilter("");
    setDepartmentFilter("");
    setDebouncedDepartment("");
    setLocationFilter("");
    setDebouncedLocation("");
    setSelectedSkills([]);
    setPage(1);
  };

  const fetchMandates = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      // Get token from Auth0 session
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const sort = SORT_OPTIONS[sortOption] || SORT_OPTIONS.newest;

      const result = await getOrgMandates(accessToken, {
        q: debouncedSearch.trim() || undefined,
        status: statusFilter || undefined,
        workModel: workModelFilter || undefined,
        employmentType: employmentTypeFilter || undefined,
        department: debouncedDepartment.trim() || undefined,
        location: debouncedLocation.trim() || undefined,
        skills: selectedSkills.length > 0 ? selectedSkills.join(",") : undefined,
        sortBy: sort.sortBy,
        sortOrder: sort.sortOrder,
        page,
        limit: 12,
      });
      setMandates(result.data);
      setTotal(result.meta.total);
      setTotalPages(result.meta.totalPages || 1);
    } catch (err: any) {
      console.error("Failed to load mandates", err);
      if (!silent) {
        setError(err?.message || "Failed to load job mandates from server.");
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [
    debouncedSearch,
    statusFilter,
    workModelFilter,
    employmentTypeFilter,
    debouncedDepartment,
    debouncedLocation,
    selectedSkills,
    sortOption,
    page,
  ]);

  useEffect(() => {
    fetchMandates();
  }, [fetchMandates]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchMandates(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [fetchMandates]);

  // Computed stats
  const activeCount = mandates.filter((m) => m.status === "ACTIVE").length;
  const totalReferrals = mandates.reduce((acc, m) => acc + (m._count?.referrals ?? 0), 0);
  const totalApplications = mandates.reduce((acc, m) => acc + (m._count?.applications ?? 0), 0);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-8">
      <PageHeader
        title="Mandates"
        subtitle={
          <>
            Manage job postings, track referrals, and monitor your hiring pipeline.
            {activeCount > 0 && (
              <Link
                href="/candidates"
                className="ml-2 inline-flex items-center gap-0.5 font-medium text-emerald-700 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-300 transition-colors"
              >
                View pipeline →
              </Link>
            )}
          </>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchMandates()}
              disabled={loading}
              aria-label="Refresh mandates"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button onClick={() => router.push("/mandates/create")}>
              <Plus className="h-4 w-4" />
              New Mandate
            </Button>
          </div>
        }
      />

      <div className="space-y-6">
        {/* Stats row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Active Mandates"
            value={activeCount}
            icon={TrendingUp}
            color="bg-forest-900"
            sub={`of ${total} matching`}
          />
          <StatCard
            label="Total Referrals"
            value={totalReferrals}
            icon={Users}
            color="bg-teal-700"
            sub="across visible mandates"
          />
          <StatCard
            label="Direct Applications"
            value={totalApplications}
            icon={FileText}
            color="bg-emerald-600"
            sub="across visible mandates"
          />
          <StatCard
            label="Positions Filled"
            value={mandates.filter((m) => m.status === "FILLED").length}
            icon={CheckCircle2}
            color="bg-emerald-500"
            sub="in current view"
          />
        </div>

        {/* Filters & Sort */}
        <div className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500" />
              <Input
                className="pl-9 pr-8 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                placeholder="Search title, description, or department..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedSearch("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap flex-1">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(opt.value);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${
                    statusFilter === opt.value
                      ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="relative flex items-center">
                <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                <select
                  aria-label="Sort mandates"
                  value={sortOption}
                  onChange={(e) => {
                    setSortOption(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  {Object.entries(SORT_OPTIONS).map(([key, cfg]) => (
                    <option key={key} value={key}>
                      {cfg.label}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowFilters((prev) => !prev)}
                className={
                  showFilters || advancedFilterCount > 0
                    ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50"
                    : ""
                }
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Filters</span>
                {advancedFilterCount > 0 && (
                  <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-bold text-white">
                    {advancedFilterCount}
                  </span>
                )}
              </Button>
              {!showFilters && advancedFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 px-1.5 py-1 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Collapsible advanced filter drawer */}
          {showFilters && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Work Model
                  </label>
                  <select
                    aria-label="Filter by work model"
                    value={workModelFilter}
                    onChange={(e) => {
                      setWorkModelFilter(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">All Work Models</option>
                    {WORK_MODEL_OPTIONS.map((wm) => (
                      <option key={wm} value={wm}>
                        {wm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Employment Type
                  </label>
                  <select
                    aria-label="Filter by employment type"
                    value={employmentTypeFilter}
                    onChange={(e) => {
                      setEmploymentTypeFilter(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">All Types</option>
                    {EMPLOYMENT_TYPE_OPTIONS.map((emp) => (
                      <option key={emp} value={emp}>
                        {emp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Department
                  </label>
                  <Input
                    className="h-9 text-xs"
                    placeholder="e.g. Engineering, Sales"
                    value={departmentFilter}
                    onChange={(e) => setDepartmentFilter(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Location
                  </label>
                  <Input
                    className="h-9 text-xs"
                    placeholder="e.g. Bengaluru, Remote"
                    value={locationFilter}
                    onChange={(e) => setLocationFilter(e.target.value)}
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1 max-w-xl">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Required Skills
                  </label>
                  <SkillComboboxInput
                    values={selectedSkills}
                    onChange={(next) => {
                      setSelectedSkills(next);
                      setPage(1);
                    }}
                    accent="indigo"
                    showAddButton={false}
                    compact
                    placeholder="Filter by mandatory skills..."
                    ariaLabel="Filter mandates by required skills"
                  />
                </div>

                {hasAnyFilter && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetAllFilters}
                    className="text-xs text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reset all filters
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Error state */}
        {error && (
          <div className="mb-6">
            <ErrorBanner
              message={error}
              onRetry={fetchMandates}
              onResetFilters={hasAnyFilter ? resetAllFilters : undefined}
            />
          </div>
        )}

        {/* Screen Reader Live Status Announcement */}
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {loading
            ? "Loading job mandates..."
            : mandates.length === 0
            ? "No job mandates found."
            : `Showing ${mandates.length} job ${mandates.length === 1 ? "mandate" : "mandates"}${
                total ? ` of ${total}` : ""
              }`}
        </div>

        {/* Mandate grid */}
        {loading && mandates.length === 0 ? (
          <CardGridSkeleton count={6} columns={3} />
        ) : mandates.length === 0 ? (
          hasAnyFilter ? (
            <MarketplaceEmptyState
              preset="search"
              title="No Mandates Found"
              description="No mandates match your active search or filter criteria. Try clearing filters to see all postings."
              secondaryAction={{
                label: "Clear filters",
                onClick: resetAllFilters,
              }}
            />
          ) : (
            <MarketplaceEmptyState
              preset="mandates"
              primaryAction={{
                label: "Create First Mandate",
                onClick: () => router.push("/mandates/create"),
                icon: Plus,
              }}
            />
          )
        ) : (
          <div className="space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {mandates.map((mandate) => (
                <MandateCard
                  key={mandate.id}
                  {...mandate}
                  recruiterCount={mandate._count?.participations}
                  referralCount={mandate._count?.referrals}
                  viewAs="company"
                  onClick={(id) => router.push(`/mandates/${id}`)}
                />
              ))}
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
