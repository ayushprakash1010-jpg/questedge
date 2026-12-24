"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  searchExternalJobs,
  getRecommendedExternalJobs,
  getSavedExternalJobs,
  toggleExternalJobSave,
  recordExternalJobClick,
  getExternalJobById,
  ExternalJob,
  ExternalJobSearchParams,
} from "@/lib/external-jobs-api";
import { ExternalJobCard } from "@/components/external-jobs/ExternalJobCard";
import { ExternalJobDetail } from "@/components/external-jobs/ExternalJobDetail";
import { ExternalJobFilters } from "@/components/external-jobs/ExternalJobFilters";
import { ExternalJobSkeletonGrid } from "@/components/external-jobs/ExternalJobSkeleton";
import { ExternalJobHistory } from "@/components/external-jobs/ExternalJobHistory";
import { LoadError } from "@/components/external-jobs/LoadError";
import {
  Loader2,
  Globe,
  Sparkles,
  Bookmark,
  History,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  Search,
  RefreshCw,
  FileText,
} from "lucide-react";
import { useSearchParams, useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";

type ViewMode = "browse" | "recommended" | "saved" | "history";

interface CachedTabResult {
  jobs: ExternalJob[];
  total: number;
  totalPages: number;
}

const PORTAL_THEMES = {
  recruiter: {
    basePath: "/recruiter/external-jobs",
    profilePath: "/recruiter/profile",
    eyebrow: "TALENT SCOUTS MARKETPLACE",
    eyebrowColor: "text-teal-700 dark:text-teal-400",
    tabActive:
      "border-teal-700 bg-teal-700 text-white shadow-2xs",
    tabHover:
      "hover:border-teal-300 hover:text-teal-700 dark:hover:text-teal-300",
    recActive:
      "border-purple-600 bg-purple-600 text-white shadow-2xs",
    accentIcon: "text-teal-700 dark:text-teal-400",
    syncBtn:
      "border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800",
    ctaBtn:
      "from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 shadow-emerald-200",
    emptyIconFrame: "bg-teal-100 dark:bg-teal-900/40",
    emptyCardBg: "from-teal-50 to-emerald-50 border-teal-100 dark:from-teal-950/30 dark:to-emerald-950/30 dark:border-teal-900/60",
    recommendedSubtitle:
      "Ranked by how well each job fits the skills and experience on your profile.",
    savedSubtitle: "Roles you have bookmarked across top company ATS boards.",
    historySubtitle: "Track external jobs you've explored and applied to.",
    browseSubtitle:
      "Discover jobs from Greenhouse, Lever, Ashby, Jobicy, Remotive, Remote OK & more — live in one place.",
    savedEmptyDescription:
      "Explore the market and bookmark positions you're interested in.",
    applyToast:
      "Opening job application page in new tab. Tracked in your Activity!",
  },
  candidate: {
    basePath: "/candidate/external-jobs",
    profilePath: "/candidate/profile",
    eyebrow: "CANDIDATE MARKETPLACE",
    eyebrowColor: "text-emerald-700 dark:text-emerald-400",
    tabActive:
      "border-emerald-700 bg-emerald-700 text-white shadow-2xs",
    tabHover:
      "hover:border-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300",
    recActive:
      "border-purple-600 bg-purple-600 text-white shadow-2xs",
    accentIcon: "text-emerald-700 dark:text-emerald-400",
    syncBtn:
      "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800",
    ctaBtn:
      "from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-200",
    emptyIconFrame: "bg-emerald-100 dark:bg-emerald-900/40",
    emptyCardBg: "from-emerald-50 to-teal-50 border-emerald-100 dark:border-emerald-900/60",
    recommendedSubtitle:
      "Ranked by how well each job fits your skills, experience, and preferences.",
    savedSubtitle: "Jobs you've bookmarked across the market.",
    historySubtitle:
      "Track the external jobs you've visited and applied to.",
    browseSubtitle:
      "Discover jobs from Greenhouse, Lever, Ashby, Jobicy, Remotive, Remote OK & more — aggregated in one place.",
    savedEmptyDescription:
      "Explore the market and bookmark jobs you want to revisit.",
    applyToast:
      "Redirecting to application page. Tracked in your Activity tab!",
  },
} as const;

const TOKEN_CACHE_TTL_MS = 3 * 60 * 1000;

export function ExternalJobsWorkspace({
  portal,
}: {
  portal: "recruiter" | "candidate";
}) {
  const theme = PORTAL_THEMES[portal];
  const searchParams = useSearchParams();
  const router = useRouter();

  const tabParam = searchParams.get("tab");
  const initialTab: ViewMode =
    tabParam === "recommended"
      ? "recommended"
      : tabParam === "saved"
      ? "saved"
      : tabParam === "history"
      ? "history"
      : "browse";

  const [viewMode, setViewMode] = useState<ViewMode>(initialTab);
  const [jobs, setJobs] = useState<ExternalJob[]>([]);
  const [loading, setLoading] = useState(initialTab !== "history");
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  // Bookmarks changed on this page. They win over lists that were loaded earlier.
  const [savedChanges, setSavedChanges] = useState<Record<string, boolean>>({});
  const [sortBy, setSortBy] = useState<string>("");

  const [filters, setFilters] = useState({
    scope: "",
    location: "",
    workplaceType: "",
    experienceLevel: "",
    employmentType: "",
    sourceName: "",
    postedWithin: "",
  });

  const [selectedJob, setSelectedJob] = useState<ExternalJob | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Client token, tab cache, and deduped recommendation prefetcher for 0ms tab switching
  const tokenCacheRef = useRef<{ token: string; expiresAt: number } | null>(null);
  const tokenPromiseRef = useRef<Promise<string> | null>(null);
  const recommendedCacheRef = useRef<CachedTabResult | null>(null);
  const recommendedPromiseRef = useRef<Promise<CachedTabResult> | null>(null);
  const defaultBrowseCacheRef = useRef<CachedTabResult | null>(null);
  const activeFetchSeqRef = useRef(0);
  const prefetchedOnceRef = useRef(false);
  const prevTabParamRef = useRef<string | null>(tabParam);

  useEffect(() => {
    if (prevTabParamRef.current === tabParam) return;
    prevTabParamRef.current = tabParam;
    const nextTab: ViewMode =
      tabParam === "recommended"
        ? "recommended"
        : tabParam === "saved"
        ? "saved"
        : tabParam === "history"
        ? "history"
        : "browse";
    setViewMode(nextTab);
  }, [tabParam]);

  const getToken = useCallback(async (): Promise<string> => {
    const cached = tokenCacheRef.current;
    if (cached && cached.expiresAt > Date.now()) {
      return cached.token;
    }
    if (tokenPromiseRef.current) {
      return tokenPromiseRef.current;
    }
    const promise = fetch("/api/auth/token")
      .then((res) => res.json())
      .then((data) => {
        const token = data.accessToken as string;
        // A failed answer has no token. Keeping it would make every retry fail as well.
        if (token) {
          tokenCacheRef.current = {
            token,
            expiresAt: Date.now() + TOKEN_CACHE_TTL_MS,
          };
        }
        return token;
      })
      .finally(() => {
        tokenPromiseRef.current = null;
      });
    tokenPromiseRef.current = promise;
    return promise;
  }, []);

  const loadRecommended = useCallback(
    async (forceRefresh = false): Promise<CachedTabResult> => {
      if (!forceRefresh && recommendedCacheRef.current) {
        return recommendedCacheRef.current;
      }
      if (!forceRefresh && recommendedPromiseRef.current) {
        return recommendedPromiseRef.current;
      }
      const promise = (async () => {
        const token = await getToken();
        const result = await getRecommendedExternalJobs(token);
        const list = result.jobs || [];
        const entry: CachedTabResult = {
          jobs: list,
          total: list.length,
          totalPages: 1,
        };
        recommendedCacheRef.current = entry;
        return entry;
      })().finally(() => {
        recommendedPromiseRef.current = null;
      });
      recommendedPromiseRef.current = promise;
      return promise;
    },
    [getToken],
  );

  const isDefaultBrowseQuery =
    viewMode === "browse" &&
    page === 1 &&
    !search.trim() &&
    !sortBy &&
    Object.values(filters).every((v) => v === "");

  const fetchJobs = useCallback(async () => {
    if (viewMode === "history") return;
    const seq = ++activeFetchSeqRef.current;
    setLoadFailed(false);

    if (viewMode === "recommended" && recommendedCacheRef.current) {
      const cached = recommendedCacheRef.current;
      setJobs(cached.jobs);
      setTotal(cached.total);
      setTotalPages(cached.totalPages);
      setLoading(false);
      return;
    }

    if (isDefaultBrowseQuery && defaultBrowseCacheRef.current) {
      const cached = defaultBrowseCacheRef.current;
      setJobs(cached.jobs);
      setTotal(cached.total);
      setTotalPages(cached.totalPages);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      if (viewMode === "recommended") {
        const recResult = await loadRecommended();
        if (seq !== activeFetchSeqRef.current) return;
        setJobs(recResult.jobs);
        setTotal(recResult.total);
        setTotalPages(recResult.totalPages);
      } else if (viewMode === "saved") {
        const token = await getToken();
        const result = await getSavedExternalJobs(token, page);
        if (seq !== activeFetchSeqRef.current) return;
        setJobs(result.savedJobs || []);
        setTotal(result.pagination?.total || 0);
        setTotalPages(result.pagination?.totalPages || 1);
      } else {
        const token = await getToken();
        const params: ExternalJobSearchParams = {
          page,
          limit: 15,
          search: search || undefined,
          sortBy: sortBy || (search.trim() ? "relevance" : undefined),
          ...Object.fromEntries(
            Object.entries(filters).filter(([, v]) => v !== ""),
          ),
        };
        const result = await searchExternalJobs(token, params);
        if (seq !== activeFetchSeqRef.current) return;
        const entry: CachedTabResult = {
          jobs: result.jobs || [],
          total: result.pagination?.total || 0,
          totalPages: result.pagination?.totalPages || 1,
        };
        if (isDefaultBrowseQuery) {
          defaultBrowseCacheRef.current = entry;
        }
        setJobs(entry.jobs);
        setTotal(entry.total);
        setTotalPages(entry.totalPages);

        // Warm "For You" quietly in the background once Explore Market renders
        if (!prefetchedOnceRef.current && !recommendedCacheRef.current) {
          prefetchedOnceRef.current = true;
          void loadRecommended().catch(() => {});
        }
      }
    } catch (err: any) {
      if (seq !== activeFetchSeqRef.current) return;
      console.error("Failed to fetch external jobs:", err);
      // The old cards belong to another page or search, so they must not stay on screen.
      setJobs([]);
      setTotal(0);
      setTotalPages(1);
      setLoadFailed(true);
    } finally {
      if (seq === activeFetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [
    viewMode,
    page,
    search,
    filters,
    sortBy,
    isDefaultBrowseQuery,
    getToken,
    loadRecommended,
  ]);

  useEffect(() => {
    if (viewMode === "browse" && search.trim().length > 0) {
      const timer = setTimeout(() => {
        void fetchJobs();
      }, 300);
      return () => clearTimeout(timer);
    }
    void fetchJobs();
  }, [fetchJobs, viewMode, search]);

  const handleTabChange = (tab: ViewMode) => {
    if (tab === viewMode) return;
    setLoadFailed(false);

    if (tab === "recommended" && recommendedCacheRef.current) {
      const cached = recommendedCacheRef.current;
      setJobs(cached.jobs);
      setTotal(cached.total);
      setTotalPages(cached.totalPages);
      setLoading(false);
    } else if (tab === "browse" && defaultBrowseCacheRef.current) {
      const cached = defaultBrowseCacheRef.current;
      setJobs(cached.jobs);
      setTotal(cached.total);
      setTotalPages(cached.totalPages);
      setLoading(false);
    } else {
      // Clear previous tab's cards right away so a clean skeleton appears instead of stale cards
      setJobs([]);
      setTotal(0);
      setLoading(tab !== "history");
    }

    setViewMode(tab);
    setPage(1);
    setSearch("");
    prevTabParamRef.current = tab === "browse" ? null : tab;
    router.replace(
      `${theme.basePath}${tab !== "browse" ? `?tab=${tab}` : ""}`,
      { scroll: false },
    );
  };

  const handleFilterChange = (key: string, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const handleClearFilters = () => {
    setFilters({
      scope: "",
      location: "",
      workplaceType: "",
      experienceLevel: "",
      employmentType: "",
      sourceName: "",
      postedWithin: "",
    });
    setPage(1);
  };

  const handleSave = async (jobId: string) => {
    try {
      const token = await getToken();
      const { saved } = await toggleExternalJobSave(token, jobId);
      setSavedChanges((prev) => ({ ...prev, [jobId]: saved }));
      if (saved) {
        toast.success("Job saved!");
      } else {
        if (viewMode === "saved") {
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
        }
        toast.success("Job removed from saved.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to save job.");
    }
  };

  const handleCardClick = async (job: ExternalJob) => {
    setSelectedJob(job);
    setDetailOpen(true);
    try {
      const token = await getToken();
      const fullJob = await getExternalJobById(token, job.id);
      setSelectedJob(fullJob);
    } catch {
      // Keep partial data if full fetch fails
    }
  };

  const handleApply = async (job: ExternalJob) => {
    if (!job.applyUrl) {
      toast.error("No application URL available for this job.");
      return;
    }
    window.open(job.applyUrl, "_blank", "noopener,noreferrer");
    toast.success(theme.applyToast);

    try {
      const token = await getToken();
      await recordExternalJobClick(token, job.id);
    } catch (err) {
      console.warn("Click tracking notice:", err);
    }
  };

  const handleRefreshListings = () => {
    defaultBrowseCacheRef.current = null;
    recommendedCacheRef.current = null;
    void fetchJobs();
  };

  const isJobSaved = (job: ExternalJob) =>
    savedChanges[job.id] ?? (viewMode === "saved" || Boolean(job.isSaved));

  const hasActiveSearchOrFilters =
    search.trim().length > 0 ||
    sortBy !== "" ||
    Object.values(filters).some((v) => v !== "");

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* Light Evergreen Editorial Header */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto max-w-7xl space-y-5 px-6 py-7">
          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleTabChange("browse")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "browse"
                  ? theme.tabActive
                  : `border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${theme.tabHover}`
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Explore Market
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("recommended")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "recommended"
                  ? theme.recActive
                  : "border-slate-200 bg-white text-slate-600 hover:border-purple-300 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-purple-300"
              }`}
            >
              <Sparkles
                className={`h-3.5 w-3.5 ${
                  viewMode === "recommended"
                    ? "text-white"
                    : "text-purple-600 dark:text-purple-400"
                }`}
              />
              For You
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("saved")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "saved"
                  ? theme.tabActive
                  : `border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${theme.tabHover}`
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              Saved
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("history")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "history"
                  ? theme.tabActive
                  : `border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${theme.tabHover}`
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Activity
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="space-y-1">
              <div
                className={`font-mono text-[11px] font-bold uppercase tracking-wider ${theme.eyebrowColor}`}
              >
                {theme.eyebrow}
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                {viewMode === "recommended"
                  ? portal === "recruiter"
                    ? "Jobs Matched to Your Profile"
                    : "Jobs Matched for You"
                  : viewMode === "saved"
                  ? "Your Saved Jobs"
                  : viewMode === "history"
                  ? "Application Activity"
                  : portal === "recruiter"
                  ? "Explore the Global Job Market"
                  : "Explore the Job Market"}
              </h1>
              <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
                {viewMode === "recommended"
                  ? theme.recommendedSubtitle
                  : viewMode === "saved"
                  ? theme.savedSubtitle
                  : viewMode === "history"
                  ? theme.historySubtitle
                  : theme.browseSubtitle}
              </p>
            </div>

            {viewMode === "browse" && (
              <div className="flex items-center gap-3">
                {!loading && !loadFailed && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    <TrendingUp className={`h-3.5 w-3.5 ${theme.accentIcon}`} />
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {total.toLocaleString("en-US")}
                    </span>
                    <span>jobs found</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleRefreshListings}
                  disabled={loading}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer ${theme.syncBtn}`}
                  title="Refresh aggregated job listings"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                  />
                  {loading ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-6 py-6">
        {viewMode === "browse" && (
          <div className="mb-6">
            <ExternalJobFilters
              search={search}
              onSearchChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              filters={filters}
              onFilterChange={handleFilterChange}
              onClearAll={() => {
                handleClearFilters();
                setSortBy("");
              }}
              sortBy={sortBy}
              onSortChange={(v) => {
                setSortBy(v);
                setPage(1);
              }}
            />
          </div>
        )}

        {viewMode === "history" ? (
          <ExternalJobHistory getToken={getToken} />
        ) : loading && jobs.length === 0 ? (
          <div className="py-4">
            <ExternalJobSkeletonGrid count={6} />
          </div>
        ) : loadFailed ? (
          <LoadError what="the jobs" onRetry={() => void fetchJobs()} />
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="relative mb-6">
              <div
                className={`absolute inset-0 rounded-3xl rotate-6 scale-105 opacity-40 ${theme.emptyIconFrame}`}
              />
              <div
                className={`relative w-24 h-24 bg-gradient-to-br rounded-3xl flex items-center justify-center border shadow-inner ${theme.emptyCardBg}`}
              >
                {viewMode === "recommended" ? (
                  <Sparkles className="h-10 w-10 text-purple-500 dark:text-purple-400" />
                ) : viewMode === "saved" ? (
                  <Bookmark className={`h-10 w-10 ${theme.accentIcon}`} />
                ) : (
                  <Search className={`h-10 w-10 ${theme.accentIcon}`} />
                )}
              </div>
            </div>
            <h3 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">
              {viewMode === "recommended"
                ? "Add your resume to see your matches"
                : viewMode === "saved"
                ? "No saved jobs"
                : "No jobs found"}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mb-6">
              {viewMode === "recommended"
                ? "We compare the skills and experience on your profile with every open job. Your profile does not have enough to compare yet."
                : viewMode === "saved"
                ? theme.savedEmptyDescription
                : filters.scope
                ? "Try adjusting your search query or filters."
                : "Nothing in India or open remote matches. Search worldwide, or adjust your search and filters."}
            </p>
            {viewMode === "browse" ? (
              hasActiveSearchOrFilters ? (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {!filters.scope && (
                    <button
                      onClick={() => handleFilterChange("scope", "worldwide")}
                      className={`inline-flex items-center gap-2 bg-gradient-to-r text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg cursor-pointer ${theme.ctaBtn}`}
                    >
                      <Globe className="h-4 w-4" /> Search Worldwide
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setSearch("");
                      setSortBy("");
                      handleClearFilters();
                    }}
                    className={`inline-flex items-center gap-2 border px-6 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer ${theme.syncBtn}`}
                  >
                    <Search className="h-4 w-4" /> Clear Search & Filters
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleRefreshListings}
                  disabled={loading}
                  className={`inline-flex items-center gap-2 bg-gradient-to-r text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg disabled:opacity-50 cursor-pointer ${theme.ctaBtn}`}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Refreshing Listings...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4" /> Refresh Listings
                    </>
                  )}
                </button>
              )
            ) : viewMode === "recommended" ? (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => router.push(theme.profilePath)}
                  className={`inline-flex items-center gap-2 bg-gradient-to-r text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg cursor-pointer ${theme.ctaBtn}`}
                >
                  <FileText className="h-4 w-4" /> Add Your Resume
                </button>
                <button
                  onClick={() => handleTabChange("browse")}
                  className={`inline-flex items-center gap-2 border px-6 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer ${theme.syncBtn}`}
                >
                  <Globe className="h-4 w-4" /> Explore Market
                </button>
              </div>
            ) : (
              <button
                onClick={() => handleTabChange("browse")}
                className={`inline-flex items-center gap-2 bg-gradient-to-r text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg cursor-pointer ${theme.ctaBtn}`}
              >
                <Globe className="h-4 w-4" /> Explore Market
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {jobs.map((job) => (
                <ExternalJobCard
                  key={job.id}
                  job={job}
                  isSaved={isJobSaved(job)}
                  onSave={handleSave}
                  onClick={handleCardClick}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  Page <strong>{page}</strong> of{" "}
                  <strong>{totalPages.toLocaleString("en-US")}</strong>
                </span>
                <button
                  onClick={() =>
                    setPage((p) => Math.min(totalPages, p + 1))
                  }
                  disabled={page === totalPages}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Job Detail Slide-over */}
      <ExternalJobDetail
        job={selectedJob}
        isOpen={detailOpen}
        onClose={() => {
          setDetailOpen(false);
          setSelectedJob(null);
        }}
        onSave={handleSave}
        onApply={handleApply}
        isSaved={selectedJob ? isJobSaved(selectedJob) : false}
      />
    </div>
  );
}
