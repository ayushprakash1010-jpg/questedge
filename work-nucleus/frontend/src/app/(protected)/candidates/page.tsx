"use client";

import React, { Suspense, useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import {
  Search,
  Sparkles,
  FileText,
  ExternalLink,
  Zap,
  Filter,
  Users,
  Trophy,
  X,
  LayoutGrid,
  List,
  GripVertical,
  Clock,
  ArrowRight,
  Loader2,
  Download,
  Eye,
} from "lucide-react";
import { Badge, CandidateStatusBadge, type CandidateStatus } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toaster";
import { PageHeader } from "@/components/shared/page-header";
import { SearchQuerySync } from "@/components/sidebar";
import { CandidateSheet } from "@/components/hiring-plans/candidate-sheet";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTablePagination,
  DataTableRow,
} from "@/components/shared/data-table";
import { cn } from "@/lib/utils";
import { apiClient, readResponseError } from "@/lib/api";
import { PORTAL_LAUNCH_FLAGS } from "@/lib/feature-flags";
import { getHiddenCandidateText } from "@/lib/referral-status";

interface Application {
  id: string;
  hiringPlanId: string;
  mandateId?: string | null;
  referralId?: string | null;
  isApplicationRecord?: boolean;
  status: string;
  isReferral?: boolean;
  channelSource?: string | null;
  channelLabel?: string | null;
  linkedinUrl?: string | null;
  offer?: { id: string; status: string } | null;
  aiMatchScore: string | null;
  aiMatchSummary: string | null;
  appliedAt: string;
  hiringPlan: { id: string; title: string };
  mandate?: { id: string; title: string } | null;
}

function getApplicationHref(app: Application): string | null {
  if (app.isReferral) {
    return `/mandates/${app.mandateId || app.hiringPlanId}/referrals`;
  }
  if (app.mandateId) {
    return `/mandates/${app.mandateId}`;
  }
  if (PORTAL_LAUNCH_FLAGS.company.hiringPlans && app.hiringPlanId) {
    return `/hiring-plans/${app.hiringPlanId}?appId=${app.id}`;
  }
  if (app.offer?.id) {
    return `/offers/${app.offer.id}`;
  }
  return app.status === "SELECTED" ? `/candidates/${app.id}/joining` : null;
}

interface Candidate {
  id: string;
  candidateProfileId?: string;
  /** A referred candidate who hasn't accepted. `name` and `email` then hold a notice instead. */
  isCandidateHidden?: boolean;
  name: string;
  email: string;
  phone: string | null;
  resumeUrl: string | null;
  source: string;
  channelSource?: string | null;
  channelLabel?: string | null;
  linkedinUrl?: string | null;
  currentCompany: string | null;
  currentRole: string | null;
  experienceYears: string | null;
  createdAt: string;
  applications: Application[];
}

interface Meta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const PAGE_SIZE = 20;

function getCandidateInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase() || "?";
}

const sourceColors: Record<string, string> = {
  JOB_BOARD: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700",
  REFERRAL: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60",
  AGENCY: "bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300 border-forest-200 dark:border-emerald-900/60",
  DIRECT: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700",
  LINKEDIN: "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-900/60",
  RECRUITER_DIRECT: "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800/60",
};

const LINKEDIN_CHANNEL_CLASS =
  "bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-900/60";

function getCandidateOriginMeta(c: Pick<Candidate, "source" | "channelSource" | "channelLabel">): {
  label: string;
  className: string;
} {
  if (c.source === "REFERRAL") {
    return { label: "Referral", className: sourceColors.REFERRAL };
  }
  if (c.source === "RECRUITER_DIRECT") {
    return { label: "Talent Scout (Self)", className: sourceColors.RECRUITER_DIRECT };
  }
  if (c.channelLabel) {
    return {
      label: c.channelLabel,
      className: c.channelSource?.startsWith("linkedin")
        ? LINKEDIN_CHANNEL_CLASS
        : sourceColors[c.source] ?? "",
    };
  }
  return {
    label: c.source === "DIRECT" ? "Direct" : c.source.replace("_", " "),
    className: sourceColors[c.source] ?? "",
  };
}

const VALID_CANDIDATE_STATUSES: CandidateStatus[] = [
  "ACTIVE",
  "SELECTED",
  "REJECTED",
  "ON_HOLD",
  "WITHDRAWN",
];
const VALID_STATUS_SET = new Set<string>(VALID_CANDIDATE_STATUSES);

