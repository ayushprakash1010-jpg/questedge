"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  discoverJobs,
  getSavedJobs,
  toggleSaveJob,
  getCandidateRecommendations,
  getMyApplications,
  applyDirectly,
  Mandate,
  MatchEvaluationResult,
} from "@/lib/marketplace-api";
import { MandateCard } from "@/components/marketplace/MandateCard";
import { AiMatchModal } from "@/components/marketplace/ai-match-modal";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";
import {
  Loader2,
  Search,
  TrendingUp,
  Bookmark,
  Briefcase,
  MapPin,
  Sparkles,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "@/components/ui/toaster";
import { Dialog } from "@/components/ui/dialog";
import { getCandidateApplyState } from "@/lib/mandate-utils";

interface EnhancedMandate extends Mandate {
  aiMatchScore?: number;
  aiMatchVerdict?: string;
  matchResult?: MatchEvaluationResult;
}

const TOKEN_CACHE_TTL_MS = 3 * 60 * 1000;

interface CachedMandateTab {
  jobs: EnhancedMandate[];
  total: number;
  totalPages: number;
}

export default function CandidateJobsPage() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const isSavedParam = searchParams.get("saved") === "true";
  const isAiParam = searchParams.get("ai") === "true";
  const qParam = searchParams.get("q") || "";

  const initialMode: "all" | "ai" | "saved" = isSavedParam
    ? "saved"
    : isAiParam
    ? "ai"
    : "all";

  const [viewMode, setViewMode] = useState<"all" | "ai" | "saved">(initialMode);
  const [loadedViewMode, setLoadedViewMode] = useState<"all" | "ai" | "saved" | null>(null);

  const [jobs, setJobs] = useState<EnhancedMandate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(qParam);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Modal State
  const [selectedMandate, setSelectedMandate] = useState<EnhancedMandate | null>(null);
  const [isMatchModalOpen, setIsMatchModalOpen] = useState(false);

  // Direct Apply State
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());
  const [applyModalJob, setApplyModalJob] = useState<EnhancedMandate | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [coverLetter, setCoverLetter] = useState("");

  // Request deduping, tab cache & stale-response guard
  const tokenCacheRef = useRef<{ token: string; expiresAt: number } | null>(null);
  const tokenPromiseRef = useRef<Promise<string> | null>(null);
  const appsLoadedRef = useRef(false);
  const activeFetchSeqRef = useRef(0);
  const savedIdsRef = useRef<Set<string>>(new Set());
  const defaultAllCacheRef = useRef<CachedMandateTab | null>(null);
  const aiCacheRef = useRef<CachedMandateTab | null>(null);
  const savedCacheRef = useRef<CachedMandateTab | null>(null);
  const prevTabQueryRef = useRef({ isSaved: isSavedParam, isAi: isAiParam });

  const getAccessToken = useCallback(async (): Promise<string> => {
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

  const applySavedFlags = useCallback(
    (list: EnhancedMandate[], forceSaved?: boolean): EnhancedMandate[] =>
      list.map((j) => ({
        ...j,
        isSaved: forceSaved ?? (j.isSaved || savedIdsRef.current.has(j.id)),
      })),
    [],
  );

  const getWarmCache = useCallback(
    (mode: "all" | "ai" | "saved", searchQuery: string, pageNum: number): CachedMandateTab | null => {
      if (mode === "ai") return aiCacheRef.current;
      if (mode === "saved") return savedCacheRef.current;
      if (mode === "all" && pageNum === 1 && !searchQuery.trim()) {
        return defaultAllCacheRef.current;
      }
      return null;
    },
    [],
  );

  const switchViewMode = useCallback(
    (nextMode: "all" | "ai" | "saved", updateRoute = true) => {
      if (nextMode === viewMode) return;
      const cached = getWarmCache(nextMode, search, 1);
      if (cached) {
        setJobs(applySavedFlags(cached.jobs, nextMode === "saved" ? true : undefined));
        setTotal(cached.total);
        setTotalPages(cached.totalPages);
        setLoadedViewMode(nextMode);
        setLoading(false);
      } else {
        // Clear previous tab cards immediately so stale jobs never flash while AI matches load
        setJobs([]);
        setTotal(0);
        setTotalPages(1);
        setLoadedViewMode(null);
        setLoading(true);
      }

      setPage(1);
      setViewMode(nextMode);
      prevTabQueryRef.current = {
        isSaved: nextMode === "saved",
        isAi: nextMode === "ai",
      };
      if (updateRoute) {
        const target =
          nextMode === "ai"
            ? "/candidate/jobs?ai=true"
            : nextMode === "saved"
            ? "/candidate/jobs?saved=true"
            : "/candidate/jobs";
        router.replace(target, { scroll: false });
      }
    },
    [viewMode, getWarmCache, search, applySavedFlags, router],
  );

  useEffect(() => {
    const prev = prevTabQueryRef.current;
    if (prev.isSaved === isSavedParam && prev.isAi === isAiParam) return;
    prevTabQueryRef.current = { isSaved: isSavedParam, isAi: isAiParam };
    const nextMode: "all" | "ai" | "saved" = isSavedParam
      ? "saved"
      : isAiParam
      ? "ai"
      : "all";
    switchViewMode(nextMode, false);
  }, [isSavedParam, isAiParam, switchViewMode]);

  useEffect(() => {
    if (qParam) {
      setViewMode("all");
      setSearch(qParam);
      setPage(1);
    }
  }, [qParam]);

  const fetchJobs = useCallback(async () => {
    const seq = ++activeFetchSeqRef.current;
    const warm = getWarmCache(viewMode, search, page);
    if (warm) {
      setJobs(applySavedFlags(warm.jobs, viewMode === "saved" ? true : undefined));
      setTotal(warm.total);
      setTotalPages(warm.totalPages);
      setLoadedViewMode(viewMode);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const accessToken = await getAccessToken();
      if (seq !== activeFetchSeqRef.current) return;

      // Fetch user's existing applications/referrals once on initial load to mark "Applied ✓"
      if (!appsLoadedRef.current) {
        appsLoadedRef.current = true;
        getMyApplications(accessToken)
          .then((appsData) => {
            const ids = new Set<string>();
            (appsData?.applications || []).forEach((a: any) => {
              if (a.status === "WITHDRAWN") return;
              if (a.mandateId) ids.add(a.mandateId);
              if (a.mandate?.id) ids.add(a.mandate.id);
            });
            (appsData?.referrals || []).forEach((r: any) => {
              if (
                r.status === "CANDIDATE_DECLINED" ||
                r.status === "WITHDRAWN" ||
                r.status === "EXPIRED"
              )
                return;
              if (r.mandateId) ids.add(r.mandateId);
              if (r.mandate?.id) ids.add(r.mandate.id);
            });
            setAppliedJobIds(ids);
          })
          .catch(() => {
            appsLoadedRef.current = false;
          });
      }

      if (viewMode === "saved") {
        const savedRaw = await getSavedJobs(accessToken);
        if (seq !== activeFetchSeqRef.current) return;
        const mandates = savedRaw.map((s: any) => ({
          ...s.mandate,
          isSaved: true,
        }));
        const nextIds = new Set<string>(mandates.map((m: any) => m.id));
        savedIdsRef.current = nextIds;
        const entry: CachedMandateTab = {
          jobs: mandates,
          total: mandates.length,
          totalPages: 1,
        };
        savedCacheRef.current = entry;
        setJobs(entry.jobs);
        setTotal(entry.total);
        setTotalPages(entry.totalPages);
        setLoadedViewMode("saved");
      } else if (viewMode === "ai") {
        const recommendations = await getCandidateRecommendations(accessToken, 15);
        if (seq !== activeFetchSeqRef.current) return;
        const mapped: EnhancedMandate[] = recommendations
          .filter((item) => item?.mandate && item?.match)
          .map((item) => ({
            ...item.mandate,
            status: ((item.mandate as any).status as any) || "ACTIVE",
            organization: item.mandate.organization || { id: "", name: "Company" },
            isSaved: savedIdsRef.current.has(item.mandate.id),
            aiMatchScore: item.match.matchScore,
            aiMatchVerdict: item.match.verdict,
            matchResult: item.match,
          }));
        const entry: CachedMandateTab = {
          jobs: mapped,
          total: mapped.length,
          totalPages: 1,
        };
        aiCacheRef.current = entry;
        setJobs(entry.jobs);
        setTotal(entry.total);
        setTotalPages(entry.totalPages);
        setLoadedViewMode("ai");
      } else {
        const result = await discoverJobs(accessToken, {
          q: search || undefined,
          page,
          limit: 12,
        });
        if (seq !== activeFetchSeqRef.current) return;
        result.data.forEach((m) => {
          if (m.isSaved) savedIdsRef.current.add(m.id);
        });
        const entry: CachedMandateTab = {
          jobs: result.data,
          total: result.meta.total,
          totalPages: result.meta.totalPages || 1,
        };
        if (page === 1 && !search.trim()) {
          defaultAllCacheRef.current = entry;
        }
        setJobs(entry.jobs);
        setTotal(entry.total);
        setTotalPages(entry.totalPages);
        setLoadedViewMode("all");
      }
    } catch (err) {
      if (seq !== activeFetchSeqRef.current) return;
      console.error("Error loading candidate jobs:", err);
      setLoadedViewMode(viewMode);
    } finally {
      if (seq === activeFetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [viewMode, search, page, getWarmCache, applySavedFlags, getAccessToken]);

  useEffect(() => {
    if (viewMode === "saved" || viewMode === "ai") {
      void fetchJobs();
      return;
    }
    if (page === 1 && !search.trim() && defaultAllCacheRef.current) {
      void fetchJobs();
      return;
    }
    const timer = setTimeout(() => {
      void fetchJobs();
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchJobs, viewMode, search, page]);

  const handleSave = async (mandateId: string) => {
    try {
      const accessToken = await getAccessToken();
      const { saved } = await toggleSaveJob(accessToken, mandateId);
      const nextSaved = new Set(savedIdsRef.current);
      if (saved) nextSaved.add(mandateId);
      else nextSaved.delete(mandateId);
      savedIdsRef.current = nextSaved;

      const updateCacheList = (cache: CachedMandateTab | null) => {
        if (!cache) return;
        cache.jobs = cache.jobs.map((j) =>
          j.id === mandateId ? { ...j, isSaved: saved } : j,
        );
      };
      updateCacheList(defaultAllCacheRef.current);
      updateCacheList(aiCacheRef.current);
      if (savedCacheRef.current) {
        if (!saved) {
          savedCacheRef.current.jobs = savedCacheRef.current.jobs.filter(
            (j) => j.id !== mandateId,
          );
          savedCacheRef.current.total = savedCacheRef.current.jobs.length;
        } else {
          // Force fresh fetch next time user opens Saved Jobs so added card metadata is complete
          savedCacheRef.current = null;
        }
      }

      if (viewMode === "saved" && !saved) {
        setJobs((prev) => prev.filter((j) => j.id !== mandateId));
      } else {
        setJobs((prev) =>
          prev.map((j) => (j.id === mandateId ? { ...j, isSaved: saved } : j)),
        );
      }
      setSelectedMandate((prev) =>
        prev?.id === mandateId ? { ...prev, isSaved: saved } : prev,
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleCardClick = (job: EnhancedMandate) => {
    setSelectedMandate(job);
    setIsMatchModalOpen(true);
  };

  const handleOpenApply = (job: EnhancedMandate) => {
    const state = getCandidateApplyState({
      status: job.status,
      applicationDeadline: job.applicationDeadline,
      acceptsDirectApply: job.acceptsDirectApply,
      isApplied: appliedJobIds.has(job.id),
    });
    if (state.disabled) {
      if (state.title) toast.error(state.title);
      return;
    }
    setApplyModalJob(job);
    setCoverLetter("");
  };

  const handleSubmitApply = async () => {
    if (!applyModalJob) return;
    setIsApplying(true);
    try {
      const accessToken = await getAccessToken();
      await applyDirectly(applyModalJob.id, accessToken, coverLetter);
      setAppliedJobIds((prev) => new Set(prev).add(applyModalJob.id));
      toast.success(
        `Application submitted to ${applyModalJob.organization?.name || "the company"}! Track status in My Applications.`,
      );
      setApplyModalJob(null);
      setIsMatchModalOpen(false);
    } catch (err: any) {
      toast.error(
        err?.message || "Failed to submit application. Please try again.",
      );
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* Light Evergreen Editorial Header */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto max-w-7xl space-y-5 px-6 py-7">
          {/* Tab Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => switchViewMode("all")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "all"
                  ? "border-emerald-700 bg-emerald-700 text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-emerald-300"
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Browse All Jobs
            </button>

            <button
              type="button"
              onClick={() => switchViewMode("ai")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "ai"
                  ? "border-purple-600 bg-purple-600 text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-purple-300 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-purple-300"
              }`}
            >
              <Sparkles className={`h-3.5 w-3.5 ${viewMode === "ai" ? "text-white" : "text-purple-600 dark:text-purple-400"}`} />
              AI Recommended
            </button>

            <button
              type="button"
              onClick={() => switchViewMode("saved")}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === "saved"
                  ? "border-emerald-700 bg-emerald-700 text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-emerald-300"
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              Saved Jobs
              {viewMode === "saved" && loadedViewMode === "saved" && jobs.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    viewMode === "saved"
                      ? "bg-white/20 text-white"
                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  }`}
                >
                  {jobs.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="space-y-1">
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                {viewMode === "ai"
                  ? "AI-RANKED DISCOVERY"
                  : viewMode === "saved"
                    ? "SAVED ROLES"
                    : "CANDIDATE MARKETPLACE"}
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                {viewMode === "saved"
                  ? "Your Saved Jobs"
                  : viewMode === "ai"
                    ? "AI Smart Matches for You"
                    : "Discover Opportunities"}
              </h1>
              <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
                {viewMode === "saved"
                  ? "Jobs you've bookmarked to revisit later. Open any card to inspect company details and AI competency fit."
                  : viewMode === "ai"
                  ? "Ranked in real time by QuestEdge AI based on your skills, experience, CTC expectations, and notice period. Open any card for company info and match breakdown."
                  : "Browse top opportunities across verified companies. Open any job card to view company details, requirements, and your instant AI match score."}
              </p>
            </div>

            {viewMode === "all" && (
              <div className="w-full md:w-[380px] lg:w-[420px]">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search jobs by title or skill..."
                    aria-label="Search jobs by title or skill"
                    className="h-10 rounded-xl border-slate-200 bg-slate-50 pl-10 text-sm focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-900"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        {loadedViewMode !== viewMode || (loading && jobs.length === 0) ? (
          <div className="space-y-6">
            <div className="flex items-center justify-center gap-2.5 text-sm font-medium text-slate-600 dark:text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              <span>
                {viewMode === "ai"
                  ? "Evaluating matching opportunities with QuestEdge AI..."
                  : viewMode === "saved"
                  ? "Loading your saved jobs..."
                  : "Searching for the best opportunities..."}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 animate-pulse"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-5 w-16 rounded-full bg-slate-200 dark:bg-slate-800" />
                  </div>
                  <div className="space-y-2">
                    <div className="h-5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3.5 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-3 w-1/3 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                  <div className="flex gap-1.5">
                    <div className="h-5 w-16 rounded-md bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-5 w-20 rounded-md bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
                    <div className="h-7 w-16 rounded-md bg-slate-100 dark:bg-slate-800/70" />
                    <div className="h-7 w-20 rounded-md bg-slate-200 dark:bg-slate-800" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : loadedViewMode === viewMode && jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="relative mb-6">
              <div className="absolute inset-0 bg-emerald-100 dark:bg-emerald-900/40 rounded-3xl rotate-6 scale-105 opacity-40" />
              <div className="absolute inset-0 bg-teal-50 dark:bg-teal-950/40 rounded-3xl -rotate-3 scale-102 opacity-60" />
              <div className="relative w-24 h-24 bg-gradient-to-br from-emerald-50 dark:from-emerald-950/40 to-teal-50 dark:to-teal-950/30 rounded-3xl flex items-center justify-center border border-emerald-100 dark:border-emerald-900/60 shadow-inner">
                {viewMode === "saved" ? (
                  <Bookmark className="h-10 w-10 text-emerald-400" />
                ) : viewMode === "ai" ? (
                  <Sparkles className="h-10 w-10 text-purple-500 dark:text-purple-400" />
                ) : (
                  <Briefcase className="h-10 w-10 text-emerald-400" />
                )}
              </div>
            </div>
            <h3 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">
              {viewMode === "saved"
                ? "No saved jobs yet"
                : viewMode === "ai"
                ? "No AI recommendations yet"
                : "No jobs found"}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 max-w-sm">
              {viewMode === "saved"
                ? "When you find a job you love, click the bookmark icon to save it here for later."
                : viewMode === "ai"
                ? "Complete your profile skills and preferences to unlock personalized AI matching."
                : "Try adjusting your search terms, or check back soon — new opportunities are posted daily."}
            </p>
            <button
              onClick={() => {
                if (viewMode === "ai") router.push("/candidate/profile");
                else {
                  setSearch("");
                  setPage(1);
                  if (viewMode !== "all") switchViewMode("all");
                  else router.replace("/candidate/jobs", { scroll: false });
                }
              }}
              className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white px-6 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg shadow-emerald-200 hover:shadow-emerald-300 hover:-translate-y-0.5"
            >
              {viewMode === "ai" ? (
                <>
                  <Sparkles className="h-4 w-4" /> Update Candidate Profile
                </>
              ) : (
                <>
                  <TrendingUp className="h-4 w-4" /> Browse Open Jobs
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {jobs.map((job) => (
                <MandateCard
                  key={job.id}
                  {...job}
                  viewAs="candidate"
                  isSaved={job.isSaved ?? viewMode === "saved"}
                  isApplied={appliedJobIds.has(job.id)}
                  aiMatchScore={job.aiMatchScore}
                  aiMatchVerdict={job.aiMatchVerdict}
                  onSave={handleSave}
                  onApply={() => handleOpenApply(job)}
                  onClick={() => handleCardClick(job)}
                />
              ))}
            </div>

            {/* Pagination Controls */}
            {viewMode === "all" && totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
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

      {/* AI Match Detail Modal */}
      <AiMatchModal
        isOpen={isMatchModalOpen}
        onClose={() => setIsMatchModalOpen(false)}
        mandate={selectedMandate}
        onSave={handleSave}
        onApply={(id) => {
          const j = jobs.find((x) => x.id === id) || selectedMandate;
          if (j) handleOpenApply(j);
        }}
        isSaved={selectedMandate?.isSaved ?? false}
        isApplied={selectedMandate ? appliedJobIds.has(selectedMandate.id) : false}
        preloadedMatch={selectedMandate?.matchResult ?? null}
      />

      {/* Direct Apply Dialog Modal */}
      {applyModalJob && (
        <Dialog
          aria-labelledby="apply-dialog-title"
          onClose={() => setApplyModalJob(null)}
          closeOnBackdrop={!coverLetter.trim()}
          className="bg-slate-950/60 animate-in fade-in duration-200"
        >
          <div
            className="relative w-full max-w-lg max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800"
          >
            {/* Header */}
            <div className="shrink-0 px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between bg-gradient-to-r from-emerald-50/50 to-white dark:to-slate-900">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700 dark:text-emerald-400 font-bold text-lg shrink-0">
                  {applyModalJob.organization?.name?.[0] || "C"}
                </div>
                <div>
                  <h3 id="apply-dialog-title" className="font-bold text-slate-900 dark:text-slate-100 text-lg leading-tight">
                    Apply to {applyModalJob.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{applyModalJob.organization?.name}</span>
                    {applyModalJob.location && (
                      <>
                        <span>•</span>
                        <span>{applyModalJob.location}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setApplyModalJob(null)}
                className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <OrganizationOverviewCard
                organization={applyModalJob.organization}
                variant="compact"
              />

              <div className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 rounded-xl p-3.5 flex items-start gap-3">
                <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  <strong>Direct ATS Submission:</strong> Your unified profile, verified skills, and resume will be sent directly to the hiring managers at <strong>{applyModalJob.organization?.name || "the company"}</strong>.
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 uppercase tracking-wide">
                  Cover Note / Pitch <span className="font-normal text-slate-400 dark:text-slate-500 lowercase">(optional)</span>
                </label>
                <textarea
                  value={coverLetter}
                  onChange={(e) => setCoverLetter(e.target.value)}
                  placeholder="Share a brief note about why you're a great fit for this position or any relevant projects..."
                  rows={3}
                  className="w-full text-sm rounded-xl border border-slate-200 dark:border-slate-800 p-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent placeholder:text-slate-400 resize-none"
                />
              </div>

              {applyModalJob.mandatorySkills && applyModalJob.mandatorySkills.length > 0 && (
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-medium block mb-1.5">Required Skills:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {applyModalJob.mandatorySkills.slice(0, 6).map((skill: string) => (
                      <span key={skill} className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs rounded-md">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 px-6 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setApplyModalJob(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isApplying}
                onClick={handleSubmitApply}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl shadow-sm hover:shadow transition-all"
              >
                {isApplying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Submitting...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Submit Application
                  </>
                )}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
