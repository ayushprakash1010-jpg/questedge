"use client";

import { useState, useEffect } from "react";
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
import { getCandidateApplyState } from "@/lib/mandate-utils";

interface EnhancedMandate extends Mandate {
  aiMatchScore?: number;
  aiMatchVerdict?: string;
  matchResult?: MatchEvaluationResult;
}

export default function CandidateJobsPage() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const isSavedParam = searchParams.get("saved") === "true";
  const isAiParam = searchParams.get("ai") === "true";
  const qParam = searchParams.get("q") || "";

  const [viewMode, setViewMode] = useState<"all" | "ai" | "saved">(
    isSavedParam ? "saved" : isAiParam ? "ai" : "all",
  );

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

  useEffect(() => {
    if (isSavedParam) setViewMode("saved");
    else if (isAiParam) setViewMode("ai");
    else setViewMode("all");
  }, [isSavedParam, isAiParam]);

  useEffect(() => {
    if (qParam) {
      setViewMode("all");
      setSearch(qParam);
      setPage(1);
    }
  }, [qParam]);

  const fetchJobs = async () => {
    try {
      setLoading(true);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      // Fetch user's existing applications/referrals to mark "Applied ✓"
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
        .catch(() => {});

      if (viewMode === "saved") {
        // Fetch saved jobs
        const savedRaw = await getSavedJobs(accessToken);
        const mandates = savedRaw.map((s: any) => ({
          ...s.mandate,
          isSaved: true,
        }));
        setJobs(mandates);
        setTotal(mandates.length);
        setTotalPages(1);
      } else if (viewMode === "ai") {
        // Fetch AI Recommended jobs with match scores
        const recommendations = await getCandidateRecommendations(accessToken, 15);
        const mapped: EnhancedMandate[] = recommendations
          .filter((item) => item?.mandate && item?.match)
          .map((item) => ({
            ...item.mandate,
            status: ((item.mandate as any).status as any) || "ACTIVE",
            organization: item.mandate.organization || { id: "", name: "Company" },
            aiMatchScore: item.match.matchScore,
            aiMatchVerdict: item.match.verdict,
            matchResult: item.match,
          }));
        setJobs(mapped);
        setTotal(mapped.length);
        setTotalPages(1);
      } else {
        // Fetch all jobs
        const result = await discoverJobs(accessToken, {
          q: search || undefined,
          page,
          limit: 12,
        });
        setJobs(result.data);
        setTotal(result.meta.total);
        setTotalPages(result.meta.totalPages || 1);
      }
    } catch (err) {
      console.error("Error loading candidate jobs:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (viewMode === "saved" || viewMode === "ai") {
      fetchJobs();
      return;
    }
    const timer = setTimeout(() => {
      fetchJobs();
    }, 300);
    return () => clearTimeout(timer);
  }, [search, page, viewMode]);

  const handleSave = async (mandateId: string) => {
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const { saved } = await toggleSaveJob(accessToken, mandateId);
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
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* ── Premium Dark Hero Banner ────────────────────────── */}
      <div className="relative overflow-hidden bg-slate-900 px-6 py-10 md:py-14">
        {/* Background Effects */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-emerald-500/20 via-slate-900 to-slate-900" />
        <div className="absolute -left-20 -top-20 h-[300px] w-[300px] rounded-full bg-emerald-500/10 blur-[80px]" />
        <div className="absolute right-10 bottom-0 h-[200px] w-[200px] rounded-full bg-teal-500/8 blur-[60px]" />

        <div className="relative mx-auto max-w-7xl">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              {/* Tab switcher in banner */}
              <div className="flex flex-wrap items-center gap-2 mb-5">
                <button
                  onClick={() => {
                    setPage(1);
                    setViewMode("all");
                    router.push("/candidate/jobs");
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "all"
                      ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30 font-semibold"
                      : "text-slate-400 dark:text-slate-500 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <TrendingUp className="h-4 w-4" />
                  Browse All Jobs
                </button>

                <button
                  onClick={() => {
                    setPage(1);
                    setViewMode("ai");
                    router.push("/candidate/jobs?ai=true");
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "ai"
                      ? "bg-gradient-to-r from-purple-500/25 to-emerald-500/20 text-purple-200 ring-1 ring-purple-400/40 font-semibold"
                      : "text-slate-400 dark:text-slate-500 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  AI Recommended
                </button>

                <button
                  onClick={() => {
                    setPage(1);
                    setViewMode("saved");
                    router.push("/candidate/jobs?saved=true");
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    viewMode === "saved"
                      ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30 font-semibold"
                      : "text-slate-400 dark:text-slate-500 hover:text-slate-200 hover:bg-white/5"
                  }`}
                >
                  <Bookmark className="h-4 w-4" />
                  Saved Jobs
                  {viewMode === "saved" && jobs.length > 0 && (
                    <span className="bg-emerald-500 text-white text-xs px-1.5 py-0.5 rounded-full">
                      {jobs.length}
                    </span>
                  )}
                </button>
              </div>

              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white mb-2">
                {viewMode === "saved" ? (
                  <>
                    Your{" "}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-400">
                      Saved
                    </span>{" "}
                    Jobs
                  </>
                ) : viewMode === "ai" ? (
                  <>
                    AI{" "}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-300 to-emerald-400">
                      Smart Matches
                    </span>{" "}
                    for You
                  </>
                ) : (
                  <>
                    Discover{" "}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-400">
                      Opportunities
                    </span>
                  </>
                )}
              </h1>
              <p className="text-slate-400 dark:text-slate-500 text-sm md:text-base max-w-xl">
                {viewMode === "saved"
                  ? "Jobs you've bookmarked to revisit later. Open any card to inspect company details and AI competency fit."
                  : viewMode === "ai"
                  ? "Ranked in real time by QuestEdge AI based on your skills, experience, CTC expectations, and notice period. Open any card for company info and match breakdown."
                  : "Browse top opportunities across verified companies. Open any job card to view company details, requirements, and your instant AI match score."}
              </p>
            </div>

            {/* Glassmorphic Search Bar */}
            {viewMode === "all" && (
              <div className="w-full md:w-[400px] lg:w-[450px]">
                <div className="relative group">
                  <div className="absolute -inset-0.5 rounded-xl bg-gradient-to-r from-emerald-500/30 to-teal-500/30 blur opacity-30 group-focus-within:opacity-100 transition duration-500" />
                  <div className="relative flex items-center w-full bg-slate-900/80 backdrop-blur-md rounded-xl ring-1 ring-white/10 overflow-hidden shadow-2xl transition-all focus-within:ring-emerald-500/50">
                    <div className="pl-4 pr-2 text-slate-400 dark:text-slate-500">
                      <Search className="h-4 w-4" />
                    </div>
                    <input
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Search jobs by title or skill..."
                      className="w-full py-3.5 bg-transparent border-0 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:ring-0"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        {loading && jobs.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-500 mx-auto mb-3" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {viewMode === "ai"
                  ? "Evaluating matching opportunities with QuestEdge AI..."
                  : "Searching for the best opportunities..."}
              </p>
            </div>
          </div>
        ) : jobs.length === 0 ? (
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
                  setViewMode("all");
                  router.push("/candidate/jobs");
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setApplyModalJob(null)}
        >
          <div
            className="relative w-full max-w-lg max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="shrink-0 px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between bg-gradient-to-r from-emerald-50/50 to-white dark:to-slate-900">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700 dark:text-emerald-400 font-bold text-lg shrink-0">
                  {applyModalJob.organization?.name?.[0] || "C"}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg leading-tight">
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
        </div>
      )}
    </div>
  );
}
