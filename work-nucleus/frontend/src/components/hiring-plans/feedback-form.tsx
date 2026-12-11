"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/toaster";
import { readResponseError } from "@/lib/api";
import {
  Save,
  Send,
  Clock,
  Sparkles,
  Check,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Briefcase,
  GraduationCap,
  IndianRupee,
} from "lucide-react";

// Interview feedback form — design-system-v2/ui-kit/05-Feedback-Form.html.
// Renders a two-column layout (form + optional sidebar) with:
//   - Numbered 1–5 rating buttons (red / amber / emerald progressive fill)
//   - 4-tile verdict UI (Strong Hire / Hire / Hold / No Hire)
//   - Right rail with candidate snapshot, interview progress tracker, AI nudge.
// API surface preserved (recommendation values, skill ratings).

interface Skill {
  id: string;
  name: string;
  category: string;
}

interface ProgressStep {
  id: string;
  name: string;
  status: "done" | "active" | "pending";
  meta?: string;
}

interface CandidateSnapshot {
  name: string;
  role?: string | null;
  experienceYears?: string | number | null;
  education?: string | null;
  currentCtc?: string | null;
  expectedCtc?: string | null;
  noticePeriodDays?: number | null;
}

export interface FeedbackFormProps {
  applicationId: string;
  stageId: string;
  stageName: string;
  candidateName: string;
  roleName: string;
  skills: Skill[];
  onSubmitted?: () => void;
  onClose?: () => void;
  // Optional sidebar — show when caller wants the standalone-page layout
  // (e.g., dedicated /feedback/[applicationId] route). Drawer callers can
  // skip these to render single-column.
  candidate?: CandidateSnapshot;
  progress?: ProgressStep[];
  aiNudge?: string;
  interviewDate?: string;
}

// API recommendation enum mapped to the mockup's 4-tile verdict UI.
const VERDICTS: ReadonlyArray<{
  value: "STRONG_YES" | "YES" | "NEUTRAL" | "STRONG_NO";
  label: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
  selectedClass: string;
  iconBg: string;
  iconColor: string;
  labelColor: string;
  subColor: string;
}> = [
  {
    value: "STRONG_YES",
    label: "Strong Hire",
    subtitle: "Top candidate",
    Icon: Check,
    selectedClass: "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40",
    iconBg: "bg-emerald-100 dark:bg-emerald-900/40",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    labelColor: "text-emerald-800 dark:text-emerald-300",
    subColor: "text-emerald-600 dark:text-emerald-400",
  },
  {
    value: "YES",
    label: "Hire",
    subtitle: "Good fit",
    Icon: CheckCircle2,
    selectedClass: "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40",
    iconBg: "bg-emerald-100 dark:bg-emerald-900/40",
    iconColor: "text-emerald-700 dark:text-emerald-400",
    labelColor: "text-emerald-800 dark:text-emerald-300",
    subColor: "text-emerald-700 dark:text-emerald-400",
  },
  {
    value: "NEUTRAL",
    label: "Hold",
    subtitle: "Need more signal",
    Icon: AlertTriangle,
    selectedClass: "border-amber-400 bg-amber-50 dark:bg-amber-950/40",
    iconBg: "bg-amber-100 dark:bg-amber-900/40",
    iconColor: "text-amber-600",
    labelColor: "text-amber-800 dark:text-amber-300",
    subColor: "text-amber-600",
  },
  {
    value: "STRONG_NO",
    label: "No Hire",
    subtitle: "Doesn't meet bar",
    Icon: XCircle,
    selectedClass: "border-red-400 bg-red-50 dark:bg-red-950/40",
    iconBg: "bg-red-100",
    iconColor: "text-red-600 dark:text-red-400",
    labelColor: "text-red-800",
    subColor: "text-red-600 dark:text-red-400",
  },
];

const RATING_LABELS = ["Poor", "Below avg", "Average", "Good", "Exceptional"];

