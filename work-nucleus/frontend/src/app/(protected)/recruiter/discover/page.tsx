"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  discoverMandates,
  getMyApplications,
  joinMandate,
  leaveMandate,
  Mandate,
  MandateFilters,
} from "@/lib/marketplace-api";
import { MandateCard } from "@/components/marketplace/MandateCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SkillComboboxInput } from "@/components/ui/skill-combobox-input";
import { DepartmentCombobox } from "@/components/ui/department-combobox";
import { MANDATE_FILTER_DEPARTMENTS } from "@/lib/mandate-utils";
import { cn } from "@/lib/utils";
import {
  Search,
  SlidersHorizontal,
  Loader2,
  ChevronDown,
  ArrowUpDown,
} from "lucide-react";
import { CardGridSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";
import { toast } from "@/components/ui/toaster";

const WORK_MODELS = ["Remote", "Hybrid", "On-site"];
const SKILLS_SUGGESTIONS = [
  "React",
  "Node.js",
  "TypeScript",
  "Python",
  "Java",
  "AWS",
  "PostgreSQL",
  "Machine Learning",
  "Go",
  "Kubernetes",
];

type SortOption = "newest" | "highest_bounty" | "highest_ctc";

const SORT_PARAMS: Record<SortOption, { sortBy: string; sortOrder: "asc" | "desc" }> = {
  newest: { sortBy: "publishedAt", sortOrder: "desc" },
  highest_bounty: { sortBy: "referralRewardAmount", sortOrder: "desc" },
  highest_ctc: { sortBy: "compensationMax", sortOrder: "desc" },
};

export default function RecruiterDiscoverPage() {
  const router = useRouter();
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [appliedMandateIds, setAppliedMandateIds] = useState<Set<string>>(new Set());

  // Filters & Sort
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [workModel, setWorkModel] = useState("");
  const [department, setDepartment] = useState("");
  const [industry, setIndustry] = useState("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [minReward, setMinReward] = useState("");
  const [sortOption, setSortOption] = useState<SortOption>("newest");
  const [showFilters, setShowFilters] = useState(true);

  const debouncedSearch = useRef<NodeJS.Timeout | null>(null);

  const hasActiveFilters = Boolean(
    search ||
      workModel ||
      location ||
      department ||
      industry ||
      selectedSkills.length > 0 ||
      minReward ||
      sortOption !== "newest",
  );

  const clearAllFilters = () => {
    setSearch("");
    setLocation("");
    setWorkModel("");
    setDepartment("");
    setIndustry("");
    setSelectedSkills([]);
    setMinReward("");
    setSortOption("newest");
    setPage(1);
  };

  const fetchMandates = useCallback(
    async (reset = false) => {
      try {
        setLoading(true);
        setError(null);
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();

        const sortCfg = SORT_PARAMS[sortOption];
        const filters: MandateFilters = {
          q: search || undefined,
          location: location || undefined,
          workModel: workModel || undefined,
          department: department || undefined,
          industry: industry || undefined,
          skills: selectedSkills.length > 0 ? selectedSkills.join(",") : undefined,
          minReward: minReward ? Number(minReward) : undefined,
          sortBy: sortCfg.sortBy,
          sortOrder: sortCfg.sortOrder,
          page: reset ? 1 : page,
          limit: 12,
        };

        const [result, appsData] = await Promise.all([
          discoverMandates(accessToken, filters),
          getMyApplications(accessToken).catch(() => null),
        ]);

        if (appsData?.applications) {
          const appliedIds = new Set<string>();
          appsData.applications.forEach((a: any) => {
            if (a.mandateId) appliedIds.add(a.mandateId);
            if (a.mandate?.id) appliedIds.add(a.mandate.id);
          });
          setAppliedMandateIds(appliedIds);
        }

        if (reset) {
          setMandates(result.data);
          setPage(1);
        } else {
          setMandates((prev) => (page === 1 ? result.data : [...prev, ...result.data]));
        }
        setTotal(result.meta.total);
      } catch (err: any) {
        console.error("Failed to discover mandates", err);
        setError(err?.message || "Failed to load open marketplace mandates.");
      } finally {
        setLoading(false);
      }
    },
    [search, location, workModel, department, industry, selectedSkills, minReward, sortOption, page],
  );

  useEffect(() => {
    if (debouncedSearch.current) clearTimeout(debouncedSearch.current);
    debouncedSearch.current = setTimeout(() => fetchMandates(true), 300);
    return () => {
      if (debouncedSearch.current) clearTimeout(debouncedSearch.current);
    };
  }, [search, location, workModel, department, industry, selectedSkills, minReward, sortOption]);

  useEffect(() => {
    if (page > 1) fetchMandates(false);
  }, [page]);

  const handleJoin = async (mandateId: string) => {
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const mandate = mandates.find((m) => m.id === mandateId);
      if (mandate?.isJoined) {
        await leaveMandate(accessToken, mandateId);
        toast.success("Left mandate.");
      } else {
        await joinMandate(accessToken, mandateId);
        toast.success("Joined mandate!");
      }
      setMandates((prev) =>
        prev.map((m) => (m.id === mandateId ? { ...m, isJoined: !m.isJoined } : m)),
      );
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Could not update mandate participation.");
    }
  };

  const toggleSkill = (skill: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill],
    );
  };

  const joinedInView = mandates.filter((m) => m.isJoined).length;

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* Light Evergreen Editorial Header */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto max-w-7xl space-y-5 px-6 py-7">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="space-y-1">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                TALENT SCOUTS MARKETPLACE
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                Discover mandates
              </h1>
              <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
                Join high-conviction roles, check candidate fit, and earn verified referral bounties.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {joinedInView > 0 && (
                <span className="inline-flex h-9 items-center rounded-lg border border-teal-200 bg-teal-50 px-3.5 text-xs font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300">
                  {joinedInView} joined in view
                </span>
              )}
              <div className="relative flex items-center">
                <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500" />
                <select
                  aria-label="Sort mandates"
                  value={sortOption}
                  onChange={(e) => {
                    setSortOption(e.target.value as SortOption);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs font-semibold text-slate-800 transition-colors focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="newest">Sort: Newest first</option>
                  <option value="highest_bounty">Sort: Highest bounty</option>
                  <option value="highest_ctc">Sort: Highest salary</option>
                </select>
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative max-w-2xl">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by job title, company, or skill..."
              aria-label="Search mandates by job title, company, or skill"
              className="h-10 rounded-xl border-slate-200 bg-slate-50 pl-10 text-sm focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-900"
            />
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        <div className="flex items-center justify-between lg:hidden">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowFilters((v) => !v)}
            className="gap-2"
          >
            <SlidersHorizontal className="h-4 w-4" />
            {showFilters ? "Hide Filters" : "Show Filters"}
          </Button>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Sidebar filters */}
        <aside className={cn("w-full shrink-0 space-y-6 lg:w-64", showFilters ? "block" : "hidden lg:block")}>
          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Filters</h2>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400"
                >
                  Reset
                </button>
              )}
            </div>

            {/* Work model pills */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Work Mode
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setWorkModel("")}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    workModel === ""
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300",
                  )}
                >
                  All
                </button>
                {WORK_MODELS.map((wm) => (
                  <button
                    key={wm}
                    type="button"
                    onClick={() => setWorkModel(wm === workModel ? "" : wm)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                      workModel === wm
                        ? "border-teal-700 bg-teal-700 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300",
                    )}
                  >
                    {wm}
                  </button>
                ))}
              </div>
            </div>

            {/* Min reward */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Min. Bounty (₹)
              </p>
              <Input
                type="number"
                placeholder="e.g. 50000"
                value={minReward}
                onChange={(e) => setMinReward(e.target.value)}
                className="text-sm"
              />
            </div>

            {/* Location */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Location
              </p>
              <Input
                placeholder="e.g. Bangalore"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="text-sm"
              />
            </div>

            {/* Department */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Department
              </p>
              <DepartmentCombobox
                value={department}
                onChange={(next) => setDepartment(next)}
                options={MANDATE_FILTER_DEPARTMENTS}
                placeholder="Any department"
                className="text-sm"
              />
            </div>

            {/* Industry */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Industry
              </p>
              <Input
                placeholder="e.g. FinTech"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="text-sm"
              />
            </div>

            {/* Skills */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Skills
              </p>
              <SkillComboboxInput
                values={selectedSkills}
                onChange={(next) => {
                  setSelectedSkills(next);
                  setPage(1);
                }}
                accent="emerald"
                showChips={false}
                showAddButton={false}
                compact
                placeholder="Search any skill to filter..."
                ariaLabel="Filter mandates by skill"
                className="mb-2"
              />
              <div className="flex flex-wrap gap-1.5">
                {SKILLS_SUGGESTIONS.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => toggleSkill(skill)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-all",
                      selectedSkills.includes(skill)
                        ? "border-emerald-700 bg-emerald-700 font-semibold text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-teal-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400",
                    )}
                  >
                    {skill}
                  </button>
                ))}
                {selectedSkills
                  .filter(
                    (skill) =>
                      !SKILLS_SUGGESTIONS.some((s) => s.toLowerCase() === skill.toLowerCase()),
                  )
                  .map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => toggleSkill(skill)}
                      className="rounded-full border border-emerald-700 bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white transition-all"
                    >
                      {skill} ×
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Main content */}
        <div className="min-w-0 flex-1 space-y-5">
          {/* Result count */}
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
              {loading ? "Loading mandates..." : `${total} mandate${total !== 1 ? "s" : ""} found`}
            </p>
          </div>

          {error && (
            <ErrorBanner
              message={error}
              onRetry={() => fetchMandates(true)}
              onResetFilters={clearAllFilters}
            />
          )}

          {/* Screen Reader Live Status Announcement */}
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {loading
              ? "Loading active mandate opportunities..."
              : mandates.length === 0
              ? "No job mandates match your filters."
              : `Found ${mandates.length} mandate ${mandates.length === 1 ? "opportunity" : "opportunities"}`}
          </div>

          {loading && mandates.length === 0 ? (
            <CardGridSkeleton count={6} columns={2} />
          ) : mandates.length === 0 ? (
            <MarketplaceEmptyState
              preset="search"
              title="No Mandates Match Your Search"
              description="Try adjusting your keywords, work model, or bounty filters to discover active opportunities."
              secondaryAction={{
                label: "Clear all filters",
                onClick: clearAllFilters,
              }}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {mandates.map((mandate) => (
                  <MandateCard
                    key={mandate.id}
                    {...mandate}
                    recruiterCount={mandate._count?.participations}
                    viewAs="recruiter"
                    isJoined={mandate.isJoined}
                    isApplied={appliedMandateIds.has(mandate.id)}
                    onJoin={handleJoin}
                    onApply={(id) => router.push(`/recruiter/mandates/${id}`)}
                    onClick={(id) => router.push(`/recruiter/mandates/${id}`)}
                  />
                ))}
              </div>

              {/* Load more */}
              {mandates.length < total && (
                <div className="pt-4 text-center">
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={() => setPage((p) => p + 1)}
                    disabled={loading}
                  >
                    {loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                    Load more mandates
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
