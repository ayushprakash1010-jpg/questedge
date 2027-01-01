"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Code2,
  FileQuestion,
  Video,
  Plus,
  Users,
  BarChart3,
  CheckCircle2,
  Search,
  Filter,
  Trash2,
  ExternalLink,
  Send,
  Loader2,
  Clock,
  Sparkles,
  Award,
  Copy,
  Check,
} from "lucide-react";
import {
  fetchAssessments,
  fetchCodingExecutionStatus,
  deleteAssessment,
  fetchVideoInterviews,
  HiringAssessment,
  VideoInterview,
  AssessmentType,
} from "@/lib/assessment-api";
import { InviteModal } from "@/components/assessments/invite-modal";
import { ScheduleVideoModal } from "@/components/assessments/schedule-video-modal";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorBanner } from "@/components/ui/error-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toaster";

export default function AssessmentsPage() {
  const router = useRouter();
  const [assessments, setAssessments] = useState<HiringAssessment[]>([]);
  const [interviews, setInterviews] = useState<VideoInterview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"ALL" | "QUIZ" | "CODING" | "VIDEO">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedForInvite, setSelectedForInvite] = useState<HiringAssessment | null>(null);
  const [isScheduleVideoOpen, setIsScheduleVideoOpen] = useState(false);
  const [copiedVideoToken, setCopiedVideoToken] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [codingEnabled, setCodingEnabled] = useState(false);

  const copyCandidateLink = (token: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    navigator.clipboard.writeText(`${origin}/interview/${token}`);
    setCopiedVideoToken(token);
    setTimeout(() => setCopiedVideoToken(null), 2000);
  };

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [assessList, videoList, codingStatus] = await Promise.all([
        fetchAssessments(),
        fetchVideoInterviews().catch(() => []),
        fetchCodingExecutionStatus(),
      ]);
      setAssessments(assessList);
      setInterviews(videoList);
      setCodingEnabled(codingStatus.enabled);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load assessments");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeleteTargetId(id);
  };

  const confirmDeleteAssessment = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      await deleteAssessment(deleteTargetId);
      setAssessments((prev) => prev.filter((a) => a.id !== deleteTargetId));
      setDeleteTargetId(null);
      toast.success("Assessment deleted");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete assessment");
    } finally {
      setDeleting(false);
    }
  };

  const filteredAssessments = assessments.filter((a) => {
    const matchesTab =
      activeTab === "ALL" ||
      (activeTab === "QUIZ" && a.type === "QUIZ") ||
      (activeTab === "CODING" && a.type === "CODING") ||
      (activeTab === "VIDEO" && a.type === "VIDEO_INTERVIEW");
    const matchesSearch =
      a.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (a.mandate?.title && a.mandate.title.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesTab && matchesSearch;
  });

  const totalAttempts = assessments.reduce((sum, a) => sum + (a._count?.attempts || 0), 0);
  const codingCount = assessments.filter((a) => a.type === "CODING").length;
  const quizCount = assessments.filter((a) => a.type === "QUIZ").length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <PageHeader
        title="In-Platform Assessment & Interview Suite"
        eyebrow="Zero Bypass Proctoring"
        subtitle="Evaluate engineering, MBA, and general candidates directly within QuestEdge to track full pipeline progress."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => setIsScheduleVideoOpen(true)}
              className="flex items-center gap-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold px-4 py-2 rounded-xl text-sm shadow-sm transition-colors"
            >
              <Video className="h-4 w-4" />
              Schedule Video Room
            </button>
            <Link
              href="/assessments/create"
              className="flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold px-4 py-2 rounded-xl text-sm shadow-sm transition-colors"
            >
              <Plus className="h-4 w-4" />
              Create Assessment
            </Link>
          </div>
        }
      />

      {loadError && <ErrorBanner message={loadError} onRetry={loadData} />}

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Assessments
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 flex items-center justify-center">
              <Code2 className="h-4 w-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-nums">{assessments.length}</div>
          <div className="text-xs text-slate-400 dark:text-slate-500 mt-1">
            {codingEnabled ? "Quizzes, Coding & Interviews" : "Quizzes & Video Interviews"}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Candidate Attempts
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-nums">{totalAttempts}</div>
          <div className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">Tracked in-platform</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Video Interviews
            </span>
            <div className="h-8 w-8 rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-400 flex items-center justify-center">
              <Video className="h-4 w-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-nums">{interviews.length}</div>
          <div className="text-xs text-slate-400 dark:text-slate-500 mt-1">Embedded HD Video Interview rooms</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {codingEnabled ? "Coding & Quizzes" : "Quiz Modules"}
            </span>
            <div className="h-8 w-8 rounded-lg bg-forest-50 text-forest-900 dark:bg-emerald-950/50 dark:text-emerald-300 flex items-center justify-center">
              <Award className="h-4 w-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-nums">
            {codingEnabled ? codingCount + quizCount : quizCount}
          </div>
          <div className="text-xs text-forest-900 dark:text-emerald-300 mt-1">
            {codingEnabled
              ? `${codingCount} coding · ${quizCount} quiz modules`
              : `${quizCount} active quiz module${quizCount === 1 ? "" : "s"}`}
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-full sm:w-auto">
          <button
            onClick={() => setActiveTab("ALL")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === "ALL"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            All Modules
          </button>
          <button
            onClick={() => setActiveTab("QUIZ")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === "QUIZ"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            <FileQuestion className="h-3.5 w-3.5 text-amber-500" />
            MCQ / Quiz (MBA)
          </button>
          {codingEnabled && (
            <button
              onClick={() => setActiveTab("CODING")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === "CODING"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Code2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Coding (Eng)
            </button>
          )}
          <button
            onClick={() => setActiveTab("VIDEO")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === "VIDEO"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            <Video className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            Video Interview
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title or mandate..."
            className="w-full pl-9 pr-4 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      {/* Content Area */}
      {isLoading ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-16 flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-700 dark:text-emerald-400 mb-3" />
          <p className="text-sm font-medium">Loading assessments...</p>
        </div>
      ) : filteredAssessments.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-16 text-center">
          <div className="h-14 w-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto mb-4">
            <Code2 className="h-7 w-7" />
          </div>
          <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg mb-1">No assessments found</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-6">
            Get started by creating your first in-platform assessment. Candidates will complete it directly on QuestEdge.
          </p>
          <Link
            href="/assessments/create"
            className="inline-flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors"
          >
            <Plus className="h-4 w-4" />
            Create Your First Assessment
          </Link>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600 dark:text-slate-400">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3.5 px-6">Assessment</th>
                  <th className="py-3.5 px-4">Type</th>
                  <th className="py-3.5 px-4">Mandate Role</th>
                  <th className="py-3.5 px-4">Duration</th>
                  <th className="py-3.5 px-4">Pass Cutoff</th>
                  <th className="py-3.5 px-4">Attempts</th>
                  <th className="py-3.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-xs">
                {filteredAssessments.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => router.push(`/assessments/${a.id}`)}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                  >
                    <td className="py-4 px-6">
                      <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                        <Link
                          href={`/assessments/${a.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded"
                        >
                          {a.title}
                        </Link>
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 line-clamp-1">
                        {a.description || "No description provided"}
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                          a.type === "CODING"
                            ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                            : a.type === "QUIZ"
                            ? "bg-amber-100/80 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800/70"
                            : "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800"
                        }`}
                      >
                        {a.type === "CODING" && <Code2 className="h-3 w-3" />}
                        {a.type === "QUIZ" && <FileQuestion className="h-3 w-3" />}
                        {a.type === "VIDEO_INTERVIEW" && <Video className="h-3 w-3" />}
                        {a.type === "VIDEO_INTERVIEW" ? "VIDEO" : a.type}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-slate-700 dark:text-slate-300">
                      {a.mandate?.title || <span className="text-slate-400 dark:text-slate-500 italic">General / Standalone</span>}
                    </td>
                    <td className="py-4 px-4 text-slate-700 dark:text-slate-300 tabular-nums">
                      <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                        <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                        {a.durationMinutes} mins
                      </span>
                    </td>
                    <td className="py-4 px-4 text-slate-700 dark:text-slate-300 tabular-nums">
                      <span className="font-semibold">{a.passingPercentage}%</span>
                      <span className="text-slate-400 dark:text-slate-500 text-[10px] ml-1">({a.totalPoints} pts)</span>
                    </td>
                    <td className="py-4 px-4 tabular-nums">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-200">
                        <Users className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                        {a._count?.attempts || 0}
                      </span>
                    </td>
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => setSelectedForInvite(a)}
                          disabled={a.type === "CODING" && !codingEnabled}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-800 dark:text-emerald-300 text-xs font-bold transition-colors flex items-center gap-1"
                          title={a.type === "CODING" && !codingEnabled ? "Coding execution disabled until post-launch" : "Invite Candidate"}
                        >
                          <Send className="h-3 w-3" />
                          {a.type === "CODING" && !codingEnabled ? "Post-Launch" : "Invite"}
                        </button>

                        <Link
                          href={`/assessments/${a.id}/analytics`}
                          className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          title="View Scorecards & Analytics"
                        >
                          <BarChart3 className="h-4 w-4" />
                        </Link>

                        <button
                          onClick={(e) => handleDelete(a.id, e)}
                          className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors"
                          title="Delete Assessment"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Video Interviews Section */}
      {(activeTab === "ALL" || activeTab === "VIDEO") && (
        <div className="space-y-4 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Video className="h-5 w-5 text-teal-700 dark:text-teal-300" />
                Live Video Interview Rooms
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Zero-setup WebRTC interview rooms with real-time scoring dossier.
              </p>
            </div>
            <button
              onClick={() => setIsScheduleVideoOpen(true)}
              className="px-3.5 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 border border-teal-200 dark:border-teal-800 text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Schedule Room
            </button>
          </div>

          {interviews.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center">
              <div className="h-12 w-12 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 flex items-center justify-center mx-auto mb-3">
                <Video className="h-6 w-6" />
              </div>
              <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm">No video interviews scheduled yet</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                Schedule a real-time WebRTC video interview room for candidates with an embedded evaluation scorecard.
              </p>
              <button
                onClick={() => setIsScheduleVideoOpen(true)}
                className="inline-flex items-center gap-1.5 bg-teal-700 hover:bg-teal-800 text-white font-semibold px-3.5 py-2 rounded-xl text-xs transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Schedule First Video Room
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {interviews.map((iv) => (
                <div
                  key={iv.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3 hover:border-slate-300 transition-all flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                          iv.status === "COMPLETED"
                            ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                            : iv.status === "IN_PROGRESS"
                            ? "bg-amber-100/80 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800/70"
                            : iv.status === "CANCELLED"
                            ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
                            : "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800"
                        }`}
                      >
                        {iv.status}
                      </span>
                      <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
                        {new Date(iv.scheduledAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                        {iv.candidateProfile?.name || "Candidate"}
                      </h4>
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        {iv.candidateProfile?.email || "No email specified"}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Interviewer: {iv.interviewer?.name || iv.interviewer?.email || "Assigned Team Member"}
                      </p>
                    </div>

                    {iv.status === "COMPLETED" && (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">Evaluation:</span>
                        <div className="flex items-center gap-1.5 font-bold">
                          {iv.overallRating && (
                            <span className="text-emerald-700 dark:text-emerald-400">{iv.overallRating}/10</span>
                          )}
                          {iv.recommendation && (
                            <span className="text-slate-800 dark:text-slate-200 text-[11px]">({iv.recommendation})</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                    <button
                      onClick={(e) => copyCandidateLink(iv.candidateAccessToken, e)}
                      className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors flex items-center gap-1"
                      title="Copy candidate join link"
                    >
                      {copiedVideoToken === iv.candidateAccessToken ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-emerald-700 dark:text-emerald-400 text-[11px]">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          <span className="text-[11px]">Copy Link</span>
                        </>
                      )}
                    </button>

                    <Link
                      href={`/assessments/video/${iv.id}`}
                      className="flex-1 bg-teal-700 hover:bg-teal-800 text-white font-semibold py-2 px-3 rounded-xl text-xs text-center transition-colors flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <Video className="h-3.5 w-3.5" />
                      {iv.status === "COMPLETED" ? "View Room & Notes" : "Enter Room"}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Invite Modal */}
      {selectedForInvite && (
        <InviteModal
          assessment={selectedForInvite}
          isOpen={Boolean(selectedForInvite)}
          onClose={() => setSelectedForInvite(null)}
        />
      )}

      {/* Schedule Video Interview Modal */}
      <ScheduleVideoModal
        isOpen={isScheduleVideoOpen}
        onClose={() => setIsScheduleVideoOpen(false)}
        onCreated={(newIv) => setInterviews((prev) => [newIv, ...prev])}
      />
      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={confirmDeleteAssessment}
        variant="danger"
        title="Delete assessment?"
        description="Are you sure you want to delete this assessment? Candidate attempt history tied to it will be removed."
        confirmLabel="Delete"
        loading={deleting}
      />
    </div>
  );
}

