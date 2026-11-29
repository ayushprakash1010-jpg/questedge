"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  searchExternalJobs,
  getRecommendedExternalJobs,
  getSavedExternalJobs,
  toggleExternalJobSave,
  recordExternalJobClick,
  getExternalJobById,
  triggerExternalJobsSync,
  getExternalJobsSyncStatus,
  ExternalJob,
  ExternalJobSearchParams,
} from "@/lib/external-jobs-api";
import { ExternalJobCard } from "@/components/external-jobs/ExternalJobCard";
import { ExternalJobDetail } from "@/components/external-jobs/ExternalJobDetail";
import { ExternalJobFilters } from "@/components/external-jobs/ExternalJobFilters";
import { ExternalJobSkeletonGrid } from "@/components/external-jobs/ExternalJobSkeleton";
import { ExternalJobHistory } from "@/components/external-jobs/ExternalJobHistory";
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
    glowPrimary: "from-sky-500/20 via-slate-900 to-slate-900",
    glowLeft: "bg-sky-500/10",
    glowRight: "bg-cyan-500/10",
    tabActive: "bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/30 font-semibold",
    recActive:
      "bg-gradient-to-r from-sky-500/20 to-indigo-500/20 text-sky-300 ring-1 ring-indigo-400/40 font-semibold",
    recSparkle: "text-sky-400",
    recTitleGradient: "from-sky-400 to-indigo-400",
    altTitleGradient: "from-sky-400 to-cyan-400",
    accentIcon: "text-sky-400",
    syncBtn:
      "bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 ring-sky-500/40",
    ctaBtn:
      "from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500 shadow-sky-200",
    emptyIconFrame: "bg-sky-100",
    emptyCardBg: "from-sky-50 to-cyan-50 border-sky-100",
    recommendedSubtitle:
      "AI-ranked opportunities based on your skills, experience, and profile.",
    savedSubtitle: "Roles you have bookmarked across top company ATS boards.",
    historySubtitle: "Track external jobs you've explored and applied to.",
    browseSubtitle:
      "Discover jobs from Greenhouse, Lever, Ashby, Jobicy, Remotive, Careerjet & more — live in one place.",
    savedEmptyDescription:
      "Explore the market and bookmark positions you're interested in.",
    applyToast:
      "Opening job application page in new tab. Tracked in your Activity!",
  },
  candidate: {
    basePath: "/candidate/external-jobs",
    glowPrimary: "from-emerald-500/20 via-slate-900 to-slate-900",
    glowLeft: "bg-emerald-500/10",
    glowRight: "bg-teal-500/8",
    tabActive:
      "bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30 font-semibold",
    recActive:
      "bg-gradient-to-r from-emerald-500/20 to-indigo-500/20 text-emerald-300 ring-1 ring-indigo-400/40 font-semibold",
    recSparkle: "text-emerald-400",
    recTitleGradient: "from-emerald-400 to-indigo-400",
    altTitleGradient: "from-emerald-400 to-teal-300",
    accentIcon: "text-emerald-400",
    syncBtn:
      "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 ring-emerald-500/40",
    ctaBtn:
      "from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-200",
    emptyIconFrame: "bg-emerald-100",
    emptyCardBg: "from-emerald-50 to-teal-50 border-emerald-100",
    recommendedSubtitle:
      "AI-ranked roles based on your skills, experience, and preferences.",
    savedSubtitle: "Jobs you've bookmarked across the market.",
    historySubtitle:
      "Track the external jobs you've visited and applied to.",
    browseSubtitle:
      "Discover jobs from Greenhouse, Lever, Ashby, Jobicy, Remotive, Careerjet & more — aggregated in one place.",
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
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = useState<string>("");

  const [filters, setFilters] = useState({
    location: "",
    workplaceType: "",
    experienceLevel: "",
    employmentType: "",
    sourceName: "",
    postedWithin: "",
  });

  const [selectedJob, setSelectedJob] = useState<ExternalJob | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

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
        tokenCacheRef.current = {
          token,
          expiresAt: Date.now() + TOKEN_CACHE_TTL_MS,
        };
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
        const savedList = result.savedJobs || [];
        setJobs(savedList);
        setTotal(result.pagination?.total || 0);
        setTotalPages(result.pagination?.totalPages || 1);
        setSavedJobIds(new Set(savedList.map((j: ExternalJob) => j.id)));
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

        // Warm "For You AI" quietly in the background once Explore Market renders
        if (!prefetchedOnceRef.current && !recommendedCacheRef.current) {
          prefetchedOnceRef.current = true;
          void loadRecommended().catch(() => {});
        }
      }
    } catch (err: any) {
      if (seq !== activeFetchSeqRef.current) return;
      console.error("Failed to fetch external jobs:", err);
      if (err?.status !== 401) {
        toast.error("Failed to load jobs. Please try again.");
      }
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
      if (saved) {
        setSavedJobIds((prev) => new Set(prev).add(jobId));
        toast.success("Job saved!");
      } else {
        setSavedJobIds((prev) => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
        if (viewMode === "saved") {
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
        }
        toast.success("Job removed from saved.");
      }
    } catch {
      toast.error("Failed to save job.");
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

  const handleTriggerSync = async () => {
    try {
      setSyncing(true);
      toast.info(
        "Connecting to Greenhouse, Lever, Ashby, Remotive, RemoteOK, Careerjet, JSearch... Ingesting live jobs.",
      );
      const token = await getToken();
      await triggerExternalJobsSync(token);

      const maxWaitMs = 3 * 60 * 1000;
      const pollIntervalMs = 3000;
      const startedAt = Date.now();
      let status = await getExternalJobsSyncStatus(await getToken());

      while (
        status.status === "running" &&
        Date.now() - startedAt < maxWaitMs
      ) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
        status = await getExternalJobsSyncStatus(await getToken());
      }

      if (status.status === "completed") {
        recommendedCacheRef.current = null;
        defaultBrowseCacheRef.current = null;
        await fetchJobs();
        toast.success("Market sync completed. Job listings have been refreshed.");
      } else if (status.status === "failed") {
        toast.error("Market sync failed. Please try again later.");
      } else {
        toast.info(
          "Market sync is still running. Refresh the listings in a moment.",
        );
      }
    } catch {
      toast.error("Failed to initiate sync. Please try again.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Hero Banner */}
      <div className="relative overflow-hidden bg-slate-900 px-6 py-10 md:py-14">
        <div
          className={`absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] ${theme.glowPrimary}`}
        />
        <div
          className={`absolute -left-20 -top-20 h-[300px] w-[300px] rounded-full ${theme.glowLeft} blur-[80px]`}
        />
        <div
          className={`absolute right-10 bottom-0 h-[200px] w-[200px] rounded-full ${theme.glowRight} blur-[60px]`}
        />

        <div className="relative mx-auto max-w-7xl">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-2 mb-5">
                <button
                  onClick={() => handleTabChange("browse")}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "browse"
                      ? theme.tabActive
                      : "text-slate-400 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <Globe className="h-4 w-4" />
                  Explore Market
                </button>

                <button
                  onClick={() => handleTabChange("recommended")}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "recommended"
                      ? theme.recActive
                      : "text-slate-400 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <Sparkles className={`h-4 w-4 ${theme.recSparkle}`} />
                  For You
                  <span className="bg-indigo-500/40 text-indigo-200 text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                    AI
                  </span>
                </button>

                <button
                  onClick={() => handleTabChange("saved")}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "saved"
                      ? theme.tabActive
                      : "text-slate-400 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <Bookmark className="h-4 w-4" />
                  Saved
                </button>

                <button
                  onClick={() => handleTabChange("history")}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "history"
                      ? theme.tabActive
                      : "text-slate-400 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <History className="h-4 w-4" />
                  Activity
                </button>
              </div>

              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white mb-2">
                {viewMode === "recommended" ? (
                  <>
                    Jobs{" "}
                    <span
                      className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.recTitleGradient}`}
                    >
                      {portal === "recruiter"
                        ? "Matched to Your Profile"
                        : "Matched for You"}
                    </span>
                  </>
                ) : viewMode === "saved" ? (
                  <>
                    Your{" "}
                    <span
                      className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.altTitleGradient}`}
                    >
                      Saved
                    </span>{" "}
                    Jobs
                  </>
                ) : viewMode === "history" ? (
                  <>
                    Application{" "}
                    <span
                      className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.altTitleGradient}`}
                    >
                      Activity
                    </span>
                  </>
                ) : (
                  <>
                    Explore the{" "}
                    <span
                      className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.altTitleGradient}`}
                    >
                      {portal === "recruiter"
                        ? "Global Job Market"
                        : "Job Market"}
                    </span>
                  </>
                )}
              </h1>
              <p className="text-slate-400 text-sm md:text-base max-w-xl">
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
                {!loading && (
                  <div className="flex items-center gap-1 text-sm text-slate-400">
                    <TrendingUp className={`h-4 w-4 ${theme.accentIcon}`} />
                    <span className="font-semibold text-white">{total}</span>{" "}
                    jobs found
                  </div>
                )}
                <button
                  onClick={handleTriggerSync}
                  disabled={syncing}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ring-1 transition-all disabled:opacity-50 cursor-pointer ${theme.syncBtn}`}
                  title="Fetch fresh jobs from live ATS boards and aggregators"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                  />
                  {syncing ? "Syncing..." : "Sync Market"}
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
                  <Sparkles className="h-10 w-10 text-indigo-400" />
                ) : viewMode === "saved" ? (
                  <Bookmark className={`h-10 w-10 ${theme.accentIcon}`} />
                ) : (
                  <Search className={`h-10 w-10 ${theme.accentIcon}`} />
                )}
              </div>
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">
              {viewMode === "recommended"
                ? "No matches computed yet"
                : viewMode === "saved"
                ? "No saved jobs"
                : "No jobs found"}
            </h3>
            <p className="text-sm text-slate-500 max-w-sm mb-6">
              {viewMode === "recommended"
                ? "Add your resume on your profile to unlock personalized AI matches across the market."
                : viewMode === "saved"
                ? theme.savedEmptyDescription
                : "Try adjusting your search query or filters."}
            </p>
            {viewMode === "browse" ? (
              <button
                onClick={handleTriggerSync}
                disabled={syncing}
                className={`inline-flex items-center gap-2 bg-gradient-to-r text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg disabled:opacity-50 cursor-pointer ${theme.ctaBtn}`}
              >
                {syncing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Ingesting Live
                    Jobs...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" /> Fetch Live Market Jobs
                  </>
                )}
              </button>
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
                  isSaved={savedJobIds.has(job.id) || viewMode === "saved"}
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
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="text-sm text-slate-600">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  onClick={() =>
                    setPage((p) => Math.min(totalPages, p + 1))
                  }
                  disabled={page === totalPages}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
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
        isSaved={selectedJob ? savedJobIds.has(selectedJob.id) : false}
      />
    </div>
  );
}
