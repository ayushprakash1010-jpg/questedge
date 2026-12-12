"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Loader2,
  Award,
  MoreVertical,
  FileText,
  ArrowRight,
  Sparkles,
  Video,
  ClipboardCheck,
  MessageSquare,
  CheckCircle2,
  XCircle,
  Pause,
  X,
  Plus,
  Search,
  LayoutGrid,
  List,
  ArrowUpDown,
  Download,
  ChevronDown,
  FileSpreadsheet,
  Filter,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { apiClient, apiFetchBlob, readResponseError } from "@/lib/api";
import {
  buildPipelineExportFilename,
  classifyPipelineOutcome,
  downloadPipelineCsv,
  triggerBlobDownload,
  type PipelineOutcomeFilter,
} from "@/lib/pipeline-export";
import { toast } from "@/components/ui/toaster";
import { CandidateSheet } from "@/components/hiring-plans/candidate-sheet";
import { InviteModal } from "@/components/assessments/invite-modal";
import { ScheduleVideoModal } from "@/components/assessments/schedule-video-modal";
import { fetchAssessments, type HiringAssessment } from "@/lib/assessment-api";

interface StageDef {
  id: string;
  name: string;
  stageType?: string;
  stageOrder: number;
}

interface CandidateApplication {
  id: string;
  candidateId?: string;
  hiringPlanId: string;
  mandateId?: string;
  isReferral?: boolean;
  referralId?: string;
  status?: string;
  appliedAt?: string | null;
  completedAt?: string | null;
  rejectionReason?: string | null;
  selectionNotes?: string | null;
  resumeUrl?: string;
  aiMatchScore?: number;
  offer?: { id: string; status: string } | null;
  decision?: { id: string; decision: string } | null;
  _count?: { feedbacks?: number };
  candidateProfile: {
    id?: string;
    name: string;
    email: string;
    headline: string;
    currentCompany?: string | null;
    experienceYears: string | number;
    resumeUrl?: string;
  };
  referral?: { id?: string; recruiter: { name: string }; status?: string } | null;
  currentStage: StageDef | null;
}

interface PipelineKanbanProps {
  mandateId: string;
  mandateTitle?: string;
  onUpdated?: () => void;
}

const FALLBACK_STAGES: StageDef[] = [
  { id: "sourced", name: "Sourced", stageOrder: 1 },
  { id: "screening", name: "Screening", stageOrder: 2 },
  { id: "shortlisted", name: "Shortlisted", stageOrder: 3 },
  { id: "interview", name: "Interview", stageOrder: 4 },
  { id: "offer", name: "Offer / Hired", stageOrder: 5 },
];

interface OpenMenuState {
  app: CandidateApplication;
  top: number;
  left: number;
}

