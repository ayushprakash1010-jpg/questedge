"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  X,
  Mail,
  Phone,
  MapPin,
  Briefcase,
  Pause,
  ArrowRight,
  Sparkles,
  XCircle,
  CheckCircle2,
  Clock,
  FileText,
  ExternalLink,
  Plus,
  MoreHorizontal,
  GraduationCap,
  Heart,
  Copy,
  Check,
  Printer,
  Download,
  AlertTriangle,
  Video,
  ClipboardCheck,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";
import { FeedbackDisplay } from "./feedback-display";
import { FeedbackForm } from "./feedback-form";
import { DecisionModal } from "./decision-modal";
import { CreateOfferDialog } from "@/components/offers/create-offer-dialog";
import { InviteModal } from "@/components/assessments/invite-modal";
import { ScheduleVideoModal } from "@/components/assessments/schedule-video-modal";
import { fetchAssessments, type HiringAssessment } from "@/lib/assessment-api";
import { toast } from "@/components/ui/toaster";
import { Dialog } from "@/components/ui/dialog";
import { readResponseError } from "@/lib/api";
import { useFocusTrap } from "@/hooks/use-focus-trap";

// Candidate detail surface — design-system-v2/ui-kit/04-Candidate-Detail.html.
// Rendered as a wide right-edge drawer (max-w-7xl) so the two-column layout
// from the mockup fits without breaking the kanban-launch flow it slots into.

interface StageHistoryItem {
  id: string;
  stageId: string;
  enteredAt: string;
  exitedAt: string | null;
  outcome: string | null;
  stage: { id: string; name: string; stageType: string };
}

interface ApplicationDetail {
  id: string;
  status: string;
  appliedAt: string;
  stageEnteredAt: string;
  completedAt: string | null;
  rejectionReason: string | null;
  selectionNotes: string | null;
  totalScore: string | null;
  aiSummary: string | null;
  aiMatchScore: string | null;
  aiMatchSummary: string | null;
  coverLetter: string | null;
  candidate: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    location?: string | null;
    source: string;
    currentCompany: string | null;
    currentRole: string | null;
    experienceYears: string | null;
    expectedCtc: string | null;
    currentCtc?: string | null;
    noticePeriodDays: number | null;
    notes: string | null;
    education?: string | null;
    resumeUrl?: string | null;
  };
  hiringPlan: { id: string; title: string; department: string; designation: string };
  mandateId?: string | null;
  mandate?: { id: string; title: string } | null;
  currentStage: { id: string; name: string; stageType: string } | null;
  stageHistory: StageHistoryItem[];
  offer?: { id: string; status: string } | null;
  decision?: {
    id: string;
    decision: string;
    offerCtc: string | null;
    offerDesignation: string | null;
    joiningDate: string | null;
  } | null;
}

interface StageDef {
  id: string;
  name: string;
  stageOrder: number;
}

const sourceLabel: Record<string, string> = {
  REFERRAL: "Referral",
  JOB_BOARD: "Job Board",
  DIRECT: "Direct",
  AGENCY: "Agency",
  INTERNAL: "Internal",
  RECRUITER_DIRECT: "Talent Scout (Self-Applied)",
};

const KNOWN_CHANNEL_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  linkedin_easy_apply: "LinkedIn Easy Apply",
  linkedin_dm: "LinkedIn DM",
  whatsapp: "WhatsApp",
  x: "X",
  twitter: "X",
  email: "Email",
  qr_code: "QR Code",
  social_post: "Social Post",
  device_share: "Share Sheet",
  questedge: "Direct Link",
  direct: "Direct",
  job_board: "Job Board",
};

const ATTRIBUTION_LINE_RE = /^\[Attribution(?::[a-zA-Z0-9_-]{1,64})?\]\s/;

function stripAttributionLines(notes: string | null | undefined): string {
  if (!notes) return "";
  return notes
    .split(/\r?\n/)
    .filter((line) => !ATTRIBUTION_LINE_RE.test(line.trim()))
    .join("\n")
    .trim();
}

function getDisplaySourceLabel(app: Pick<ApplicationDetail, "candidate" | "mandateId">): string {
  const rawNotes = app.candidate.notes || "";
  const lines = rawNotes.split(/\r?\n/).map((l) => l.trim());
  const scopedPrefix = app.mandateId ? `[Attribution:${app.mandateId}] ` : null;
  const matchedLine =
    (scopedPrefix && lines.find((l) => l.startsWith(scopedPrefix))) ||
    lines.find((l) => l.startsWith("[Attribution] "));
  if (matchedLine) {
    const body = matchedLine.slice(matchedLine.indexOf("]") + 1).trim();
    const sourcePart = body
      .split("|")
      .map((p) => p.trim())
      .find((p) => p.toLowerCase().startsWith("source:"));
    if (sourcePart) {
      const key = sourcePart.slice(sourcePart.indexOf(":") + 1).trim().toLowerCase();
      if (KNOWN_CHANNEL_LABELS[key]) return KNOWN_CHANNEL_LABELS[key];
      if (key) {
        return key
          .split(/[_-]+/)
          .filter(Boolean)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ");
      }
    }
  }
  return sourceLabel[app.candidate.source] ?? app.candidate.source;
}

const statusPillClass: Record<string, string> = {
  ACTIVE: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/60",
  SELECTED: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60",
  REJECTED: "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border-red-200 dark:border-red-900/60",
  ON_HOLD: "bg-amber-100 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-900/60",
  WITHDRAWN: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
};

const statusDotClass: Record<string, string> = {
  ACTIVE: "bg-emerald-500",
  SELECTED: "bg-emerald-600",
  REJECTED: "bg-red-500",
  ON_HOLD: "bg-amber-500",
  WITHDRAWN: "bg-slate-400",
};

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatINR(value: string | null | undefined): string | null {
  if (!value) return null;
  const num = Number(value);
  if (Number.isNaN(num)) return null;
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(1)} L`;
  return `₹${num.toLocaleString("en-IN")}`;
}

function formatRelativeDate(d: string): string {
  return new Date(d).toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

interface InterviewQuestion {
  id?: number | string;
  category: string;
  question: string;
  rationale: string;
  idealAnswerRubric: string;
  redFlags: string;
}

interface InterviewQuestionsData {
  source: string;
  candidateName: string;
  roleTitle: string;
  stageName: string;
  questions: InterviewQuestion[];
}

function escapeHtml(str: string | null | undefined): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function printCandidateScorecard(app: ApplicationDetail) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return;
  const overall = app.totalScore
    ? Math.round(Number(app.totalScore))
    : app.aiMatchScore
      ? Math.round(Number(app.aiMatchScore))
      : null;

  const html = `<!DOCTYPE html>
