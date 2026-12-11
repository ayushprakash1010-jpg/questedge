"use client";

import React, { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Award, Clock, ArrowRight, Sparkles, Building2 } from "lucide-react";
import { fetchCandidateAttempt, AssessmentAttempt } from "@/lib/assessment-api";
import { QuestEdgeLogo } from "@/components/QuestEdgeLogo";

export default function AssessmentCompletePage() {
  const params = useParams();
  const token = params.token as string;
  const [attempt, setAttempt] = useState<AssessmentAttempt | null>(null);

  useEffect(() => {
    fetchCandidateAttempt(token)
      .then((data) => setAttempt(data))
      .catch((err) => console.error("Error loading completed attempt:", err));
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      {/* Top Header */}
      <header className="border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur py-3 px-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <QuestEdgeLogo size="sm" />
          <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-2 border-l border-slate-200 dark:border-slate-800">
            Evaluation Portal
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[11px] font-semibold border border-slate-200 dark:border-slate-800">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            {attempt?.candidateProfile?.name || attempt?.candidateProfile?.email || "Candidate Completed"}
          </span>
        </div>
      </header>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-8 sm:p-10 shadow-xl border border-slate-200 dark:border-slate-800 text-center space-y-6">
          <div className="h-16 w-16 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-sm">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 rounded-full mb-3">
              <Sparkles className="h-3.5 w-3.5" />
              Evaluation Successfully Recorded
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
              Thank You for Submitting!
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
              Your evaluation responses and proctoring telemetry have been securely transmitted to the hiring team.
            </p>
          </div>

          {attempt && attempt.assessment?.showResults && (
            <div className="p-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Your Performance Score
              </div>
              <div className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-400">
                {attempt.score} <span className="text-sm font-semibold text-slate-400 dark:text-slate-500">/ {attempt.assessment.totalPoints} pts</span>
              </div>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Percentage: {Number(attempt.percentage).toFixed(1)}% &bull; Benchmark: {attempt.assessment.passingPercentage}%
              </div>
            </div>
          )}

          <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 rounded-2xl text-left text-xs text-emerald-950 dark:text-emerald-100 space-y-1">
            <span className="font-bold block">What happens next?</span>
            <p className="text-emerald-800/80 leading-normal">
              The recruiting team will review your scorecard, coding execution logs, and fit metrics. You will be notified via email regarding next steps in the pipeline.
            </p>
          </div>

          <div className="pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            >
              Return to QuestEdge Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