export function PipelineKanban({
  mandateId,
  mandateTitle,
  onUpdated,
}: PipelineKanbanProps) {
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [stages, setStages] = useState<StageDef[]>(FALLBACK_STAGES);
  const [loading, setLoading] = useState(true);
  const [draggedAppId, setDraggedAppId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);

  // Toolbar controls for triaging 50+ candidates cleanly
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"ALL" | "REFERRAL" | "DIRECT">("ALL");
  const [outcomeFilter, setOutcomeFilter] = useState<PipelineOutcomeFilter>("ALL");
  const [sortBy, setSortBy] = useState<"newest" | "aiMatch" | "experience">("newest");
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Selected candidate drawer (CandidateSheet)
  const [selectedApp, setSelectedApp] = useState<{
    id: string;
    hiringPlanId: string;
  } | null>(null);

  // Portal-anchored quick action menu & modals
  const [openMenu, setOpenMenu] = useState<OpenMenuState | null>(null);
  const [videoTarget, setVideoTarget] = useState<CandidateApplication | null>(null);
  const [assessmentTarget, setAssessmentTarget] = useState<CandidateApplication | null>(null);
  const [assessments, setAssessments] = useState<HiringAssessment[]>([]);
  const [loadingAssessments, setLoadingAssessments] = useState(false);
  const [selectedAssessment, setSelectedAssessment] = useState<HiringAssessment | null>(null);
  const [inviteCandidate, setInviteCandidate] = useState<CandidateApplication | null>(null);

  const handleViewResume = (candidateId: string, candidateName?: string) => {
    const nameParam = encodeURIComponent(candidateName || "Candidate");
    window.open(`/resume-viewer?candidateId=${candidateId}&name=${nameParam}`, "_blank");
  };

  const fetchPipeline = useCallback(async () => {
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      const stageRes = await apiClient<StageDef[]>(
        `/api/v1/mandates/${mandateId}/stages`,
        { token: accessToken },
      ).catch(() => []);

      const pipelineData = await apiClient<CandidateApplication[]>(
        `/api/v1/mandates/${mandateId}/pipeline`,
        { token: accessToken },
      );

      const apps = Array.isArray(pipelineData) ? pipelineData : [];
      setApplications(apps);

      const stageMap = new Map<string, StageDef>();
      const seenKeys = new Set<string>();
      const registerStage = (s: StageDef) => {
        const key = `${s.stageOrder}:${s.name.trim().toLowerCase()}`;
        if (!stageMap.has(s.id) && !seenKeys.has(key)) {
          stageMap.set(s.id, s);
          seenKeys.add(key);
        }
      };

      if (Array.isArray(stageRes) && stageRes.length > 0) {
        stageRes.forEach(registerStage);
      } else {
        FALLBACK_STAGES.forEach(registerStage);
      }

      apps.forEach((app) => {
        if (app.currentStage?.id) {
          registerStage(app.currentStage);
        }
      });

      const sortedStages = Array.from(stageMap.values()).sort(
        (a, b) => a.stageOrder - b.stageOrder,
      );
      setStages(sortedStages);
    } catch (err) {
      console.error("Failed to fetch pipeline", err);
      toast.error(
        err instanceof Error ? err.message : "Failed to load mandate pipeline",
      );
      setStages(FALLBACK_STAGES);
    } finally {
      setLoading(false);
    }
  }, [mandateId]);

  useEffect(() => {
    fetchPipeline();
  }, [fetchPipeline]);

  useEffect(() => {
    if (!openMenu && !exportMenuOpen) return;
    const closeMenus = () => {
      setOpenMenu(null);
      setExportMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenus();
    };
    window.addEventListener("click", closeMenus);
    window.addEventListener("resize", closeMenus);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", closeMenus);
      window.removeEventListener("resize", closeMenus);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu, exportMenuOpen]);

  const handleToggleMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    app: CandidateApplication,
  ) => {
    e.stopPropagation();
    if (openMenu?.app.id === app.id) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const estMenuHeight = 320;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estMenuHeight && rect.top > estMenuHeight
        ? Math.max(12, rect.top - estMenuHeight)
        : Math.min(rect.bottom + 4, Math.max(12, window.innerHeight - estMenuHeight));
    const left = Math.min(
      Math.max(12, rect.right - menuWidth),
      Math.max(12, window.innerWidth - menuWidth - 12),
    );
    setOpenMenu({ app, top, left });
  };

  const resolveStageForApp = useCallback(
    (app: CandidateApplication): StageDef | undefined => {
      if (app.currentStage?.id) {
        return stages.find((s) => s.id === app.currentStage?.id) || app.currentStage;
      }
      return stages.find((s) => s.stageOrder === 1) || stages[0];
    },
    [stages],
  );

  const referralCount = useMemo(
    () => applications.filter((a) => Boolean(a.referral || a.isReferral)).length,
    [applications],
  );
  const directCount = applications.length - referralCount;

  const outcomeCounts = useMemo(() => {
    const counts = { MADE_IT: 0, IN_PROGRESS: 0, ON_HOLD: 0, REJECTED: 0 };
    for (const app of applications) {
      counts[classifyPipelineOutcome(app).bucket] += 1;
    }
    return counts;
  }, [applications]);

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    sourceFilter !== "ALL" ||
    outcomeFilter !== "ALL";

  const filteredApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = applications.filter((app) => {
      const isRef = Boolean(app.referral || app.isReferral);
      if (sourceFilter === "REFERRAL" && !isRef) return false;
      if (sourceFilter === "DIRECT" && isRef) return false;

      if (
        outcomeFilter !== "ALL" &&
        classifyPipelineOutcome(app).bucket !== outcomeFilter
      ) {
        return false;
      }

      if (!q) return true;
      const haystack = [
        app.candidateProfile?.name,
        app.candidateProfile?.email,
        app.candidateProfile?.headline,
        app.candidateProfile?.currentCompany,
        app.referral?.recruiter?.name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    if (sortBy === "newest") return list;
    return [...list].sort((a, b) => {
      if (sortBy === "aiMatch") {
        return (b.aiMatchScore ?? -1) - (a.aiMatchScore ?? -1);
      }
      return (
        (Number(b.candidateProfile?.experienceYears) || 0) -
        (Number(a.candidateProfile?.experienceYears) || 0)
      );
    });
  }, [applications, searchQuery, sourceFilter, outcomeFilter, sortBy]);

  const listViewApplications = useMemo(() => {
    if (stageFilter === "ALL") return filteredApplications;
    return filteredApplications.filter(
      (app) => resolveStageForApp(app)?.id === stageFilter,
    );
  }, [filteredApplications, stageFilter, resolveStageForApp]);

  const activeViewApplications =
    viewMode === "list" ? listViewApplications : filteredApplications;
  const hasExportScopeFilter =
    hasActiveFilter || (viewMode === "list" && stageFilter !== "ALL");

  const handleExportCsv = (scope: "all" | "filtered") => {
    setExportMenuOpen(false);
    const listToExport =
      scope === "filtered" ? activeViewApplications : applications;
    if (listToExport.length === 0) {
      toast.info("No candidates in this view to export.");
      return;
    }
    downloadPipelineCsv(listToExport, {
      mandateTitle,
      outcome: scope === "filtered" ? outcomeFilter : "ALL",
      resolveStageName: (app) =>
        resolveStageForApp(app as CandidateApplication)?.name || "Sourced",
    });
    toast.success(
      `Downloaded CSV for ${listToExport.length} candidate${listToExport.length === 1 ? "" : "s"}`,
    );
  };

  const handleExportPdf = async (scope: "all" | "filtered") => {
    setExportMenuOpen(false);
    if (exportingPdf) return;
    const listToExport =
      scope === "filtered" ? activeViewApplications : applications;
    if (listToExport.length === 0) {
      toast.info("No candidates in this view to export.");
      return;
    }

    setExportingPdf(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      if (!tokenRes.ok) {
        throw new Error("Please sign in again to download this report");
      }
      const { accessToken } = await tokenRes.json();

      const params = new URLSearchParams();
      if (scope === "filtered") {
        if (outcomeFilter !== "ALL") params.set("outcome", outcomeFilter);
        if (sourceFilter !== "ALL") params.set("source", sourceFilter);
        if (viewMode === "list" && stageFilter !== "ALL") {
          params.set("stageId", stageFilter);
        }
        if (searchQuery.trim()) params.set("q", searchQuery.trim());
      }
      if (sortBy !== "newest") params.set("sortBy", sortBy);

      const qs = params.toString();
      const pdfBlob = await apiFetchBlob(
        `/api/v1/mandates/${mandateId}/pipeline/export/pdf${qs ? `?${qs}` : ""}`,
        { token: accessToken },
      );

      const filename = buildPipelineExportFilename(
        mandateTitle,
        scope === "filtered" ? outcomeFilter : "ALL",
        "pdf",
      );
      triggerBlobDownload(pdfBlob, filename);
      toast.success(
        `Downloaded PDF report (${listToExport.length} candidate${listToExport.length === 1 ? "" : "s"})`,
      );
    } catch (err: any) {
      console.error("Failed to export pipeline PDF", err);
      const rawMsg = err instanceof Error ? err.message : "";
      const isRouteUpdating =
        err?.status === 404 && rawMsg.toLowerCase().includes("cannot get");
      toast.error(
        isRouteUpdating
          ? "PDF report generator is still deploying — please use Download CSV now or retry shortly."
          : rawMsg || "Failed to generate pipeline PDF",
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const moveCandidateToStage = async (
    item: CandidateApplication,
    targetStageId: string,
  ) => {
    if (!item || item.currentStage?.id === targetStageId) return;

    if (item.status && item.status !== "ACTIVE") {
      toast.info(
        `Candidate is currently ${item.status.replace("_", " ")}. Open their profile to manage decisions or resume active status.`,
      );
      return;
    }

    const targetStage = stages.find((s) => s.id === targetStageId);
    if (!targetStage) return;

    // Optimistic update
    setApplications((prev) =>
      prev.map((app) =>
        app.id === item.id ? { ...app, currentStage: targetStage } : app,
      ),
    );

    try {
      const res = await fetch(`/api/applications/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetStageId }),
      });

      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to move candidate stage"));
      }

      toast.success(`Moved ${item.candidateProfile.name} to ${targetStage.name}`);
      await fetchPipeline();
      onUpdated?.();
    } catch (err) {
      console.error("Failed to move candidate", err);
      toast.error(
        err instanceof Error ? err.message : "Failed to move candidate stage",
      );
      fetchPipeline();
    }
  };

  const handleOpenAssessmentModal = async (app: CandidateApplication) => {
    setAssessmentTarget(app);
    setLoadingAssessments(true);
    try {
      const list = await fetchAssessments();
      setAssessments(Array.isArray(list) ? list : []);
    } catch {
      setAssessments([]);
    } finally {
      setLoadingAssessments(false);
    }
  };

  const handleDragStart = (e: React.DragEvent, appId: string) => {
    setDraggedAppId(appId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, stageId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverStageId !== stageId) {
      setDragOverStageId(stageId);
    }
  };

  const handleDrop = async (e: React.DragEvent, targetStageId: string) => {
    e.preventDefault();
    setDragOverStageId(null);
    if (!draggedAppId) return;
    const draggedItem = applications.find((a) => a.id === draggedAppId);
    setDraggedAppId(null);
    if (!draggedItem) return;
    await moveCandidateToStage(draggedItem, targetStageId);
  };

  const renderWorkflowBadges = (
    app: CandidateApplication,
    showDefaultInProgress = false,
  ) => {
    const feedbackCount = app._count?.feedbacks ?? 0;
    const outcome = classifyPipelineOutcome(app);
    return (
      <>
        {app.status === "SELECTED" && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
            <CheckCircle2 className="h-3 w-3" /> Selected
          </span>
        )}
        {app.status === "REJECTED" && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60">
            <XCircle className="h-3 w-3" /> Rejected
          </span>
        )}
        {app.status === "ON_HOLD" && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60">
            <Pause className="h-3 w-3" /> On Hold
          </span>
        )}
        {showDefaultInProgress && outcome.bucket === "IN_PROGRESS" && (
          <span className="inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
            In Progress
          </span>
        )}
        {app.offer && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60">
            Offer: {app.offer.status}
          </span>
        )}
        {feedbackCount > 0 && (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-900/60">
            <MessageSquare className="h-3 w-3" /> {feedbackCount} feedback
          </span>
        )}
        {app.referral?.status && (
          <span className="inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/60">
            {app.referral.status.replace(/_/g, " ")}
          </span>
        )}
      </>
    );
  };

  if (loading) {
    return (
      <div className="h-64 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-600 dark:text-emerald-400" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-100 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs text-emerald-950 dark:text-emerald-100">
        <span className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          Click any candidate card to open full evaluation: <strong>AI Interview Questions, Feedback, Assessments, Video Rooms, Decision &amp; Offers</strong> — or drag cards between stages.
        </span>
      </div>

      {/* Compact triage toolbar: Search, Source Filter, Sort, Kanban/List toggle */}
      {applications.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-2.5">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, talent scout..."
                className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-7 text-xs text-slate-700 dark:text-slate-300 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear candidate search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-xs">
              {(
                [
                  { id: "ALL", label: `All (${applications.length})` },
                  { id: "REFERRAL", label: `Referrals (${referralCount})` },
                  { id: "DIRECT", label: `Direct (${directCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceFilter(opt.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-md font-medium transition-colors",
                    sourceFilter === opt.id
                      ? "bg-emerald-700 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 h-8 text-xs text-slate-600 dark:text-slate-400">
              <Filter className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <select
                aria-label="Filter pipeline by outcome"
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value as PipelineOutcomeFilter)}
                className="bg-transparent font-medium text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
              >
                <option value="ALL">All Outcomes ({applications.length})</option>
                <option value="MADE_IT">Made It / Selected ({outcomeCounts.MADE_IT})</option>
                <option value="IN_PROGRESS">In Progress ({outcomeCounts.IN_PROGRESS})</option>
                <option value="ON_HOLD">On Hold ({outcomeCounts.ON_HOLD})</option>
                <option value="REJECTED">Not Selected ({outcomeCounts.REJECTED})</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 h-8 text-xs text-slate-600 dark:text-slate-400">
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <select
                aria-label="Sort pipeline candidates"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent font-medium text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
              >
                <option value="newest">Newest First</option>
                <option value="aiMatch">Highest AI Match</option>
                <option value="experience">Most Experience</option>
              </select>
            </div>

            <div className="relative">
              <button
                type="button"
                disabled={exportingPdf}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenu(null);
                  setExportMenuOpen((prev) => !prev);
                }}
                aria-expanded={exportMenuOpen}
                aria-haspopup="menu"
                aria-label="Download pipeline report"
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors disabled:opacity-60"
              >
                {exportingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                )}
                <span>{exportingPdf ? "Generating..." : "Download"}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 mt-1.5 z-40 w-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 shadow-xl"
                >
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Excel / Sheets (.csv)
                  </p>
                  {hasExportScopeFilter && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleExportCsv("filtered")}
                      className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">Current Filtered View</span>
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                        {activeViewApplications.length}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportCsv("all")}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">Full Pipeline CSV</span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {applications.length}
                    </span>
                  </button>

                  <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Executive Summary (.pdf)
                  </p>
                  {hasExportScopeFilter && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleExportPdf("filtered")}
                      className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span className="truncate">Current Filtered PDF</span>
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                        {activeViewApplications.length}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportPdf("all")}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="truncate">Full Summary Report PDF</span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {applications.length}
                    </span>
                  </button>

                  <p className="mt-1.5 border-t border-slate-100 dark:border-slate-800 px-2.5 pt-1.5 pb-0.5 text-[10px] leading-snug text-slate-400 dark:text-slate-500">
                    Grouped by Made It, In Progress &amp; Not Selected. Pending referrals stay in Referral Inbox.
                  </p>
                </div>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors",
                  viewMode === "kanban"
                    ? "bg-emerald-700 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100",
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors",
                  viewMode === "list"
                    ? "bg-emerald-700 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100",
                )}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
            </div>
          </div>
        </div>
      )}

      {applications.length === 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
          <span>
            No candidates in the pipeline yet. Direct applications and accepted referrals will appear here automatically.
          </span>
        </div>
      )}

      {viewMode === "kanban" ? (
        <div className="flex gap-3.5 overflow-x-auto pb-2">
          {stages.map((stage, stageIndex) => {
            const totalStageCount = applications.filter(
              (a) => resolveStageForApp(a)?.id === stage.id,
            ).length;
            const stageApps = filteredApplications.filter(
              (a) => resolveStageForApp(a)?.id === stage.id,
            );
            const isDropTarget = dragOverStageId === stage.id;
            const stageDotColors = [
              "bg-slate-400",
              "bg-teal-600",
              "bg-emerald-500",
              "bg-emerald-600",
              "bg-emerald-800",
            ];
            const stageDot = stageDotColors[Math.min(stageIndex, stageDotColors.length - 1)];

            return (
              <div
                key={stage.id}
                className={cn(
                  "flex-shrink-0 min-w-[236px] flex-1 basis-0 h-[min(640px,calc(100vh-20rem))] min-h-[420px] bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col transition-all",
                  isDropTarget && "ring-2 ring-emerald-600 border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/40",
                )}
                onDragOver={(e) => handleDragOver(e, stage.id)}
                onDragLeave={() => setDragOverStageId(null)}
                onDrop={(e) => handleDrop(e, stage.id)}
              >
                <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-100/60 dark:bg-slate-800 rounded-t-xl shrink-0">
                  <h3 className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 text-sm truncate pr-2">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${stageDot}`} />
                    <span className="truncate">{stage.name}</span>
                  </h3>
                  <span className="bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 font-semibold text-xs px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-800 shadow-sm shrink-0 tabular-nums">
                    {hasActiveFilter && stageApps.length !== totalStageCount
                      ? `${stageApps.length}/${totalStageCount}`
                      : stageApps.length}
                  </span>
                </div>

                <div
                  onScroll={() => {
                    if (openMenu) setOpenMenu(null);
                  }}
                  className="p-2.5 flex-1 min-h-0 overflow-y-auto space-y-2.5"
                >
                  {stageApps.length === 0 ? (
                    <div className="h-[184px] rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-center p-3">
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        {hasActiveFilter ? "No matching candidates" : "Drag candidates here"}
                      </p>
                    </div>
                  ) : (
                    stageApps.map((app) => (
                      <div
                        key={app.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, app.id)}
                        onClick={() =>
                          setSelectedApp({
                            id: app.id,
                            hiringPlanId: app.hiringPlanId,
                          })
                        }
                        className="group relative h-[184px] flex flex-col bg-white dark:bg-slate-900 rounded-lg p-3 shadow-sm border border-slate-200 dark:border-slate-800 cursor-pointer hover:border-emerald-300 hover:shadow-md transition-all"
                      >
                        <div className="flex justify-between items-center gap-2 mb-1 h-6 shrink-0">
                          <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors truncate">
                            {app.candidateProfile.name}
                          </h4>
                          <button
                            type="button"
                            aria-label={`Actions for ${app.candidateProfile.name}`}
                            onClick={(e) => handleToggleMenu(e, app)}
                            className="rounded-md p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-300 transition-colors shrink-0"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 line-clamp-2 min-h-[2rem] shrink-0">
                          {app.candidateProfile.headline || "No headline provided"}
                        </p>

                        {/* Metadata & workflow tags */}
                        <div className="h-[44px] flex flex-wrap content-start items-start gap-1.5 overflow-hidden mb-2 shrink-0">
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            <Award className="h-3 w-3" />{" "}
                            {app.candidateProfile.experienceYears || 0} yrs exp
                          </span>
                          {app.aiMatchScore != null && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900/60">
                              ★ {app.aiMatchScore}% match
                            </span>
                          )}
                          {renderWorkflowBadges(app)}
                        </div>

                        {/* Source badge & quick actions */}
                        <div className="mt-auto pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1.5 shrink-0">
                          {app.referral ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md truncate border border-emerald-100 dark:border-emerald-900/60 flex-1">
                              {app.referral.recruiter.name}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 px-2 py-0.5 rounded-md truncate border border-slate-100 dark:border-slate-800 flex-1">
                              Direct App
                            </span>
                          )}
                          {(app.resumeUrl || app.candidateProfile?.resumeUrl) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleViewResume(
                                  app.candidateId ||
                                    app.candidateProfile?.id ||
                                    app.id,
                                  app.candidateProfile?.name,
                                );
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-900/60 px-2 py-0.5 rounded-md transition-colors shrink-0 shadow-2xs"
                              title="Open Resume in new tab"
                            >
                              <FileText className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                              Resume
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Stage filter pills for List view */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStageFilter("ALL")}
              className={cn(
                "px-3 py-1 rounded-full text-xs font-medium border transition-colors",
                stageFilter === "ALL"
                  ? "bg-emerald-700 text-white border-emerald-700"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800",
              )}
            >
              All Stages ({filteredApplications.length})
            </button>
            {stages.map((s) => {
              const count = filteredApplications.filter(
                (a) => resolveStageForApp(a)?.id === s.id,
              ).length;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStageFilter(s.id)}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-medium border transition-colors",
                    stageFilter === s.id
                      ? "bg-emerald-700 text-white border-emerald-700"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800",
                  )}
                >
                  {s.name} ({count})
                </button>
              );
            })}
          </div>

          <div
            onScroll={() => {
              if (openMenu) setOpenMenu(null);
            }}
            className="max-h-[min(640px,calc(100vh-22rem))] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-3 py-3">Stage</th>
                  <th className="px-3 py-3">AI Match</th>
                  <th className="px-3 py-3">Exp</th>
                  <th className="px-3 py-3">Source</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {listViewApplications.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400 dark:text-slate-500">
                      No candidates match your current filter.
                    </td>
                  </tr>
                ) : (
                  listViewApplications.map((app) => {
                    const currentStage = resolveStageForApp(app);
                    const canMove = !app.status || app.status === "ACTIVE";
                    return (
                      <tr
                        key={app.id}
                        onClick={() =>
                          setSelectedApp({
                            id: app.id,
                            hiringPlanId: app.hiringPlanId,
                          })
                        }
                        className="hover:bg-emerald-50/30 dark:hover:bg-emerald-950/60 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3 max-w-[260px]">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {app.candidateProfile.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {app.candidateProfile.headline || app.candidateProfile.email}
                          </p>
                        </td>
                        <td
                          className="px-3 py-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <select
                            aria-label={`Stage for ${app.candidateProfile.name}`}
                            disabled={!canMove}
                            value={currentStage?.id || ""}
                            onChange={(e) => moveCandidateToStage(app, e.target.value)}
                            className="h-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-300 focus:border-emerald-400 focus:outline-none disabled:opacity-60 cursor-pointer"
                          >
                            {stages.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {app.aiMatchScore != null ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900/60">
                              ★ {app.aiMatchScore}%
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400 font-medium">
                          {app.candidateProfile.experienceYears || 0} yrs
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {app.referral ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md border border-emerald-100 dark:border-emerald-900/60">
                              {app.referral.recruiter.name}
                            </span>
                          ) : (
                            <span className="inline-flex items-center text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                              Direct App
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1">
                            {renderWorkflowBadges(app, true)}
                          </div>
                        </td>
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            {(app.resumeUrl || app.candidateProfile?.resumeUrl) && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleViewResume(
                                    app.candidateId ||
                                      app.candidateProfile?.id ||
                                      app.id,
                                    app.candidateProfile?.name,
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-900/60 px-2 py-1 rounded-md transition-colors"
                              >
                                <FileText className="h-3 w-3" />
                                Resume
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Actions for ${app.candidateProfile.name}`}
                              onClick={(e) => handleToggleMenu(e, app)}
                              className="rounded-md p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Portal-rendered quick action menu (immune to column overflow clipping) */}
      {openMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            style={{ top: openMenu.top, left: openMenu.left }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-56 max-h-[75vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-1.5 shadow-xl"
          >
            <button
              type="button"
              onClick={() => {
                const target = openMenu.app;
                setOpenMenu(null);
                setSelectedApp({
                  id: target.id,
                  hiringPlanId: target.hiringPlanId,
                });
              }}
              className="w-full flex items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Open Evaluation &amp; Decision
            </button>

            <button
              type="button"
              onClick={() => {
                const target = openMenu.app;
                setOpenMenu(null);
                handleOpenAssessmentModal(target);
              }}
              className="w-full flex items-center gap-2 px-3.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Send Assessment Invite
            </button>

            <button
              type="button"
              onClick={() => {
                const target = openMenu.app;
                setOpenMenu(null);
                setVideoTarget(target);
              }}
              className="w-full flex items-center gap-2 px-3.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Video className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Schedule Video Interview
            </button>

            {(openMenu.app.resumeUrl || openMenu.app.candidateProfile?.resumeUrl) && (
              <button
                type="button"
                onClick={() => {
                  const target = openMenu.app;
                  setOpenMenu(null);
                  handleViewResume(
                    target.candidateId ||
                      target.candidateProfile?.id ||
                      target.id,
                    target.candidateProfile?.name,
                  );
                }}
                className="w-full flex items-center gap-2 px-3.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                View Resume
              </button>
            )}

            {(!openMenu.app.status || openMenu.app.status === "ACTIVE") && (
              <>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <p className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Move Stage
                </p>
                {stages.map((targetStage) => (
                  <button
                    key={targetStage.id}
                    type="button"
                    disabled={targetStage.id === resolveStageForApp(openMenu.app)?.id}
                    onClick={() => {
                      const targetApp = openMenu.app;
                      setOpenMenu(null);
                      moveCandidateToStage(targetApp, targetStage.id);
                    }}
                    className="w-full flex items-center justify-between px-3.5 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:opacity-40"
                  >
                    <span>{targetStage.name}</span>
                    <ArrowRight className="h-3 w-3 opacity-60" />
                  </button>
                ))}
              </>
            )}
          </div>,
          document.body,
        )}

      {/* Full Candidate Evaluation & Decision Drawer */}
      {selectedApp && (
        <CandidateSheet
          applicationId={selectedApp.id}
          planId={selectedApp.hiringPlanId}
          mandateId={mandateId}
          mandateTitle={mandateTitle}
          onClose={() => setSelectedApp(null)}
          onUpdated={() => {
            fetchPipeline();
            onUpdated?.();
          }}
        />
      )}

      {/* Video Interview Modal */}
      {videoTarget && (
        <ScheduleVideoModal
          isOpen={true}
          onClose={() => setVideoTarget(null)}
          defaultEmail={videoTarget.candidateProfile.email}
          defaultName={videoTarget.candidateProfile.name}
          mandateId={mandateId}
          applicationId={videoTarget.id}
          pipelineStageId={videoTarget.currentStage?.id}
        />
      )}

      {/* Assessment Picker Modal */}
      {assessmentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Send Assessment Invite
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Select an assessment for {assessmentTarget.candidateProfile.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssessmentTarget(null)}
                className="rounded-md p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingAssessments ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading assessments...
              </div>
            ) : assessments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  No assessments have been created yet.
                </p>
                <Link
                  href="/assessments/create"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-3.5 w-3.5" /> Create Assessment
                </Link>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2">
                {assessments.map((assess) => (
                  <button
                    key={assess.id}
                    type="button"
                    onClick={() => {
                      const target = assessmentTarget;
                      setAssessmentTarget(null);
                      setInviteCandidate(target);
                      setSelectedAssessment(assess);
                    }}
                    className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-left hover:border-emerald-300 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {assess.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {assess.type} · {assess.durationMinutes} min
                        {assess.mandate?.title ? ` · ${assess.mandate.title}` : ""}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 ml-2">
                      Invite →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Assessment Invite Modal */}
      {selectedAssessment && inviteCandidate && (
        <InviteModal
          assessment={selectedAssessment}
          isOpen={true}
          onClose={() => {
            setSelectedAssessment(null);
            setInviteCandidate(null);
          }}
          defaultCandidateEmail={inviteCandidate.candidateProfile.email}
          defaultCandidateName={inviteCandidate.candidateProfile.name}
          applicationId={inviteCandidate.id}
        />
      )}
    </div>
  );
}