// 4-tier score scheme specific to this page (AI resume match shown with finer
// granularity than the kanban 3-tier helper).
function scoreBadgeClass(score: number): string {
  if (score >= 80) return "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60";
  if (score >= 60) return "text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60";
  if (score >= 40) return "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60";
  return "text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60";
}

function getBestScore(applications?: Application[]): number | null {
  if (!applications) return null;
  const scores = applications
    .map((a) => (a.aiMatchScore != null ? Number(a.aiMatchScore) : null))
    .filter((s): s is number => s !== null && !isNaN(s) && s > 0);
  return scores.length > 0 ? Math.max(...scores) : null;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Detect possible duplicate candidates based on normalized name
function buildDuplicateNameSet(candidates: Candidate[]): Set<string> {
  const normalizedNames = candidates
    .filter((c) => !c.isCandidateHidden)
    .map((c) => c.name.trim().toLowerCase().replace(/\s+/g, " "));
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const n of normalizedNames) {
    if (seen.has(n)) duplicates.add(n);
    else seen.add(n);
  }
  return duplicates;
}

interface HiringPlanLite {
  id: string;
  title: string;
}

type KanbanColumnKey = "ACTIVE" | "ON_HOLD" | "SELECTED" | "REJECTED";

const KANBAN_COLUMNS: {
  id: KanbanColumnKey;
  title: string;
  badgeClass: string;
  borderClass: string;
  bgClass: string;
}[] = [
    {
      id: "ACTIVE",
      title: "Applied / Active",
      badgeClass: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200",
      borderClass: "border-emerald-200 dark:border-emerald-900/60",
      bgClass: "bg-emerald-50/30 dark:bg-emerald-950/40",
    },
    {
      id: "ON_HOLD",
      title: "On Hold",
      badgeClass: "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300",
      borderClass: "border-amber-200 dark:border-amber-900/60",
      bgClass: "bg-amber-50/30 dark:bg-amber-950/40",
    },
    {
      id: "SELECTED",
      title: "Selected / Offer",
      badgeClass: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300",
      borderClass: "border-emerald-200 dark:border-emerald-900/60",
      bgClass: "bg-emerald-50/30 dark:bg-emerald-950/40",
    },
    {
      id: "REJECTED",
      title: "Rejected",
      badgeClass: "bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-300",
      borderClass: "border-rose-200 dark:border-rose-900/60",
      bgClass: "bg-rose-50/30 dark:bg-rose-950/40",
    },
  ];

