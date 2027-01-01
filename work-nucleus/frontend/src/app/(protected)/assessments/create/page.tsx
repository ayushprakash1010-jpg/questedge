"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Code2,
  FileQuestion,
  Video,
  Clock,
  Award,
  ShieldAlert,
  Sparkles,
  Loader2,
  Lock,
} from "lucide-react";
import {
  createAssessment,
  fetchCodingExecutionStatus,
  AssessmentType,
} from "@/lib/assessment-api";
import { Mandate } from "@/lib/marketplace-api";

export default function CreateAssessmentPage() {
  const router = useRouter();
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codingEnabled, setCodingEnabled] = useState(false);

  // Form State
  const [type, setType] = useState<AssessmentType>("QUIZ");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [passingPercentage, setPassingPercentage] = useState(60);
  const [totalPoints, setTotalPoints] = useState(100);
  const [mandateId, setMandateId] = useState("");
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [instructions, setInstructions] = useState(
    "Please ensure a stable internet connection. Tab switching and exiting fullscreen mode are strictly monitored."
  );

  useEffect(() => {
    fetchCodingExecutionStatus().then(({ enabled }) => {
      setCodingEnabled(enabled);
      setType((prev) => (enabled && prev === "QUIZ" ? "CODING" : !enabled && prev === "CODING" ? "QUIZ" : prev));
    });

    fetch("/api/mandates?limit=100")
      .then((res) => res.json())
      .then((res) => {
        if (res && Array.isArray(res.data)) {
          setMandates(res.data);
        } else if (Array.isArray(res)) {
          setMandates(res);
        }
      })
      .catch((err) => console.warn("Failed to load mandates for dropdown", err));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Please provide an assessment title");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const created = await createAssessment({
        type,
        title: title.trim(),
        description: description.trim() || undefined,
        durationMinutes: Number(durationMinutes),
        passingPercentage: Number(passingPercentage),
        totalPoints: Number(totalPoints),
        mandateId: mandateId || undefined,
        shuffleQuestions,
        shuffleOptions,
        instructions: instructions.trim() || undefined,
      });

      // Redirect directly to the assessment editor to add questions / challenges
      router.push(`/assessments/${created.id}`);
    } catch (err: any) {
      setError(err.message || "Failed to create assessment");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-16">
      {/* Back button */}
      <Link
        href="/assessments"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Assessments
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Create Assessment Module</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Configure an in-platform technical or business evaluation for your hiring mandates.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Module Type Selector */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-3">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            1. Select Assessment Format
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              disabled={!codingEnabled}
              aria-pressed={type === "CODING"}
              onClick={() => setType("CODING")}
              className={`p-4 rounded-xl border-2 text-left transition-all flex flex-col justify-between ${
                !codingEnabled
                  ? "border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 opacity-65 cursor-not-allowed"
                  : type === "CODING"
                  ? "border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/30 shadow-sm cursor-pointer"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-slate-900 cursor-pointer"
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="h-8 w-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <Code2 className="h-4 w-4" />
                </div>
                {!codingEnabled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    <Lock className="h-2.5 w-2.5" /> Post-Launch
                  </span>
                )}
              </div>
              <div>
                <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">Coding Challenge</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {codingEnabled
                    ? "Monaco IDE + Judge0 compiler. Ideal for engineering & developer roles."
                    : "Compiler API offline until post-launch activation. Use MCQ Quiz or Video Interview."}
                </p>
              </div>
            </button>

            <button
              type="button"
              aria-pressed={type === "QUIZ"}
              onClick={() => setType("QUIZ")}
              className={`p-4 rounded-xl border-2 cursor-pointer text-left transition-all flex flex-col justify-between ${
                type === "QUIZ"
                  ? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/40 shadow-sm"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-slate-900"
              }`}
            >
              <div className="h-8 w-8 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600 flex items-center justify-center mb-3">
                <FileQuestion className="h-4 w-4" />
              </div>
              <div>
                <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">MCQ / Quiz</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Timed multiple choice & situational judgment. Ideal for MBA & business roles.
                </p>
              </div>
            </button>

            <button
              type="button"
              aria-pressed={type === "VIDEO_INTERVIEW"}
              onClick={() => setType("VIDEO_INTERVIEW")}
              className={`p-4 rounded-xl border-2 cursor-pointer text-left transition-all flex flex-col justify-between ${
                type === "VIDEO_INTERVIEW"
                  ? "border-teal-600 bg-teal-50/50 dark:bg-teal-950/30 shadow-sm"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-slate-900"
              }`}
            >
              <div className="h-8 w-8 rounded-lg bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 flex items-center justify-center mb-3">
                <Video className="h-4 w-4" />
              </div>
              <div>
                <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">Video Interview</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Embedded 1-on-1 HD video call with real-time scorecard and resume viewer.
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* General Details */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            2. Basic Information
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Assessment Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Senior Frontend Engineer: React & Algorithms Evaluation"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Description / Objectives
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain the scope and purpose of this round to the candidate..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Associated Job Mandate (Optional)
            </label>
            <select
              value={mandateId}
              onChange={(e) => setMandateId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 bg-white dark:bg-slate-900"
            >
              <option value="">-- No specific mandate (General Pool) --</option>
              {mandates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.department || "General"})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Parameters & Anti-Cheat */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            3. Evaluation Parameters & Proctoring
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                Duration (Minutes)
              </label>
              <input
                type="number"
                min={5}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Award className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                Passing Cutoff (%)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={passingPercentage}
                onChange={(e) => setPassingPercentage(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Total Points
              </label>
              <input
                type="number"
                min={10}
                max={1000}
                value={totalPoints}
                onChange={(e) => setTotalPoints(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                className="h-4 w-4 rounded text-emerald-700 dark:text-emerald-400 focus:ring-emerald-600 border-slate-300 dark:border-slate-700"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Randomize Question Order (Prevents candidate answer sharing)
              </span>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
                className="h-4 w-4 rounded text-emerald-700 dark:text-emerald-400 focus:ring-emerald-600 border-slate-300 dark:border-slate-700"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Shuffle Option Choices (MCQ A/B/C/D variation)
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Candidate Instructions
            </label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {error && (
          <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 rounded-2xl text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-4">
          <Link
            href="/assessments"
            className="px-5 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating Module...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Create & Add Questions
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