// Mockup spec (CLAUDE.md §4) — skill category palette
const categoryClass: Record<string, string> = {
  TECHNICAL: "text-teal-800 dark:text-teal-300",
  LEADERSHIP: "text-forest-900 dark:text-emerald-300",
  BEHAVIOURAL: "text-emerald-700 dark:text-emerald-400",
  COMMUNICATION: "text-amber-700 dark:text-amber-400",
  DOMAIN: "text-emerald-800 dark:text-emerald-300",
};

function formatINR(value: string | null | undefined): string | null {
  if (!value) return null;
  const num = Number(value);
  if (Number.isNaN(num)) return null;
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(1)} L`;
  return `₹${num.toLocaleString("en-IN")}`;
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

// Numbered rating button — colors progressively fill from 1 up to selected
// value; tone is red / amber / emerald based on the chosen rating.
function ratingButtonClass(buttonValue: number, currentRating: number): string {
  if (buttonValue > currentRating) {
    return "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:border-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/60";
  }
  if (currentRating <= 2) return "border-red-300 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400";
  if (currentRating === 3) return "border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400";
  return "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400";
}

export function FeedbackForm({
  applicationId,
  stageId,
  stageName,
  candidateName,
  roleName,
  skills,
  onSubmitted,
  onClose,
  candidate,
  progress,
  aiNudge,
  interviewDate,
}: FeedbackFormProps) {
  const [overallRating, setOverallRating] = useState(0);
  const [recommendation, setRecommendation] = useState("");
  const [strengths, setStrengths] = useState("");
  const [concerns, setConcerns] = useState("");
  const [qualitativeNotes, setQualitativeNotes] = useState("");
  const [interviewType, setInterviewType] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<number | "">("");
  const [skillRatings, setSkillRatings] = useState<
    Record<string, { rating: number; notes: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackId, setFeedbackId] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load existing draft
  useEffect(() => {
    async function loadDraft() {
      try {
        const res = await fetch(`/api/applications/${applicationId}/feedback`);
        if (!res.ok) return;
        const data = await res.json();
        for (const group of data) {
          for (const fb of group.feedbacks) {
            if (fb.stageId === stageId) {
              setFeedbackId(fb.id);
              setOverallRating(fb.overallRating);
              setRecommendation(fb.recommendation);
              setStrengths(fb.strengths || "");
              setConcerns(fb.concerns || "");
              setQualitativeNotes(fb.qualitativeNotes || "");
              setDurationMinutes(fb.durationMinutes || "");
              setIsSubmitted(fb.isSubmitted);
              const ratings: Record<string, { rating: number; notes: string }> = {};
              for (const sr of fb.skillRatings || []) {
                ratings[sr.skill.id] = {
                  rating: sr.rating,
                  notes: sr.notes || "",
                };
              }
              setSkillRatings(ratings);
              return;
            }
          }
        }
      } catch {
        // No existing draft
      }
    }
    loadDraft();
  }, [applicationId, stageId]);

  const saveDraft = useCallback(async (): Promise<string | null> => {
    if (!overallRating || !recommendation || isSubmitted) return null;
    setSaving(true);
    try {
      const body = {
        stageId,
        overallRating,
        recommendation,
        strengths: strengths || undefined,
        concerns: concerns || undefined,
        qualitativeNotes: qualitativeNotes || undefined,
        durationMinutes: durationMinutes || undefined,
        skillRatings: Object.entries(skillRatings)
          .filter(([, v]) => v.rating > 0)
          .map(([skillId, v]) => ({
            skillId,
            rating: v.rating,
            notes: v.notes || undefined,
          })),
      };

      const res = await fetch(`/api/applications/${applicationId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const data = await res.json();
        setFeedbackId(data.id);
        setLastSaved(new Date());
        return data.id || null;
      }
      return null;
    } catch {
      return null;
    } finally {
      setSaving(false);
    }
  }, [
    applicationId,
    stageId,
    overallRating,
    recommendation,
    strengths,
    concerns,
    qualitativeNotes,
    durationMinutes,
    skillRatings,
    isSubmitted,
  ]);

  // Auto-save every 30s
  useEffect(() => {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    if (overallRating && recommendation && !isSubmitted) {
      autoSaveTimer.current = setTimeout(saveDraft, 30000);
    }
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, [
    overallRating,
    recommendation,
    strengths,
    concerns,
    qualitativeNotes,
    durationMinutes,
    skillRatings,
    saveDraft,
    isSubmitted,
  ]);

  const handleSubmit = async () => {
    if (!overallRating || !recommendation) return;
    setSubmitting(true);
    try {
      const resolvedFeedbackId = (await saveDraft()) ?? feedbackId;
      if (!resolvedFeedbackId) {
        toast.error("Failed to save feedback draft before submitting");
        return;
      }
      const res = await fetch(
        `/api/applications/${applicationId}/feedback?action=submit&feedbackId=${encodeURIComponent(resolvedFeedbackId)}`,
        { method: "POST" }
      );
      if (res.ok) {
        setIsSubmitted(true);
        toast.success("Feedback submitted");
        onSubmitted?.();
      } else {
        toast.error(await readResponseError(res, "Failed to submit feedback"));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit feedback");
    } finally {
      setSubmitting(false);
    }
  };

  const updateSkillRating = (skillId: string, rating: number) => {
    setSkillRatings((prev) => ({
      ...prev,
      [skillId]: {
        ...prev[skillId],
        rating,
        notes: prev[skillId]?.notes || "",
      },
    }));
  };

  const updateSkillNotes = (skillId: string, notes: string) => {
    setSkillRatings((prev) => ({
      ...prev,
      [skillId]: {
        ...prev[skillId],
        rating: prev[skillId]?.rating || 0,
        notes,
      },
    }));
  };

  if (isSubmitted) {
    return (
      <Card className="border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40">
        <CardContent className="flex flex-col items-center justify-center py-12">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/40">
            <Send className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h3 className="mt-4 text-lg font-semibold text-emerald-900">
            Feedback Submitted
          </h3>
          <p className="mt-1 text-sm text-emerald-700 dark:text-emerald-400">
            Your feedback for {candidateName} has been submitted successfully.
          </p>
          {onClose && (
            <Button variant="outline" className="mt-4" onClick={onClose}>
              Close
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  const hasSidebar = candidate || progress || aiNudge;

  const formColumn = (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs text-slate-400 dark:text-slate-500">
            {roleName} <span className="mx-1 text-slate-300">›</span>
            {candidateName} <span className="mx-1 text-slate-300">›</span>
            <span className="font-medium text-slate-600 dark:text-slate-400">Submit Feedback</span>
          </p>
          <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">
            Interview Feedback
          </h2>
          <p className="mt-0.5 text-sm text-slate-400 dark:text-slate-500">
            {stageName}
            {interviewDate ? ` · ${interviewDate}` : ""}
          </p>
        </div>
      </div>

      {/* Interview Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Interview Summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="overall-impression">
              Overall Impression <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="overall-impression"
              className="mt-1.5"
              rows={3}
              placeholder="Describe your overall assessment of the candidate…"
              value={qualitativeNotes}
              onChange={(e) => setQualitativeNotes(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="interview-type">Interview Type</Label>
              <Select
                id="interview-type"
                className="mt-1.5"
                value={interviewType}
                onChange={(e) => setInterviewType(e.target.value)}
              >
                <option value="">Select…</option>
                <option value="PRODUCT_DESIGN">Product Design</option>
                <option value="TECHNICAL">Technical</option>
                <option value="LEADERSHIP">Leadership</option>
                <option value="HR">HR / Culture Fit</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="interview-duration">Interview Duration</Label>
              <Select
                id="interview-duration"
                className="mt-1.5"
                value={durationMinutes === "" ? "" : String(durationMinutes)}
                onChange={(e) =>
                  setDurationMinutes(
                    e.target.value ? parseInt(e.target.value) : ""
                  )
                }
              >
                <option value="">Select…</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="60">60 minutes</option>
                <option value="90">90 minutes</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="strengths">Strengths</Label>
            <Textarea
              id="strengths"
              className="mt-1.5"
              rows={2}
              placeholder="What stood out positively?"
              value={strengths}
              onChange={(e) => setStrengths(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="concerns">Areas to Probe Further</Label>
            <Textarea
              id="concerns"
              className="mt-1.5"
              rows={2}
              placeholder="What needs deeper evaluation in next rounds?"
              value={concerns}
              onChange={(e) => setConcerns(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Competency Ratings */}
      {skills.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm">Competency Ratings</CardTitle>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Rate 1–5 · 5 = Exceptional
            </span>
          </CardHeader>
          <CardContent className="space-y-4">
            {skills.map((skill) => {
              const rating = skillRatings[skill.id]?.rating || 0;
              const notes = skillRatings[skill.id]?.notes || "";

              return (
                <div key={skill.id} className="flex items-start gap-3">
                  {/* Competency name + category */}
                  <div className="w-40 shrink-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {skill.name}
                    </p>
                    <p
                      className={cn(
                        "mt-0.5 text-[10px] font-semibold",
                        categoryClass[skill.category] ?? "text-slate-500 dark:text-slate-400"
                      )}
                    >
                      {skill.category}
                    </p>
                  </div>

                  {/* Rating buttons + labels + note */}
                  <div className="min-w-0 flex-1">
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => updateSkillRating(skill.id, n)}
                          className={cn(
                            "h-8 w-8 rounded-md border text-xs font-semibold transition-colors",
                            ratingButtonClass(n, rating)
                          )}
                          title={RATING_LABELS[n - 1]}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <div className="mt-1 flex justify-between px-1 text-[9px] text-slate-400 dark:text-slate-500">
                      {RATING_LABELS.map((l) => (
                        <span key={l}>{l}</span>
                      ))}
                    </div>
                    <Textarea
                      rows={1}
                      placeholder="Optional note…"
                      value={notes}
                      onChange={(e) => updateSkillNotes(skill.id, e.target.value)}
                      className="mt-1.5 min-h-0 resize-none bg-slate-50/60 dark:bg-slate-800/50 text-[11px]"
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Overall rating (always shown — required) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Overall Rating <span className="text-red-500">*</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setOverallRating(n)}
                className={cn(
                  "h-9 w-9 rounded-md border text-sm font-semibold transition-colors",
                  ratingButtonClass(n, overallRating)
                )}
                title={RATING_LABELS[n - 1]}
              >
                {n}
              </button>
            ))}
            <span className="ml-3 text-xs text-slate-500 dark:text-slate-400">
              {overallRating > 0 ? RATING_LABELS[overallRating - 1] : "Select rating"}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Hiring Recommendation — verdict tiles */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Hiring Recommendation <span className="text-red-500">*</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {VERDICTS.map((v) => {
              const Icon = v.Icon;
              const selected = recommendation === v.value;
              return (
                <button
                  key={v.value}
                  type="button"
                  onClick={() => setRecommendation(v.value)}
                  className={cn(
                    "rounded-xl border-2 px-2.5 py-3.5 text-center transition-all",
                    selected
                      ? cn(v.selectedClass, "ring-2 ring-offset-2 ring-emerald-200")
                      : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300"
                  )}
                >
                  <div
                    className={cn(
                      "mx-auto flex h-9 w-9 items-center justify-center rounded-full",
                      selected ? v.iconBg : "bg-slate-100 dark:bg-slate-800"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        selected ? v.iconColor : "text-slate-400 dark:text-slate-500"
                      )}
                    />
                  </div>
                  <div
                    className={cn(
                      "mt-2 text-xs font-bold",
                      selected ? v.labelColor : "text-slate-700 dark:text-slate-300"
                    )}
                  >
                    {v.label}
                  </div>
                  <div
                    className={cn(
                      "mt-0.5 text-[10px]",
                      selected ? v.subColor : "text-slate-400 dark:text-slate-500"
                    )}
                  >
                    {v.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2 pb-2">
        {lastSaved && (
          <span className="mr-auto inline-flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
            <Clock className="h-3 w-3" />
            Saved {lastSaved.toLocaleTimeString()}
          </span>
        )}
        {onClose && (
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={saveDraft}
          disabled={saving || !overallRating || !recommendation}
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? "Saving…" : "Save Draft"}
        </Button>
        <Button
          size="sm"
          onClick={handleSubmit}
          disabled={submitting || !overallRating || !recommendation}
        >
          <Send className="h-3.5 w-3.5" />
          {submitting ? "Submitting…" : "Submit Feedback"}
        </Button>
      </div>
    </div>
  );

  if (!hasSidebar) {
    return formColumn;
  }

  return (
    <div className="flex flex-col gap-5 lg:flex-row">
      <div className="min-w-0 flex-1">{formColumn}</div>
      <aside className="flex w-full shrink-0 flex-col gap-3.5 lg:w-[300px]">
        {candidate && <CandidateSnapshotCard candidate={candidate} />}
        {progress && progress.length > 0 && (
          <ProgressTrackerCard progress={progress} />
        )}
        {aiNudge && <AiNudgeCard text={aiNudge} />}
      </aside>
    </div>
  );
}

function CandidateSnapshotCard({
  candidate,
}: {
  candidate: CandidateSnapshot;
}) {
  const expectedCtc = formatINR(candidate.expectedCtc);
  const currentCtc = formatINR(candidate.currentCtc);
  return (
    <Card>
      <CardContent className="py-5">
        <Avatar
          size="lg"
          className="h-12 w-12 text-base font-bold shadow-md"
        >
          <AvatarFallback>{getInitials(candidate.name)}</AvatarFallback>
        </Avatar>
        <p className="mt-2.5 text-[15px] font-bold text-slate-900 dark:text-slate-100">
          {candidate.name}
        </p>
        {candidate.role && (
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{candidate.role}</p>
        )}
        <div className="mt-3 space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
          {candidate.experienceYears !== undefined &&
            candidate.experienceYears !== null && (
              <SnapshotRow icon={Briefcase}>
                {candidate.experienceYears} yrs experience
              </SnapshotRow>
            )}
          {candidate.education && (
            <SnapshotRow icon={GraduationCap}>{candidate.education}</SnapshotRow>
          )}
          {(currentCtc || expectedCtc) && (
            <SnapshotRow icon={IndianRupee}>
              {currentCtc ? `${currentCtc} current` : ""}
              {currentCtc && expectedCtc ? " · " : ""}
              {expectedCtc ? `${expectedCtc} exp` : ""}
            </SnapshotRow>
          )}
          {candidate.noticePeriodDays !== undefined &&
            candidate.noticePeriodDays !== null && (
              <SnapshotRow icon={Clock}>
                {candidate.noticePeriodDays} days notice
              </SnapshotRow>
            )}
        </div>
      </CardContent>
    </Card>
  );
}

function SnapshotRow({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Icon className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
      <span>{children}</span>
    </div>
  );
}

function ProgressTrackerCard({ progress }: { progress: ProgressStep[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Interview Progress</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-3">
          {progress.map((step, idx) => (
            <li key={step.id} className="relative flex gap-2.5">
              {idx < progress.length - 1 && (
                <span
                  aria-hidden
                  className="absolute left-[10px] top-6 h-full w-px bg-slate-200 dark:bg-slate-700"
                />
              )}
              <span
                className={cn(
                  "z-10 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 text-[9px] font-bold",
                  step.status === "done" &&
                    "border-emerald-500 bg-emerald-500 text-white",
                  step.status === "active" &&
                    "border-emerald-700 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400",
                  step.status === "pending" &&
                    "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500"
                )}
              >
                {step.status === "done" ? "✓" : idx + 1}
              </span>
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-xs font-medium",
                    step.status === "active"
                      ? "font-semibold text-emerald-800 dark:text-emerald-300"
                      : step.status === "pending"
                        ? "text-slate-400 dark:text-slate-500"
                        : "text-slate-700 dark:text-slate-300"
                  )}
                >
                  {step.name}
                </p>
                {step.meta && (
                  <p
                    className={cn(
                      "mt-0.5 text-[11px]",
                      step.status === "active"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400 dark:text-slate-500"
                    )}
                  >
                    {step.meta}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function AiNudgeCard({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-purple-200 dark:border-purple-800 bg-gradient-to-br from-purple-50 dark:from-purple-950/30 to-white dark:to-slate-900 px-4 py-3.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-purple-600 to-purple-700">
          <Sparkles className="h-2.5 w-2.5 text-white" />
        </span>
        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">AI Suggestion</span>
      </div>
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
    </div>
  );
}