export default function CandidatesPage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [openingResumeId, setOpeningResumeId] = useState<string | null>(null);

  const handleViewResume = (candidateId: string, candidateName?: string) => {
    const nameParam = encodeURIComponent(candidateName || "Candidate");
    window.open(`/resume-viewer?candidateId=${candidateId}&name=${nameParam}`, "_blank");
  };
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("q") || "";
  });
  const [page, setPage] = useState(1);
  const [topN, setTopN] = useState<number | null>(null);
  const [hiringPlanId, setHiringPlanId] = useState<string>("");
  const [sourceFilter, setSourceFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("status") || "";
  });
  const [hiringPlans, setHiringPlans] = useState<HiringPlanLite[]>([]);
  const [triggeringScoring, setTriggeringScoring] = useState(false);
  const [expandedCandidate, setExpandedCandidate] = useState<string | null>(null);
  const [reviewApp, setReviewApp] = useState<{
    applicationId: string;
    planId: string;
    mandateId?: string;
    mandateTitle?: string;
  } | null>(null);
  const lastUrlQueryRef = useRef<string | null>(null);

  const handleUrlSearchSync = useCallback((qs: string) => {
    const qParam = new URLSearchParams(qs).get("q") || "";
    if (lastUrlQueryRef.current === null) {
      lastUrlQueryRef.current = qParam;
      return;
    }
    if (qParam !== lastUrlQueryRef.current) {
      lastUrlQueryRef.current = qParam;
      setSearch(qParam);
      setPage(1);
    }
  }, []);

  // Kanban & View Mode State
  const [viewMode, setViewMode] = useState<"table" | "kanban">("table");
  const [draggedItem, setDraggedItem] = useState<{
    candidateId: string;
    applicationId: string;
    hiringPlanId: string;
    mandateId?: string | null;
    referralId?: string | null;
    isApplicationRecord?: boolean;
    isReferral?: boolean;
    fromStatus: string;
  } | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const handleDragStart = (
    e: React.DragEvent,
    candidateId: string,
    applicationId: string,
    hiringPlanId: string,
    fromStatus: string,
    isReferral?: boolean,
    meta?: {
      mandateId?: string | null;
      referralId?: string | null;
      isApplicationRecord?: boolean;
    }
  ) => {
    const payload = {
      candidateId,
      applicationId,
      hiringPlanId,
      isReferral,
      fromStatus,
      mandateId: meta?.mandateId,
      referralId: meta?.referralId,
      isApplicationRecord: meta?.isApplicationRecord,
    };
    setDraggedItem(payload);
    e.dataTransfer.setData("text/plain", JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, colId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverCol !== colId) setDragOverCol(colId);
  };

  const handleDrop = async (e: React.DragEvent, targetStatus: KanbanColumnKey) => {
    e.preventDefault();
    setDragOverCol(null);
    if (!draggedItem || draggedItem.fromStatus === targetStatus) return;

    const {
      candidateId,
      applicationId,
      hiringPlanId: planOrMandateId,
      mandateId,
      referralId,
      isApplicationRecord,
      isReferral,
    } = draggedItem;

    if (isReferral && targetStatus === "ON_HOLD") {
      toast.info("Referral candidates cannot be moved to On Hold from Kanban; use Mandate Referrals to update stage.");
      setDraggedItem(null);
      return;
    }

    const prevCandidates = [...candidates];

    // Optimistic local update
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.id === candidateId) {
          return {
            ...c,
            applications: c.applications.map((a) =>
              a.id === applicationId ? { ...a, status: targetStatus } : a
            ),
          };
        }
        return c;
      })
    );

    try {
      if (isReferral) {
        const referralStatusMap: Record<KanbanColumnKey, string> = {
          ACTIVE: "UNDER_REVIEW",
          SELECTED: "SELECTED",
          REJECTED: "REJECTED",
          ON_HOLD: "UNDER_REVIEW",
        };
        const resolvedMandateId =
          mandateId || (!isApplicationRecord ? planOrMandateId : null);
        const resolvedReferralId =
          referralId || (!isApplicationRecord ? applicationId : null);

        if (resolvedMandateId && resolvedReferralId) {
          const tokenRes = await fetch("/api/auth/token");
          const { accessToken } = await tokenRes.json();
          await apiClient(
            `/api/v1/mandates/${resolvedMandateId}/referrals/${resolvedReferralId}/status`,
            {
              method: "PATCH",
              token: accessToken,
              body: JSON.stringify({ status: referralStatusMap[targetStatus] }),
            }
          );
        } else if (isApplicationRecord) {
          const res = await fetch(`/api/applications/${applicationId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: targetStatus }),
          });
          if (!res.ok) {
            throw new Error(
              await readResponseError(res, "Failed to update status on server")
            );
          }
        } else {
          throw new Error("Missing mandate or referral reference for status update");
        }
      } else {
        const res = await fetch(`/api/applications/${applicationId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: targetStatus }),
        });
        if (!res.ok) throw new Error(await readResponseError(res, "Failed to update status on server"));
      }
      toast.success(`Moved candidate to ${targetStatus.replace("_", " ")}`);
    } catch (err) {
      setCandidates(prevCandidates);
      toast.error(err instanceof Error ? err.message : "Failed to update candidate status");
    } finally {
      setDraggedItem(null);
    }
  };

  // Derived: set of normalized names that appear more than once in the current page
  const duplicateNameSet = buildDuplicateNameSet(candidates);

  // Fetch hiring plans (when enabled) & mandates for filter dropdown
  useEffect(() => {
    Promise.all([
      PORTAL_LAUNCH_FLAGS.company.hiringPlans
        ? fetch("/api/hiring-plans?limit=100")
            .then((r) => (r.ok ? r.json() : {}))
            .catch(() => ({}))
        : Promise.resolve({}),
      fetch("/api/mandates?limit=100")
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
    ]).then(([plansData, mandatesData]: [any, any]) => {
      const items: HiringPlanLite[] = [];
      const seenIds = new Set<string>();

      const addItems = (list?: any[]) => {
        if (!Array.isArray(list)) return;
        for (const item of list) {
          if (item?.id && item?.title && !seenIds.has(item.id)) {
            seenIds.add(item.id);
            items.push({ id: item.id, title: item.title });
          }
        }
      };

      addItems(plansData.data);
      addItems(mandatesData.data);
      setHiringPlans(items);
    });
  }, []);

  const fetchCandidates = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (hiringPlanId) params.set("hiringPlanId", hiringPlanId);
    if (sourceFilter) params.set("source", sourceFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (topN) params.set("topN", String(topN));
    if (!topN) {
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
    }

    try {
      const res = await fetch(`/api/candidates?${params.toString()}`);
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to load candidates"));
      }
      const data = await res.json();
      setCandidates(
        (data.data || []).map((c: any) => {
          const hidden = c.isCandidateHidden ? getHiddenCandidateText(c.consentStatus) : null;
          return {
            ...c,
            ...(hidden ? { name: hidden.title, email: hidden.hint } : {}),
            applications: c.applications || [],
          };
        })
      );
      setMeta(data.meta || null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load candidates";
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [search, page, topN, hiringPlanId, sourceFilter, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(fetchCandidates, 300);
    return () => clearTimeout(timer);
  }, [fetchCandidates]);

  const handleTriggerScoring = async () => {
    setTriggeringScoring(true);
    try {
      const res = await fetch("/api/candidates/trigger-scoring", {
        method: "POST",
      });
      if (res.ok) {
        toast.success("AI scoring queued — scores will appear shortly.");
      } else {
        toast.error("Failed to trigger scoring.");
      }
    } catch {
      toast.error("Failed to trigger scoring.");
    } finally {
      setTriggeringScoring(false);
    }
  };

  const handleTopNFilter = (n: number | null) => {
    if (!hiringPlanId && n) return; // topN requires a hiring plan
    setTopN(n);
    setPage(1);
  };

  const pendingReviewCount = candidates.filter((c) =>
    c.applications.some((a) => a.status === "PENDING_REVIEW")
  ).length;

  const hasActiveFilters = Boolean(
    search.trim() || hiringPlanId || sourceFilter || statusFilter || topN
  );

  const resetAllFilters = () => {
    setSearch("");
    setHiringPlanId("");
    setSourceFilter("");
    setStatusFilter("");
    setTopN(null);
    setPage(1);
  };

  const handleExportCsv = () => {
    if (candidates.length === 0) return;
    const escapeCell = (raw: string | number | null | undefined): string => {
      const str = String(raw ?? "");
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      "Candidate",
      "Email",
      "Current Role",
      "Current Company",
      "Source",
      "Channel",
      "LinkedIn URL",
      "Experience (yrs)",
      "Best AI Score (%)",
      "Primary Position",
      "Primary Status",
      "Applications",
      "Applied Date",
    ];
    const rows = candidates.map((c) => {
      const bestScore = getBestScore(c.applications);
      const mainApp = c.applications[0];
      return [
        c.name,
        c.isCandidateHidden ? "" : c.email,
        c.currentRole ?? "",
        c.currentCompany ?? "",
        c.source,
        c.source === "REFERRAL"
          ? "Talent Scout"
          : c.source === "RECRUITER_DIRECT"
          ? "Talent Scout (Self)"
          : c.channelLabel || c.channelSource || "",
        c.linkedinUrl || "",
        c.experienceYears ?? "",
        bestScore !== null ? bestScore : "",
        mainApp?.mandate?.title || mainApp?.hiringPlan?.title || "",
        mainApp?.status ?? "",
        c.applications.length,
        mainApp ? formatDate(mainApp.appliedAt) : formatDate(c.createdAt),
      ];
    });
    const csv = [
      headers.map(escapeCell).join(","),
      ...rows.map((r) => r.map(escapeCell).join(",")),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `questedge-candidates-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${candidates.length} candidate${candidates.length === 1 ? "" : "s"} to CSV`);
  };

  return (
    <div className="space-y-6 pb-8">
      <Suspense fallback={null}>
        <SearchQuerySync onChange={handleUrlSearchSync} />
      </Suspense>
      <PageHeader
        eyebrow={
          pendingReviewCount > 0
            ? `${pendingReviewCount} Awaiting Review`
            : meta
            ? `${meta.total} Candidates in Workspace`
            : "Candidate Pipeline"
        }
        title="Candidates"
        subtitle="Track candidates, pipeline stages, and AI resume match scores."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {/* View Mode Toggle */}
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                  viewMode === "table"
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                )}
              >
                <List className="h-3.5 w-3.5" />
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
                  viewMode === "kanban"
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Kanban
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={loading || candidates.length === 0}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleTriggerScoring}
              disabled={triggeringScoring}
              className="border-purple-200 dark:border-purple-900/60 bg-purple-50/70 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 hover:bg-purple-100/70 dark:hover:bg-purple-900/50"
            >
              <Zap className="h-4 w-4" />
              {triggeringScoring ? "Queuing..." : "Run AI Scoring"}
            </Button>
          </div>
        }
      />

      {/* Filters */}
      <Card className="mb-6">
        <CardContent className="py-4 space-y-3">
          {/* Quick Origin & Review Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { label: meta ? `All ${meta.total}` : "All", value: "" },
                  { label: "Referrals", value: "REFERRAL" },
                  { label: "Direct", value: "DIRECT" },
                  { label: "Scout Self-Applied", value: "RECRUITER_DIRECT" },
                ] as const
              ).map((pill) => {
                const active = sourceFilter === pill.value;
                return (
                  <button
                    key={pill.label}
                    type="button"
                    onClick={() => {
                      setSourceFilter(pill.value);
                      setPage(1);
                    }}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold transition-all tabular-nums",
                      active
                        ? "bg-emerald-700 text-white border-emerald-700 shadow-xs"
                        : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300"
                    )}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setStatusFilter(statusFilter === "PENDING_REVIEW" ? "" : "PENDING_REVIEW");
                  setPage(1);
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold transition-all tabular-nums",
                  statusFilter === "PENDING_REVIEW"
                    ? "bg-amber-700 text-white border-amber-700 shadow-xs"
                    : "bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                )}
              >
                Needs review{pendingReviewCount > 0 ? ` (${pendingReviewCount})` : ""}
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                >
                  <X className="h-3 w-3" />
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[200px] flex-1">
              <Input
                leftIcon={<Search />}
                placeholder="Search by name or email..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-slate-400 dark:text-slate-500" />
              <Select
                value={hiringPlanId}
                onChange={(e) => {
                  setHiringPlanId(e.target.value);
                  setPage(1);
                  if (!e.target.value) setTopN(null);
                }}
                className="w-56"
              >
                <option value="">
                  {PORTAL_LAUNCH_FLAGS.company.hiringPlans
                    ? "All Positions & Plans"
                    : "All Positions & Mandates"}
                </option>
                {hiringPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Select
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setPage(1);
                }}
                className="w-48"
              >
                <option value="">All Sources</option>
                <option value="DIRECT">Direct Application</option>
                <option value="RECRUITER_DIRECT">Talent Scout (Self-Applied)</option>
                <option value="REFERRAL">Referral</option>
                <option value="JOB_BOARD">Job Board</option>
                <option value="AGENCY">Agency</option>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-44"
              >
                <option value="">All Statuses</option>
                <option value="PENDING_REVIEW">Pending Review</option>
                <option value="ACTIVE">Active</option>
                <option value="ON_HOLD">On Hold</option>
                <option value="SELECTED">Selected</option>
                <option value="REJECTED">Rejected</option>
                <option value="WITHDRAWN">Withdrawn</option>
              </Select>
            </div>

            {hiringPlanId && (
              <div className="flex items-center gap-1.5">
                <Trophy className="h-4 w-4 text-amber-500" />
                {[5, 10, 20].map((n) => (
                  <Button
                    key={n}
                    variant={topN === n ? "default" : "outline"}
                    size="sm"
                    onClick={() => handleTopNFilter(topN === n ? null : n)}
                  >
                    Top {n}
                  </Button>
                ))}
                {topN && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => handleTopNFilter(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            )}
          </div>

          {topN && hiringPlanId && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
              <Trophy className="h-4 w-4" />
              Showing top {topN} candidates by AI match score for the selected{" "}
              {PORTAL_LAUNCH_FLAGS.company.hiringPlans ? "hiring plan" : "position"}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Results */}
      {loadError && (
        <div className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-300">
          <span>{loadError}</span>
          <Button variant="outline" size="sm" onClick={fetchCandidates}>
            Retry
          </Button>
        </div>
      )}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} variant="block" className="h-16 w-full" />
          ))}
        </div>
      ) : candidates.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No candidates found"
          description={
            search
              ? "Try a different search term."
              : "Candidates will appear here once they are referred by talent scouts or apply directly."
          }
        />
      ) : viewMode === "kanban" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {KANBAN_COLUMNS.map((col) => {
            const colCandidates = candidates.filter((c) => {
              const mainApp = c.applications[0];
              const status = mainApp?.status || "ACTIVE";
              return status === col.id;
            });
            const isOver = dragOverCol === col.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => handleDragOver(e, col.id)}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={(e) => handleDrop(e, col.id)}
                className={cn(
                  "flex flex-col rounded-xl border p-3.5 transition-all min-h-[460px]",
                  col.borderClass,
                  col.bgClass,
                  isOver && "ring-2 ring-emerald-600 ring-offset-2 border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/40"
                )}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between pb-3 mb-2 border-b border-slate-200/60 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">{col.title}</span>
                    <Badge className={cn("text-xs font-bold px-2 py-0.5", col.badgeClass)}>
                      {colCandidates.length}
                    </Badge>
                  </div>
                </div>

                {/* Cards Container */}
                <div className="space-y-3 flex-1">
                  {colCandidates.length === 0 ? (
                    <div className="flex h-36 flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-200 dark:border-slate-800 text-center p-3 text-xs text-slate-400 dark:text-slate-500">
                      Drag candidates here
                    </div>
                  ) : (
                    colCandidates.map((c) => {
                      const mainApp = c.applications[0];
                      const score = getBestScore(c.applications);
                      const isDragging = draggedItem?.candidateId === c.id;

                      return (
                        <div
                          key={c.id}
                          draggable={!!mainApp?.id && !c.isCandidateHidden}
                          onDragStart={(e) =>
                            mainApp &&
                            handleDragStart(
                              e,
                              c.id,
                              mainApp.id,
                              mainApp.hiringPlanId,
                              mainApp.status || "ACTIVE",
                              mainApp.isReferral,
                              {
                                mandateId: mainApp.mandateId,
                                referralId: mainApp.referralId,
                                isApplicationRecord: mainApp.isApplicationRecord,
                              }
                            )
                          }
                          className={cn(
                            "group relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-xs transition-all hover:shadow-md",
                            !c.isCandidateHidden && "cursor-grab active:cursor-grabbing",
                            isDragging && "opacity-40 scale-95 border-emerald-300 dark:border-emerald-800"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <div className="min-w-0">
                              <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors truncate">
                                {c.name}
                              </h4>
                              <p
                                className={cn(
                                  "text-xs text-slate-500 dark:text-slate-400",
                                  !c.isCandidateHidden && "truncate"
                                )}
                              >
                                {c.email}
                              </p>
                            </div>
                            {!c.isCandidateHidden && (
                              <GripVertical className="h-4 w-4 text-slate-300 group-hover:text-slate-400 dark:group-hover:text-slate-300 shrink-0" />
                            )}
                          </div>

                          {(c.currentRole || c.currentCompany) && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 mb-2 truncate">
                              {[c.currentRole, c.currentCompany].filter(Boolean).join(" @ ")}
                            </p>
                          )}

                          {/* Plan / Mandate Title */}
                          {(mainApp?.mandate?.title || mainApp?.hiringPlan?.title) && (
                            <div className="mb-2.5">
                              <span className="inline-block rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 max-w-full truncate">
                                {mainApp.mandate?.title || mainApp.hiringPlan.title}
                              </span>
                            </div>
                          )}

                          {/* Footer with Score & Details link */}
                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                            {score !== null ? (
                              <Badge
                                variant="outline"
                                className={cn("text-[10px] font-semibold gap-1", scoreBadgeClass(score))}
                              >
                                <Sparkles className="h-2.5 w-2.5" />
                                {score}% Match
                              </Badge>
                            ) : (
                              <span className="text-xs text-slate-600 dark:text-slate-400">Unscored</span>
                            )}

                            {mainApp?.id ? (
                              <div className="flex items-center gap-2">
                                {mainApp.isApplicationRecord && mainApp.hiringPlanId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReviewApp({
                                        applicationId: mainApp.id,
                                        planId: mainApp.hiringPlanId,
                                        mandateId: mainApp.mandateId ?? undefined,
                                        mandateTitle: mainApp.mandate?.title ?? mainApp.hiringPlan?.title,
                                      })
                                    }
                                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                                  >
                                    Review
                                  </button>
                                )}
                                {!mainApp.isReferral && mainApp.status === "SELECTED" && (
                                  <Link
                                    href={`/candidates/${mainApp.id}/joining`}
                                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                                  >
                                    Joining
                                  </Link>
                                )}
                                {(() => {
                                  const appHref = getApplicationHref(mainApp);
                                  return appHref ? (
                                    <Link
                                      href={appHref}
                                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 flex items-center gap-0.5"
                                    >
                                      View
                                      <ArrowRight className="h-3 w-3" />
                                    </Link>
                                  ) : null;
                                })()}
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                {c.experienceYears ? `${c.experienceYears}y exp` : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <DataTable>
          <DataTableHeader>
            <tr>
              <DataTableHead>Candidate</DataTableHead>
              <DataTableHead>Origin</DataTableHead>
              <DataTableHead>Experience</DataTableHead>
              <DataTableHead>
                <span className="flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                  AI Fit
                </span>
              </DataTableHead>
              <DataTableHead>Stage &amp; Apps</DataTableHead>
              <DataTableHead>Resume</DataTableHead>
              <DataTableHead>Applied</DataTableHead>
              <DataTableHead className="text-right">Review</DataTableHead>
            </tr>
          </DataTableHeader>
          <DataTableBody>
            {candidates.map((c) => {
              const bestScore = getBestScore(c.applications);
              const isExpanded = expandedCandidate === c.id;
              const mainApp = c.applications[0];
              const canOpenSheet = Boolean(
                mainApp?.isApplicationRecord && mainApp?.id && mainApp?.hiringPlanId
              );

              return (
                <React.Fragment key={c.id}>
                  <DataTableRow
                    selected={isExpanded}
                    onClick={() =>
                      setExpandedCandidate(isExpanded ? null : c.id)
                    }
                  >
                    <DataTableCell>
                      <div className="flex items-start gap-3">
                        <div
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold mt-0.5",
                            c.source === "REFERRAL"
                              ? "bg-forest-900 text-white dark:bg-emerald-800"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                          )}
                        >
                          {c.isCandidateHidden ? "?" : getCandidateInitials(c.name)}
                        </div>
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {/* For the keyboard: the click is handled by the row */}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              className="rounded text-left font-semibold text-slate-900 dark:text-slate-100"
                            >
                              {c.name}
                            </button>
                            {duplicateNameSet.has(c.name.trim().toLowerCase().replace(/\s+/g, " ")) && (
                              <span className="inline-flex items-center rounded-full border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                Duplicate
                              </span>
                            )}
                          </div>
                          <p
                            className={cn(
                              "text-xs text-slate-500 dark:text-slate-400",
                              !c.isCandidateHidden && "truncate"
                            )}
                          >
                            {c.email}
                          </p>
                          {(c.currentRole || mainApp?.mandate?.title || mainApp?.hiringPlan?.title) && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {c.currentRole
                                ? `${c.currentRole}${c.currentCompany ? ` at ${c.currentCompany}` : ""}`
                                : mainApp?.mandate?.title || mainApp?.hiringPlan?.title}
                            </p>
                          )}
                        </div>
                      </div>
                    </DataTableCell>
                    <DataTableCell>
                      {(() => {
                        const origin = getCandidateOriginMeta(c);
                        return (
                          <Badge
                            variant="outline"
                            className={cn("text-xs font-semibold whitespace-nowrap", origin.className)}
                          >
                            {origin.label}
                          </Badge>
                        );
                      })()}
                    </DataTableCell>
                    <DataTableCell className="tabular-nums whitespace-nowrap">
                      {c.experienceYears
                        ? `${Number(c.experienceYears)} yrs`
                        : "—"}
                    </DataTableCell>
                    <DataTableCell className="tabular-nums whitespace-nowrap">
                      {bestScore !== null ? (
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-xs font-semibold",
                            scoreBadgeClass(bestScore)
                          )}
                        >
                          <Sparkles className="h-3 w-3" />
                          {bestScore}%
                        </Badge>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                          Unscored
                        </span>
                      )}
                    </DataTableCell>
                    <DataTableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {mainApp && VALID_STATUS_SET.has(mainApp.status) ? (
                          <CandidateStatusBadge status={mainApp.status as CandidateStatus} />
                        ) : mainApp?.status ? (
                          <Badge variant="outline" className="text-[11px]">
                            {mainApp.status.replace("_", " ")}
                          </Badge>
                        ) : null}
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          {c.applications.length > 1
                            ? `+${c.applications.length - 1} more`
                            : c.applications.length === 0
                            ? "0"
                            : ""}
                        </span>
                      </div>
                    </DataTableCell>
                    <DataTableCell>
                      {c.resumeUrl ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleViewResume(c.candidateProfileId || c.id, c.name);
                          }}
                          disabled={openingResumeId === (c.candidateProfileId || c.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-900/60 transition-colors shadow-2xs"
                          title="Open candidate resume in new tab"
                        >
                          {openingResumeId === (c.candidateProfileId || c.id) ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700 dark:text-emerald-400" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                          )}
                          View
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </DataTableCell>
                    <DataTableCell className="text-slate-500 dark:text-slate-400 text-xs tabular-nums whitespace-nowrap">
                      {mainApp
                        ? formatDate(mainApp.appliedAt)
                        : formatDate(c.createdAt)}
                    </DataTableCell>
                    <DataTableCell className="text-right whitespace-nowrap">
                      {canOpenSheet && mainApp ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReviewApp({
                              applicationId: mainApp.id,
                              planId: mainApp.hiringPlanId,
                              mandateId: mainApp.mandateId ?? undefined,
                              mandateTitle: mainApp.mandate?.title ?? mainApp.hiringPlan?.title,
                            });
                          }}
                          className="h-7 px-2.5 text-xs gap-1 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Review
                        </Button>
                      ) : mainApp ? (
                        (() => {
                          const appHref = getApplicationHref(mainApp);
                          return appHref ? (
                            <Link
                              href={appHref}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                            >
                              Open
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                          );
                        })()
                      ) : (
                        <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </DataTableCell>
                  </DataTableRow>

                  {/* Expanded: show all applications with scores */}
                  {isExpanded && c.applications.length > 0 && (
                    <tr>
                      <td colSpan={8} className="bg-slate-50/40 dark:bg-slate-800/50 px-8 py-4">
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Applications ({c.applications.length})
                        </p>
                        <div className="space-y-2">
                          {c.applications.map((app) => (
                            <div
                              key={app.id}
                              className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3"
                            >
                              <div className="flex items-center gap-3">
                                {(() => {
                                  const appHref = getApplicationHref(app);
                                  const title =
                                    app.mandate?.title ||
                                    app.hiringPlan?.title ||
                                    "View Position";
                                  return appHref ? (
                                    <Link
                                      href={appHref}
                                      className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {title}
                                      <ExternalLink className="ml-1 inline h-3 w-3" />
                                    </Link>
                                  ) : (
                                    <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                                      {title}
                                    </span>
                                  );
                                })()}
                                {app.isApplicationRecord && app.hiringPlanId && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setReviewApp({
                                        applicationId: app.id,
                                        planId: app.hiringPlanId,
                                        mandateId: app.mandateId ?? undefined,
                                        mandateTitle: app.mandate?.title ?? app.hiringPlan?.title,
                                      });
                                    }}
                                    className="rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                                  >
                                    Quick Review
                                  </button>
                                )}
                                {!app.isReferral && app.channelLabel && (
                                  <span
                                    className={cn(
                                      "rounded-md border px-2 py-0.5 text-[11px] font-medium",
                                      app.channelSource?.startsWith("linkedin")
                                        ? LINKEDIN_CHANNEL_CLASS
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
                                    )}
                                  >
                                    {app.channelLabel}
                                  </span>
                                )}
                                {!app.isReferral && app.status === "SELECTED" && (
                                  <Link
                                    href={app.offer?.id ? `/offers/${app.offer.id}` : `/candidates/${app.id}/joining`}
                                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {app.offer?.id ? `Offer (${app.offer.status})` : "Joining"}
                                  </Link>
                                )}
                                {VALID_STATUS_SET.has(app.status) ? (
                                  <CandidateStatusBadge
                                    status={app.status as CandidateStatus}
                                  />
                                ) : (
                                  <Badge variant="outline">{app.status}</Badge>
                                )}
                              </div>
                              <div className="flex items-center gap-4">
                                {app.aiMatchScore && Number(app.aiMatchScore) > 0 ? (
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        "text-xs font-semibold",
                                        scoreBadgeClass(Number(app.aiMatchScore))
                                      )}
                                    >
                                      <Sparkles className="h-3 w-3" />
                                      {Number(app.aiMatchScore)}%
                                    </Badge>
                                    {app.aiMatchSummary && (
                                      <span
                                        className="max-w-[300px] truncate text-xs text-slate-500 dark:text-slate-400"
                                        title={app.aiMatchSummary}
                                      >
                                        {app.aiMatchSummary}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                                    Unscored
                                  </span>
                                )}
                                <span className="text-xs text-slate-400 dark:text-slate-500">
                                  {new Date(app.appliedAt).toLocaleDateString()}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </DataTableBody>
          {meta && !topN && meta.total > PAGE_SIZE && (
            <tfoot>
              <tr>
                <td colSpan={8} className="p-0">
                  <DataTablePagination
                    page={meta.page}
                    pageSize={PAGE_SIZE}
                    total={meta.total}
                    onPageChange={(p) => setPage(p)}
                  />
                </td>
              </tr>
            </tfoot>
          )}
        </DataTable>
      )}

      {reviewApp && (
        <CandidateSheet
          applicationId={reviewApp.applicationId}
          planId={reviewApp.planId}
          mandateId={reviewApp.mandateId}
          mandateTitle={reviewApp.mandateTitle}
          onClose={() => setReviewApp(null)}
          onUpdated={fetchCandidates}
        />
      )}
    </div>
  );
}