<html>
<head>
  <title>Candidate Scorecard - ${escapeHtml(app.candidate.name)}</title>
  <style>
    @page { size: A4; margin: 15mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      line-height: 1.5;
      font-size: 13px;
      margin: 0;
      padding: 24px;
      background: #fff;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0F4D2A;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .logo {
      font-size: 20px;
      font-weight: 800;
      color: #0F4D2A;
      letter-spacing: -0.5px;
    }
    .logo span { color: #4EA855; }
    .doc-meta { text-align: right; font-size: 11px; color: #64748b; }
    .title-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 18px;
    }
    .cand-name { font-size: 22px; font-weight: 700; color: #0f172a; margin: 0 0 4px 0; }
    .cand-sub { font-size: 13px; color: #475569; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      background: #e8f1ec;
      color: #0e3f2b;
    }
    .score-banner {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 18px;
      margin-bottom: 18px;
      display: flex;
      align-items: center;
      gap: 18px;
    }
    .score-circle {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: linear-gradient(135deg, #047857, #0f766e);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
    .card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 14px;
      background: #fff;
    }
    .card h4 {
      margin: 0 0 10px 0;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #64748b;
    }
    .field-row { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px dashed #f1f5f9; font-size: 12px; }
    .field-label { color: #64748b; }
    .field-val { font-weight: 600; color: #1e293b; }
    .timeline { margin-top: 10px; }
    .timeline-item { padding: 6px 0; border-left: 2px solid #cbd5e1; padding-left: 14px; position: relative; }
    .timeline-item::before {
      content: '';
      position: absolute;
      left: -5px;
      top: 10px;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #047857;
    }
    .footer {
      margin-top: 32px;
      border-top: 1px solid #e2e8f0;
      padding-top: 12px;
      text-align: center;
      font-size: 11px;
      color: #94a3b8;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo">Quest<span>Edge</span></div>
    <div class="doc-meta">
      <div>CONFIDENTIAL EVALUATION SCORECARD</div>
      <div>Generated on ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>
    </div>
  </div>

  <div class="title-row">
    <div>
      <h1 class="cand-name">${escapeHtml(app.candidate.name)}</h1>
      <div class="cand-sub">${escapeHtml(app.hiringPlan.designation)} · ${escapeHtml(app.hiringPlan.department)}</div>
      <div style="margin-top: 4px; font-size: 12px; color: #64748b;">
        ${escapeHtml(app.candidate.email)} ${app.candidate.phone ? `· ${escapeHtml(app.candidate.phone)}` : ""} ${app.candidate.location ? `· ${escapeHtml(app.candidate.location)}` : ""}
      </div>
    </div>
    <div class="badge">${escapeHtml(app.status)}</div>
  </div>

  <div class="score-banner">
    <div class="score-circle">${overall ?? "—"}</div>
    <div>
      <div style="font-weight: 700; font-size: 14px; color: #1e293b;">
        ${overall !== null ? (overall >= 80 ? "Strong Candidate Fit" : overall >= 60 ? "Qualified Candidate Fit" : "Candidate Evaluation in Progress") : "Score Calculation Pending"}
      </div>
      <div style="font-size: 12px; color: #475569; margin-top: 3px;">
        ${escapeHtml(app.aiMatchSummary || app.aiSummary || "Candidate background evaluated against specific role requirements and skills.")}
      </div>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <h4>Candidate Background</h4>
      <div class="field-row"><span class="field-label">Current Role</span><span class="field-val">${escapeHtml(app.candidate.currentRole || "—")}</span></div>
      <div class="field-row"><span class="field-label">Current Company</span><span class="field-val">${escapeHtml(app.candidate.currentCompany || "—")}</span></div>
      <div class="field-row"><span class="field-label">Experience</span><span class="field-val">${app.candidate.experienceYears ? `${app.candidate.experienceYears} Years` : "—"}</span></div>
      <div class="field-row"><span class="field-label">Notice Period</span><span class="field-val">${app.candidate.noticePeriodDays ? `${app.candidate.noticePeriodDays} Days` : "—"}</span></div>
      <div class="field-row"><span class="field-label">Expected CTC</span><span class="field-val">${formatINR(app.candidate.expectedCtc) || "—"}</span></div>
    </div>

    <div class="card">
      <h4>Hiring Mandate Details</h4>
      <div class="field-row"><span class="field-label">Mandate Title</span><span class="field-val">${escapeHtml(app.hiringPlan.title)}</span></div>
      <div class="field-row"><span class="field-label">Department</span><span class="field-val">${escapeHtml(app.hiringPlan.department)}</span></div>
      <div class="field-row"><span class="field-label">Current Stage</span><span class="field-val">${escapeHtml(app.currentStage?.name || "Active Pipeline")}</span></div>
      <div class="field-row"><span class="field-label">Candidate Source</span><span class="field-val">${escapeHtml(app.candidate.source)}</span></div>
      <div class="field-row"><span class="field-label">Applied Date</span><span class="field-val">${new Date(app.appliedAt).toLocaleDateString()}</span></div>
    </div>
  </div>

  ${app.stageHistory && app.stageHistory.length > 0 ? `
  <div class="card" style="margin-bottom: 18px;">
    <h4>Interview Progression History</h4>
    <div class="timeline">
      ${app.stageHistory.map(h => `
        <div class="timeline-item">
          <div style="font-weight: 600; color: #1e293b;">${escapeHtml(h.stage.name)} ${h.outcome ? `— <span style="color:#047857;">${escapeHtml(h.outcome)}</span>` : ""}</div>
          <div style="font-size: 11px; color: #64748b;">
            Entered: ${new Date(h.enteredAt).toLocaleDateString()} ${h.exitedAt ? `· Completed: ${new Date(h.exitedAt).toLocaleDateString()}` : "· Active / In Progress"}
          </div>
        </div>
      `).join("")}
    </div>
  </div>
  ` : ""}

  ${stripAttributionLines(app.candidate.notes) ? `
  <div class="card">
    <h4>Internal Evaluation Notes</h4>
    <p style="margin: 0; font-size: 12px; color: #334155; white-space: pre-wrap;">${escapeHtml(stripAttributionLines(app.candidate.notes))}</p>
  </div>
  ` : ""}

  <div class="footer">
    QuestEdge Enterprise Talent Platform · Client-Ready Assessment Scorecard
  </div>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 400);
}

export function CandidateSheet({
  applicationId,
  planId,
  mandateId,
  mandateTitle,
  onClose,
  onUpdated,
}: {
  applicationId: string;
  planId: string;
  mandateId?: string;
  mandateTitle?: string;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [app, setApp] = useState<ApplicationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [acting, setActing] = useState(false);
  const [stages, setStages] = useState<StageDef[]>([]);
  const [showDecisionModal, setShowDecisionModal] = useState(false);
  const [showCreateOffer, setShowCreateOffer] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [showAssessmentPicker, setShowAssessmentPicker] = useState(false);
  const [availableAssessments, setAvailableAssessments] = useState<HiringAssessment[]>([]);
  const [loadingAssessments, setLoadingAssessments] = useState(false);
  const [selectedAssessmentForInvite, setSelectedAssessmentForInvite] = useState<HiringAssessment | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const drawerRef = useFocusTrap<HTMLDivElement>({ isOpen: true, onClose });
  const [savingNote, setSavingNote] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [questionsData, setQuestionsData] = useState<InterviewQuestionsData | null>(null);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [copiedQuestionId, setCopiedQuestionId] = useState<number | string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const fetchQuestions = useCallback(async () => {
    setLoadingQuestions(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/interview-questions`, {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const data = await res.json();
        setQuestionsData(data);
      } else {
        toast.error(await readResponseError(res, "Failed to generate interview questions"));
      }
    } catch (err: any) {
      toast.error(
        err?.name === "TimeoutError"
          ? "Question generation timed out. Please click Generate again."
          : "Failed to generate interview questions"
      );
    } finally {
      setLoadingQuestions(false);
    }
  }, [applicationId]);

  const copyQuestionText = (text: string, id: number | string) => {
    navigator.clipboard.writeText(text);
    setCopiedQuestionId(id);
    setTimeout(() => setCopiedQuestionId(null), 2000);
  };

  const copyAllQuestions = () => {
    if (!questionsData) return;
    const formatted = questionsData.questions
      .map(
        (q, idx) =>
          `Q${idx + 1} [${q.category}]:\n${q.question}\n\nRationale: ${q.rationale}\nIdeal Rubric: ${q.idealAnswerRubric}\nRed Flags: ${q.redFlags}`
      )
      .join("\n\n---\n\n");
    navigator.clipboard.writeText(formatted);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2000);
  };

  const fetchDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/applications/${applicationId}`);
      if (res.ok) setApp(await res.json());
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  const fetchStages = useCallback(async () => {
    try {
      const res = await fetch(`/api/hiring-plans/${planId}/stages`);
      if (res.ok) {
        const data = await res.json();
        setStages(
          Array.isArray(data)
            ? data.map((s: { id: string; name: string; stageOrder: number }) => ({
                id: s.id,
                name: s.name,
                stageOrder: s.stageOrder,
              }))
            : []
        );
      }
    } catch {
      // ignore
    }
  }, [planId]);

  useEffect(() => {
    fetchDetail();
    fetchStages();
  }, [fetchDetail, fetchStages]);

  const currentOrder = useMemo(() => {
    if (!app?.currentStage) return undefined;
    return stages.find((s) => s.id === app.currentStage!.id)?.stageOrder;
  }, [app, stages]);

  const nextStage = useMemo(() => {
    if (currentOrder === undefined) return null;
    return stages.find((s) => s.stageOrder === currentOrder + 1) ?? null;
  }, [currentOrder, stages]);

  const handleOpenAssessmentPicker = async () => {
    setShowAssessmentPicker(true);
    setLoadingAssessments(true);
    try {
      const list = await fetchAssessments();
      setAvailableAssessments(Array.isArray(list) ? list : []);
    } catch {
      setAvailableAssessments([]);
    } finally {
      setLoadingAssessments(false);
    }
  };

  const handleMoveToStage = async (targetStageId: string) => {
    setActing(true);
    try {
      await fetch(`/api/applications/${applicationId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetStageId }),
      });
      fetchDetail();
      onUpdated();
    } catch {
      // ignore
    } finally {
      setActing(false);
    }
  };

  const handleMoveToNext = async () => {
    if (!nextStage) return;
    await handleMoveToStage(nextStage.id);
  };

  const handleStatus = async (status: string, reason?: string) => {
    setActing(true);
    try {
      await fetch(`/api/applications/${applicationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, reason }),
      });
      setShowRejectDialog(false);
      fetchDetail();
      onUpdated();
    } catch {
      // ignore
    } finally {
      setActing(false);
    }
  };

  const handleSaveNote = async () => {
    const trimmed = noteDraft.trim();
    if (!trimmed || !app) return;
    setSavingNote(true);
    try {
      const existingVisible = stripAttributionLines(app.candidate.notes);
      const nextNotes = existingVisible
        ? `${existingVisible}\n${trimmed}`
        : trimmed;
      const res = await fetch(`/api/candidates/${app.candidate.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: nextNotes }),
      });
      if (res.ok) {
        setNoteDraft("");
        fetchDetail();
      }
    } catch {
      // ignore
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Overlay */}
      <div
        className="flex-1 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sheet */}
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={app ? `Candidate evaluation: ${app.candidate.name}` : "Candidate evaluation drawer"}
        tabIndex={-1}
        className="flex h-full w-full max-w-7xl flex-col overflow-hidden border-l border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 shadow-2xl outline-none"
      >
        {loading || !app ? (
          <div className="flex h-full items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-700 border-t-transparent" />
          </div>
        ) : (
          <>
            {/* Top bar */}
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-3">
              <nav className="flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
                <span>{mandateTitle || app.mandate?.title ? "Mandates" : "Hiring Plans"}</span>
                <span className="text-slate-300">/</span>
                <span>{mandateTitle || app.mandate?.title || app.hiringPlan.title}</span>
                <span className="text-slate-300">/</span>
                <span>Pipeline</span>
                <span className="text-slate-300">/</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {app.candidate.name}
                </span>
              </nav>
              <button
                onClick={onClose}
                aria-label="Close candidate evaluation drawer"
                className="rounded-md p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex flex-1 overflow-hidden">
              {/* Main content */}
              <div className="flex-1 overflow-y-auto px-6 py-6">
                <HeroCard
                  app={app}
                  stages={stages}
                  onMoveToNext={handleMoveToNext}
                  onMoveToStage={handleMoveToStage}
                  onResumeFromHold={() => handleStatus("ACTIVE")}
                  onPutOnHold={() => handleStatus("ON_HOLD")}
                  onReject={() => setShowRejectDialog(true)}
                  onMakeDecision={() => setShowDecisionModal(true)}
                  onCreateOffer={() => setShowCreateOffer(true)}
                  onOpenAiQuestions={() => setActiveTab("ai-questions")}
                  onSendAssessment={handleOpenAssessmentPicker}
                  onScheduleVideo={() => setShowVideoModal(true)}
                  onExportScorecard={() => printCandidateScorecard(app)}
                  hasNextStage={!!nextStage}
                  acting={acting}
                />

                {/* Reject inline dialog */}
                {showRejectDialog && (
                  <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-4">
                    <p className="text-sm font-medium text-red-900 dark:text-red-200">
                      Reject Candidate
                    </p>
                    <Textarea
                      className="mt-2"
                      placeholder="Reason for rejection (optional)"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                    <div className="mt-2 flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => handleStatus("REJECTED", rejectReason)}
                        disabled={acting}
                      >
                        Confirm Reject
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setShowRejectDialog(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-6">
                  <TabsList>
                    <TabsTrigger value="overview">Overview</TabsTrigger>
                    <TabsTrigger value="ai-questions" className="gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-purple-500" />
                      AI Questions
                      {questionsData && (
                        <span className="ml-1 rounded-full bg-emerald-100 dark:bg-emerald-900/40 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                          {questionsData.questions.length}
                        </span>
                      )}
                    </TabsTrigger>
                    <TabsTrigger value="feedback">Feedback &amp; Score</TabsTrigger>
                    {app.currentStage && app.status === "ACTIVE" && (
                      <TabsTrigger value="give-feedback">Give Feedback</TabsTrigger>
                    )}
                  </TabsList>

                  <TabsContent value="overview" className="space-y-4">
                    {/* Quick Snapshot Strip */}
                    <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-3 shadow-xs">
                      <div className="px-4">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Experience
                        </p>
                        <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {app.candidate.experienceYears !== null &&
                          app.candidate.experienceYears !== undefined &&
                          String(app.candidate.experienceYears).trim() !== ""
                            ? `${app.candidate.experienceYears} yrs`
                            : "—"}
                        </p>
                      </div>
                      <div className="px-4">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Notice period
                        </p>
                        <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {app.candidate.noticePeriodDays !== null &&
                          app.candidate.noticePeriodDays !== undefined
                            ? app.candidate.noticePeriodDays === 0
                              ? "Immediate"
                              : `${app.candidate.noticePeriodDays} days`
                            : "—"}
                        </p>
                      </div>
                      <div className="px-4">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Expected CTC
                        </p>
                        <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatINR(app.candidate.expectedCtc) || "—"}
                        </p>
                      </div>
                    </div>

                    {/* Profile + Scorecard side-by-side on lg */}
                    <div className="grid gap-4 lg:grid-cols-2">
                      <ProfileCard app={app} />
                      <ScorecardCard
                        app={app}
                        onExport={() => printCandidateScorecard(app)}
                      />
                    </div>

                    {/* Interview History Timeline */}
                    <InterviewHistoryCard app={app} />

                    {/* Cover Letter */}
                    {app.coverLetter && (
                      <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Cover Letter
                        </h3>
                        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                          {app.coverLetter}
                        </p>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="ai-questions">
                    <AiQuestionsTab
                      app={app}
                      questionsData={questionsData}
                      loading={loadingQuestions}
                      onGenerate={fetchQuestions}
                      onCopyQuestion={copyQuestionText}
                      copiedQuestionId={copiedQuestionId}
                      onCopyAll={copyAllQuestions}
                      copiedAll={copiedAll}
                    />
                  </TabsContent>

                  <TabsContent value="feedback">
                    <FeedbackDisplay
                      applicationId={app.id}
                      aiSummary={app.aiSummary}
                      totalScore={app.totalScore}
                      onUpdated={fetchDetail}
                    />
                  </TabsContent>

                  {app.currentStage && app.status === "ACTIVE" && (
                    <TabsContent value="give-feedback">
                      <FeedbackForm
                        applicationId={app.id}
                        stageId={app.currentStage.id}
                        stageName={app.currentStage.name}
                        candidateName={app.candidate.name}
                        roleName={app.hiringPlan.designation}
                        skills={[]}
                        onSubmitted={() => {
                          fetchDetail();
                        }}
                      />
                    </TabsContent>
                  )}
                </Tabs>
              </div>

              {/* Right rail */}
              <aside className="hidden w-[340px] shrink-0 overflow-y-auto border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 lg:block">
                <PipelineStageList
                  stages={stages}
                  history={app.stageHistory}
                  currentStageId={app.currentStage?.id ?? null}
                />
                <DocumentsSection app={app} />
                <NotesSection
                  candidateNotes={app.candidate.notes}
                  noteDraft={noteDraft}
                  onChangeDraft={setNoteDraft}
                  onSave={handleSaveNote}
                  saving={savingNote}
                />
              </aside>
            </div>

            {/* Sticky Bottom Quick-Decision Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                {app.status === "ACTIVE" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowRejectDialog(true)}
                    disabled={acting}
                    className="text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowVideoModal(true)}
                  disabled={acting}
                >
                  <Video className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  Schedule Video
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleOpenAssessmentPicker}
                  disabled={acting}
                >
                  <ClipboardCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  Send Assessment
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {app.status === "ACTIVE" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowDecisionModal(true)}
                    disabled={acting}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Make Decision
                  </Button>
                )}
                {app.status === "ACTIVE" && nextStage ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleMoveToNext}
                    disabled={acting}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    {nextStage.name}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : app.status === "ON_HOLD" ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleStatus("ACTIVE")}
                    disabled={acting}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    Resume Active
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : app.status === "SELECTED" && !app.offer ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setShowCreateOffer(true)}
                    disabled={acting}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Create Offer
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>

      {showDecisionModal && app && (
        <DecisionModal
          applicationId={app.id}
          candidateName={app.candidate.name}
          roleName={app.hiringPlan.designation}
          onDecisionMade={() => {
            fetchDetail();
            onUpdated();
          }}
          onClose={() => setShowDecisionModal(false)}
        />
      )}

      {app && (
        <CreateOfferDialog
          open={showCreateOffer}
          preselectedApplicationId={app.id}
          onClose={() => setShowCreateOffer(false)}
          onCreated={() => {
            setShowCreateOffer(false);
            fetchDetail();
            onUpdated();
          }}
        />
      )}

      {app && (
        <ScheduleVideoModal
          isOpen={showVideoModal}
          onClose={() => setShowVideoModal(false)}
          defaultEmail={app.candidate.email}
          defaultName={app.candidate.name}
          applicationId={app.id}
          pipelineStageId={app.currentStage?.id}
          mandateId={mandateId || app.mandate?.id || app.mandateId || undefined}
        />
      )}

      {showAssessmentPicker && (
        <Dialog
          aria-labelledby="assessment-picker-title"
          onClose={() => setShowAssessmentPicker(false)}
          className="z-[70] bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 id="assessment-picker-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">Send Assessment Invite</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Choose an assessment for {app?.candidate.name}</p>
              </div>
              <button
                aria-label="Close"
                type="button"
                onClick={() => setShowAssessmentPicker(false)}
                className="rounded-md p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingAssessments ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">Loading assessments...</div>
            ) : availableAssessments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">No assessments created yet.</p>
                <Link href="/assessments/create">
                  <Button size="sm">
                    <Plus className="h-3.5 w-3.5" /> Create Assessment
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2">
                {availableAssessments.map((assess) => (
                  <button
                    key={assess.id}
                    type="button"
                    onClick={() => {
                      setShowAssessmentPicker(false);
                      setSelectedAssessmentForInvite(assess);
                    }}
                    className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-left hover:border-emerald-300 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{assess.title}</p>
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
        </Dialog>
      )}

      {selectedAssessmentForInvite && app && (
        <InviteModal
          assessment={selectedAssessmentForInvite}
          isOpen={true}
          onClose={() => setSelectedAssessmentForInvite(null)}
          defaultCandidateEmail={app.candidate.email}
          defaultCandidateName={app.candidate.name}
          applicationId={app.id}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Hero card
// ─────────────────────────────────────────────────────────────────────────

function HeroCard({
  app,
  stages,
  onMoveToNext,
  onMoveToStage,
  onResumeFromHold,
  onPutOnHold,
  onReject,
  onMakeDecision,
  onCreateOffer,
  onOpenAiQuestions,
  onSendAssessment,
  onScheduleVideo,
  onExportScorecard,
  hasNextStage,
  acting,
}: {
  app: ApplicationDetail;
  stages: StageDef[];
  onMoveToNext: () => void;
  onMoveToStage: (stageId: string) => void;
  onResumeFromHold: () => void;
  onPutOnHold: () => void;
  onReject: () => void;
  onMakeDecision: () => void;
  onCreateOffer: () => void;
  onOpenAiQuestions: () => void;
  onSendAssessment: () => void;
  onScheduleVideo: () => void;
  onExportScorecard: () => void;
  hasNextStage: boolean;
  acting: boolean;
}) {
  const isActive = app.status === "ACTIVE";
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const aiMatchPct =
    app.aiMatchScore && Number(app.aiMatchScore) > 0
      ? Math.round(Number(app.aiMatchScore))
      : app.totalScore && Number(app.totalScore) > 0
      ? Math.round(Number(app.totalScore))
      : null;

  return (
    <div className="overflow-visible rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      {/* Banner with subtle dot pattern */}
      <div className="relative h-14 overflow-hidden rounded-t-2xl bg-gradient-to-br from-emerald-50 dark:from-emerald-950/40 to-teal-50 dark:to-teal-950/40">
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              "radial-gradient(circle, #047857 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        />
      </div>

      <div className="relative px-6 pb-5">
        {/* Avatar overlap + status pills */}
        <div className="flex items-end justify-between gap-2">
          <div className="relative -mt-7 inline-block">
            <Avatar
              size="xl"
              className="h-14 w-14 border-[3px] border-white dark:border-slate-900 text-lg font-bold shadow-md"
            >
              <AvatarFallback>{getInitials(app.candidate.name)}</AvatarFallback>
            </Avatar>
            {isActive && (
              <span className="absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 bg-emerald-500" />
            )}
          </div>

          <div className="flex items-center flex-wrap gap-2 pt-2.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                statusPillClass[app.status] ??
                  "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  statusDotClass[app.status] ?? "bg-slate-400"
                )}
              />
              {app.status.replace("_", " ")}
            </span>
            {app.currentStage && (
              <span className="rounded-full border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                {app.currentStage.name}
              </span>
            )}
            <div className="relative">
              <button
                type="button"
                aria-label="Move to stage"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setStageMenuOpen((v) => !v);
                }}
                className="rounded-md border border-slate-200 dark:border-slate-800 p-1.5 text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300"
                title="Jump to stage"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {stageMenuOpen && isActive && stages.length > 0 && (
                <div className="absolute right-0 mt-1 w-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-1 shadow-lg z-30">
                  <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Jump to Stage
                  </p>
                  {[...stages]
                    .sort((a, b) => a.stageOrder - b.stageOrder)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={s.id === app.currentStage?.id || acting}
                        onClick={() => {
                          setStageMenuOpen(false);
                          onMoveToStage(s.id);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-800 dark:hover:text-emerald-300 disabled:opacity-40"
                      >
                        {s.stageOrder}. {s.name}
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Name + role + AI match badge */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {app.candidate.name}
          </h2>
          {aiMatchPct !== null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
              <Sparkles className="h-3 w-3 text-purple-600 dark:text-purple-400" />
              {aiMatchPct}% AI Match
            </span>
          )}
        </div>
        {(app.candidate.currentRole || app.candidate.currentCompany) && (
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {[app.candidate.currentRole, app.candidate.currentCompany]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}

        {/* Meta row */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
          <MetaItem icon={Mail}>{app.candidate.email}</MetaItem>
          {app.candidate.phone && (
            <MetaItem icon={Phone}>{app.candidate.phone}</MetaItem>
          )}
          {app.candidate.location && (
            <MetaItem icon={MapPin}>{app.candidate.location}</MetaItem>
          )}
          {app.candidate.experienceYears && (
            <MetaItem icon={Briefcase}>
              {app.candidate.experienceYears} yrs experience
            </MetaItem>
          )}
          <MetaItem icon={Heart}>
            Source: {getDisplaySourceLabel(app)}
          </MetaItem>
        </div>

        {/* Focused Primary Bar + Overflow Actions Menu */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
          {isActive && hasNextStage && (
            <Button size="sm" onClick={onMoveToNext} disabled={acting} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              <ArrowRight className="h-3.5 w-3.5" />
              Move to Next
            </Button>
          )}
          {isActive && (
            <Button
              size="sm"
              variant="outline"
              onClick={onMakeDecision}
              disabled={acting}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Make Decision
            </Button>
          )}
          {app.status === "ON_HOLD" && (
            <Button size="sm" variant="outline" onClick={onResumeFromHold} disabled={acting}>
              <ArrowRight className="h-3.5 w-3.5" />
              Resume Active
            </Button>
          )}
          {app.status === "SELECTED" && !app.offer && (
            <Button size="sm" onClick={onCreateOffer} disabled={acting} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              <FileText className="h-3.5 w-3.5" />
              Create Offer
            </Button>
          )}
          {app.offer && (
            <Link href={`/offers/${app.offer.id}`}>
              <Button size="sm" variant="outline">
                <ExternalLink className="h-3.5 w-3.5" />
                Offer ({app.offer.status})
              </Button>
            </Link>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={onScheduleVideo}
            className="gap-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Video className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            Schedule Video
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenAiQuestions}
            className="gap-1.5 border-purple-200 dark:border-purple-900/60 bg-purple-50/50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100/50 dark:hover:bg-purple-900/50"
          >
            <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-300" />
            AI Questions
          </Button>

          {/* Overflow menu containing remaining lifecycle & utility actions */}
          <div className="relative ml-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={moreMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setStageMenuOpen(false);
                setMoreMenuOpen((v) => !v);
              }}
              className="gap-1.5 text-slate-700 dark:text-slate-300"
            >
              More actions
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
            {moreMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  aria-hidden="true"
                  onClick={() => setMoreMenuOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-1.5 shadow-lg z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onSendAssessment();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                    Send Assessment
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onExportScorecard();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    Export Scorecard PDF
                  </button>
                  {isActive && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={acting}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onPutOnHold();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Put on Hold
                    </button>
                  )}
                  {app.status === "SELECTED" && (
                    <>
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                      <Link
                        href={`/candidates/${app.id}/joining`}
                        role="menuitem"
                        onClick={() => setMoreMenuOpen(false)}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        Joining Checklist
                      </Link>
                      <Link
                        href="/bgv"
                        role="menuitem"
                        onClick={() => setMoreMenuOpen(false)}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        BGV Check
                      </Link>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {isActive && (
            <Button
              variant="destructive"
              size="sm"
              onClick={onReject}
              disabled={acting}
            >
              <XCircle className="h-3.5 w-3.5" />
              Reject
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function MetaItem({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
      {children}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Profile + Scorecard
// ─────────────────────────────────────────────────────────────────────────

function ProfileCard({ app }: { app: ApplicationDetail }) {
  const c = app.candidate;
  const expectedCtc = formatINR(c.expectedCtc);
  const currentCtc = formatINR(c.currentCtc);

  return (
    <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">Profile</span>
      </div>
      <div className="px-5 py-4">
        <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Background
        </p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="Current Role" value={c.currentRole} />
          <Field label="Company" value={c.currentCompany} />
          <Field
            label="Experience"
            value={
              c.experienceYears !== null &&
              c.experienceYears !== undefined &&
              String(c.experienceYears).trim() !== ""
                ? `${c.experienceYears} years`
                : null
            }
          />
          <Field label="Education" value={c.education} icon={GraduationCap} />
          <Field
            label="Notice Period"
            value={
              c.noticePeriodDays !== null && c.noticePeriodDays !== undefined
                ? c.noticePeriodDays === 0
                  ? "Immediate (0 days)"
                  : `${c.noticePeriodDays} days`
                : null
            }
          />
          <Field label="Expected CTC" value={expectedCtc} />
          {currentCtc && <Field label="Current CTC" value={currentCtc} />}
          <Field label="Applied On" value={formatRelativeDate(app.appliedAt)} />
        </div>
      </div>
    </div>
  );
}

function ScorecardCard({
  app,
  onExport,
}: {
  app: ApplicationDetail;
  onExport?: () => void;
}) {
  const overall = app.totalScore
    ? Math.round(Number(app.totalScore))
    : app.aiMatchScore
      ? Math.round(Number(app.aiMatchScore))
      : null;

  return (
    <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">Scorecard</span>
        <div className="flex items-center gap-2">
          {overall !== null && (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              {app.totalScore ? "From feedback" : "AI match estimate"}
            </span>
          )}
          {onExport && (
            <Button
              variant="outline"
              size="sm"
              onClick={onExport}
              className="h-7 gap-1 px-2 text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              title="Download client-ready scorecard PDF"
            >
              <Download className="h-3 w-3" />
              PDF
            </Button>
          )}
        </div>
      </div>
      <div className="px-5 py-4">
        {overall === null ? (
          <p className="text-sm text-slate-400 dark:text-slate-500">
            No score yet. Submit interview feedback to compute scores.
          </p>
        ) : (
          <div className="flex items-center gap-5">
            <ScoreRing value={overall} />
            <div className="flex-1">
              <p className="text-[11px] text-slate-400 dark:text-slate-500">Overall</p>
              <p className="mt-0.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                {overall >= 80
                  ? "Strong candidate"
                  : overall >= 60
                    ? "Good fit"
                    : "Needs more signal"}
              </p>
              {app.aiMatchSummary && (
                <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {app.aiMatchSummary}
                </p>
              )}
            </div>
          </div>
        )}

        {/* AI assessment card */}
        {app.aiMatchSummary && overall !== null && (
          <div className="mt-4 rounded-xl border border-purple-100 bg-gradient-to-br from-purple-50 to-white dark:border-purple-900/60 dark:from-purple-950/40 dark:to-slate-900 px-4 py-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-purple-600 to-purple-700">
                <Sparkles className="h-2.5 w-2.5 text-white" />
              </span>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                AI Assessment
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {app.aiMatchSummary}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function ScoreRing({ value }: { value: number }) {
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.min(100, Math.max(0, value)) / 100);

  return (
    <div className="relative h-[72px] w-[72px] shrink-0">
      <svg width="72" height="72" viewBox="0 0 72 72" className="-rotate-90">
        <circle
          cx="36"
          cy="36"
          r={radius}
          fill="none"
          className="stroke-slate-100 dark:stroke-slate-800"
          strokeWidth="7"
        />
        <circle
          cx="36"
          cy="36"
          r={radius}
          fill="none"
          stroke="url(#scoreRingGrad)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
        <defs>
          <linearGradient id="scoreRingGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#059669" />
            <stop offset="100%" stopColor="#0f766e" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-lg font-bold text-slate-900 dark:text-slate-100">
        {value}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Interview History
// ─────────────────────────────────────────────────────────────────────────

function InterviewHistoryCard({ app }: { app: ApplicationDetail }) {
  if (!app.stageHistory || app.stageHistory.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-50 px-5 py-3.5">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Interview History
        </span>
      </div>
      <div className="px-5 py-4">
        <ol className="space-y-4">
          {app.stageHistory.map((h, idx) => {
            const exited = h.exitedAt
              ? new Date(h.exitedAt).getTime()
              : Date.now();
            const days = Math.max(
              1,
              Math.round(
                (exited - new Date(h.enteredAt).getTime()) / (1000 * 60 * 60 * 24)
              )
            );

            const isOpen = !h.exitedAt;
            const verdict = h.outcome;

            return (
              <li key={h.id} className="flex gap-3.5">
                <div className="flex flex-col items-center">
                  <div
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full",
                      isOpen
                        ? "bg-emerald-50 dark:bg-emerald-950/40"
                        : verdict === "PASSED"
                          ? "bg-emerald-50 dark:bg-emerald-950/40"
                          : verdict === "REJECTED"
                            ? "bg-red-50 dark:bg-red-950/40"
                            : "bg-slate-100 dark:bg-slate-800"
                    )}
                  >
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full",
                        isOpen
                          ? "bg-emerald-600"
                          : verdict === "PASSED"
                            ? "bg-emerald-500"
                            : verdict === "REJECTED"
                              ? "bg-red-500"
                              : "bg-slate-400"
                      )}
                    />
                  </div>
                  {idx < app.stageHistory.length - 1 && (
                    <span className="my-1 w-px flex-1 bg-slate-200 dark:bg-slate-700" />
                  )}
                </div>
                <div className="flex-1 pb-1">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {h.stage.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {formatRelativeDate(h.enteredAt)}
                    {h.exitedAt && ` → ${formatRelativeDate(h.exitedAt)}`}
                    {!h.exitedAt && " · current"}
                    {" · "}
                    {days}d
                  </p>
                  {verdict && (
                    <Badge
                      variant="outline"
                      className={cn(
                        "mt-2 text-[10px]",
                        verdict === "PASSED" &&
                          "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400",
                        verdict === "REJECTED" &&
                          "border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400",
                        verdict !== "PASSED" &&
                          verdict !== "REJECTED" &&
                          "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400"
                      )}
                    >
                      {verdict === "PASSED"
                        ? "✓ Cleared"
                        : verdict === "REJECTED"
                          ? "✗ Rejected"
                          : verdict}
                    </Badge>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Right rail sections
// ─────────────────────────────────────────────────────────────────────────

function PipelineStageList({
  stages,
  history,
  currentStageId,
}: {
  stages: StageDef[];
  history: StageHistoryItem[];
  currentStageId: string | null;
}) {
  if (stages.length === 0) return null;

  const completedIds = new Set(
    history.filter((h) => h.exitedAt).map((h) => h.stageId)
  );
  const ordered = [...stages].sort((a, b) => a.stageOrder - b.stageOrder);
  const currentEntry = currentStageId
    ? history.find((h) => !h.exitedAt && h.stageId === currentStageId)
    : null;
  const dayInPipeline = currentEntry
    ? Math.max(
        1,
        Math.round(
          (Date.now() - new Date(history[0]?.enteredAt ?? Date.now()).getTime()) /
            (1000 * 60 * 60 * 24)
        )
      )
    : null;

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
      <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Pipeline Stage
      </p>
      <ul className="space-y-2">
        {ordered.map((s) => {
          const isCurrent = s.id === currentStageId;
          const isDone = completedIds.has(s.id);
          return (
            <li key={s.id} className="flex items-center gap-2.5">
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  isCurrent
                    ? "bg-emerald-700 ring-[3px] ring-emerald-100"
                    : isDone
                      ? "bg-emerald-500"
                      : "bg-slate-200 dark:bg-slate-700"
                )}
              />
              <span
                className={cn(
                  "flex-1 text-xs font-medium",
                  isCurrent
                    ? "text-emerald-800 dark:text-emerald-300"
                    : isDone
                      ? "text-slate-700 dark:text-slate-300"
                      : "text-slate-400 dark:text-slate-500"
                )}
              >
                {s.name}
              </span>
              {isDone ? (
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  ✓
                </span>
              ) : isCurrent ? (
                <span className="rounded bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                  Active
                </span>
              ) : (
                <span className="text-[10px] text-slate-300">Upcoming</span>
              )}
            </li>
          );
        })}
      </ul>
      {dayInPipeline !== null && (
        <div className="mt-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Day {dayInPipeline}
          </span>{" "}
          in pipeline
        </div>
      )}
    </div>
  );
}

function DocumentsSection({ app }: { app: ApplicationDetail }) {
  const resumeUrl = app.candidate.resumeUrl ?? null;
  const [opening, setOpening] = useState(false);

  const handleOpenResume = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!resumeUrl) return;
    const nameParam = encodeURIComponent(app.candidate.name || "Candidate");
    window.open(`/resume-viewer?candidateId=${app.candidate.id}&name=${nameParam}`, "_blank");
  };

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
      <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Documents
      </p>
      <div className="space-y-1.5">
        {resumeUrl ? (
          <button
            type="button"
            onClick={handleOpenResume}
            disabled={opening}
            className="flex w-full items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-left hover:border-emerald-200 dark:hover:border-emerald-800 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            <FileText className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span className="flex-1 truncate text-xs font-medium text-slate-700 dark:text-slate-300">
              {app.candidate.name.replace(/\s+/g, "_")}_CV
            </span>
            <ExternalLink className="h-3 w-3 text-slate-400 dark:text-slate-500" />
          </button>
        ) : (
          <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-3 py-3 text-center text-xs text-slate-400 dark:text-slate-500">
            No documents uploaded
          </p>
        )}
      </div>
      <Button variant="outline" size="sm" className="mt-2 w-full" disabled>
        <Plus className="h-3 w-3" />
        Upload Document
      </Button>
    </div>
  );
}

function NotesSection({
  candidateNotes,
  noteDraft,
  onChangeDraft,
  onSave,
  saving,
}: {
  candidateNotes: string | null;
  noteDraft: string;
  onChangeDraft: (v: string) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const visibleNotes = stripAttributionLines(candidateNotes);
  return (
    <div className="px-5 py-4">
      <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        Internal Notes
      </p>
      {visibleNotes && (
        <div className="mb-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3 py-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
          <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
            <Clock className="h-2.5 w-2.5" />
            Saved note
          </p>
          {visibleNotes}
        </div>
      )}
      <Textarea
        rows={3}
        placeholder="Add a note…"
        value={noteDraft}
        onChange={(e) => onChangeDraft(e.target.value)}
        className="text-xs"
      />
      <Button
        variant="outline"
        size="sm"
        className="mt-2"
        onClick={onSave}
        disabled={saving || !noteDraft.trim()}
      >
        {saving ? "Saving…" : "Save Note"}
      </Button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────

function Field({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | null | undefined;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div>
      <p className="text-[11px] text-slate-400 dark:text-slate-500">{label}</p>
      <p className="mt-0.5 inline-flex items-center gap-1 text-sm font-medium text-slate-700 dark:text-slate-300">
        {Icon && <Icon className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />}
        {value || "—"}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// AI Interview Questions Generator Component
// ─────────────────────────────────────────────────────────────────────────

function AiQuestionsTab({
  app,
  questionsData,
  loading,
  onGenerate,
  onCopyQuestion,
  copiedQuestionId,
  onCopyAll,
  copiedAll,
}: {
  app: ApplicationDetail;
  questionsData: InterviewQuestionsData | null;
  loading: boolean;
  onGenerate: () => void;
  onCopyQuestion: (text: string, id: number | string) => void;
  copiedQuestionId: number | string | null;
  onCopyAll: () => void;
  copiedAll: boolean;
}) {
  return (
    <div className="space-y-4">
      {/* Banner */}
      <div className="rounded-xl border border-purple-200/80 bg-gradient-to-r from-purple-50/80 via-purple-50/40 to-white dark:border-purple-900/60 dark:from-purple-950/40 dark:via-purple-950/20 dark:to-slate-900 p-5 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-purple-600 text-white shadow-xs">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                AI Interview Question Generator
              </h3>
              {questionsData && (
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] font-semibold",
                    questionsData.source === "gemini-ai"
                      ? "border-purple-300 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300"
                      : "border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300"
                  )}
                >
                  {questionsData.source === "gemini-ai"
                    ? "Powered by QuestEdge AI"
                    : "Curated role evaluator"}
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Generates 5 tailored technical &amp; behavioral interview questions with answer rubrics comparing {app.candidate.name}’s specific skills against the {app.hiringPlan.designation} requirements.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {questionsData && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onCopyAll}
                  className="gap-1.5 text-xs bg-white dark:bg-slate-900"
                >
                  {copiedAll ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  )}
                  {copiedAll ? "Copied All!" : "Copy All"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => printCandidateScorecard(app)}
                  className="gap-1.5 text-xs bg-white dark:bg-slate-900"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  Print / PDF
                </Button>
              </>
            )}
            <Button
              size="sm"
              onClick={onGenerate}
              disabled={loading}
              className="gap-1.5 bg-gradient-to-r from-purple-600 to-purple-700 hover:brightness-110 text-white shadow-sm"
            >
              <Sparkles className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              {loading
                ? "Generating Questions…"
                : questionsData
                ? "Regenerate Questions"
                : "Generate Questions"}
            </Button>
          </div>
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-14 shadow-sm">
          <div className="relative mb-3">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-emerald-200 dark:border-emerald-900/60 border-t-emerald-700" />
            <Sparkles className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 text-purple-600 dark:text-purple-300" />
          </div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Analyzing candidate resume &amp; job mandate…
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Synthesizing background, years of experience, and role competency rubrics.
          </p>
        </div>
      )}

      {/* Empty state when not loaded */}
      {!loading && !questionsData && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-14 text-center shadow-xs">
          <div className="mb-3 rounded-full bg-emerald-50 dark:bg-emerald-950/40 p-3 text-emerald-700 dark:text-emerald-400">
            <Sparkles className="h-6 w-6" />
          </div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ready to generate interview questions
          </h4>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Click &ldquo;Generate Questions&rdquo; to analyze {app.candidate.name}’s profile against the {app.hiringPlan.designation} role requirements and produce 5 targeted questions with answer rubrics and red flags.
          </p>
          <Button
            size="sm"
            onClick={onGenerate}
            className="mt-4 gap-1.5 bg-gradient-to-r from-purple-600 to-purple-700 hover:brightness-110 text-white"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate 5 Tailored Questions
          </Button>
        </div>
      )}

      {/* Questions list */}
      {!loading && questionsData && questionsData.questions && (
        <div className="space-y-4">
          {questionsData.questions.map((item, idx) => {
            const qId = item.id ?? idx + 1;
            const isCopied = copiedQuestionId === qId;

            return (
              <div
                key={qId}
                className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs transition hover:border-slate-300"
              >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                      {idx + 1}
                    </span>
                    <Badge variant="outline" className="border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      {item.category}
                    </Badge>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onCopyQuestion(item.question, qId)}
                    className="h-7 gap-1 px-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </Button>
                </div>

                {/* Body */}
                <div className="p-4 space-y-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Interview Question
                    </p>
                    <p className="mt-1 text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                      &ldquo;{item.question}&rdquo;
                    </p>
                  </div>

                  {item.rationale && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Interviewer Rationale: </span>
                      {item.rationale}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    {item.idealAnswerRubric && (
                      <div className="rounded-lg border border-emerald-100 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/40 p-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          Ideal Answer Indicators
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">
                          {item.idealAnswerRubric}
                        </p>
                      </div>
                    )}

                    {item.redFlags && (
                      <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/40 p-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          Red Flags to Watch For
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                          {item.redFlags}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
