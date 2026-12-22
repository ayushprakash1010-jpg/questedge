"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Video,
  User,
  Star,
  CheckCircle2,
  Copy,
  Check,
  Send,
  Loader2,
  FileText,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import {
  fetchVideoInterview,
  startVideoInterview,
  endVideoInterview,
  submitVideoInterviewFeedback,
  VideoInterview,
} from "@/lib/assessment-api";
import { NativeWebRtcRoom } from "@/components/assessments/native-webrtc-room";
import { toast } from "@/components/ui/toaster";

export default function InterviewerVideoRoomPage() {
  const params = useParams();
  const id = params.id as string;
  const router = useRouter();

  const [interview, setInterview] = useState<VideoInterview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Scorecard state
  const [technicalScore, setTechnicalScore] = useState(7);
  const [communicationScore, setCommunicationScore] = useState(8);
  const [cultureFitScore, setCultureFitScore] = useState(8);
  const [leadershipScore, setLeadershipScore] = useState(7);
  const [recommendation, setRecommendation] = useState("HIRE");
  const [notes, setNotes] = useState("");
  const [strengths, setStrengths] = useState("");
  const [weaknesses, setWeaknesses] = useState("");

  const loadInterview = useCallback(async () => {
    try {
      const data = await fetchVideoInterview(id);
      setInterview(data);
      if (data.technicalScore !== null && data.technicalScore !== undefined) setTechnicalScore(data.technicalScore);
      if (data.communicationScore !== null && data.communicationScore !== undefined) setCommunicationScore(data.communicationScore);
      if (data.cultureFitScore !== null && data.cultureFitScore !== undefined) setCultureFitScore(data.cultureFitScore);
      if (data.leadershipScore !== null && data.leadershipScore !== undefined) setLeadershipScore(data.leadershipScore);
      if (data.recommendation) setRecommendation(data.recommendation);
      if (data.notes) setNotes(data.notes);
      if (data.strengths) setStrengths(data.strengths);
      if (data.weaknesses) setWeaknesses(data.weaknesses);
    } catch (err) {
      console.error("Failed to load video interview:", err);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadInterview();
  }, [loadInterview]);

  const copyCandidateLink = () => {
    if (!interview) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/interview/${interview.candidateAccessToken}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleFinishInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const overallRating = Math.max(
        1,
        Math.min(
          5,
          Math.round(
            (technicalScore + communicationScore + cultureFitScore + leadershipScore) / 8
          )
        )
      );

      await submitVideoInterviewFeedback(id, {
        technicalScore,
        communicationScore,
        cultureFitScore,
        leadershipScore,
        overallRating,
        recommendation,
        notes,
        strengths,
        weaknesses,
      });

      if (interview?.status !== "COMPLETED") {
        await endVideoInterview(id);
      }
      toast.success("Interview feedback saved successfully!");
      router.push(interview?.mandateId ? `/mandates/${interview.mandateId}` : "/assessments");
    } catch (err: any) {
      toast.error(err.message || "Failed to submit feedback");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="p-16 flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
        <Loader2 className="h-8 w-8 animate-spin text-teal-700 dark:text-teal-300 mb-3" />
        <p className="text-sm font-medium">Entering video interview suite...</p>
      </div>
    );
  }

  if (!interview) {
    return (
      <div className="p-12 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
        <AlertCircle className="h-8 w-8 text-rose-500 mx-auto mb-2" />
        <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg">Interview Session Not Found</h3>
        <Link href="/assessments" className="mt-4 inline-block text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          ← Back to Assessments
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-60px)] pb-2 space-y-3">
      {/* Top Header */}
      <div className="flex items-center justify-between bg-white dark:bg-slate-900 px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            href={interview.mandateId ? `/mandates/${interview.mandateId}` : "/assessments"}
            className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h2 className="font-bold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              Live Interview Room: {interview.candidateProfile?.name || "Candidate"}
            </h2>
            <p className="text-xs text-slate-400 dark:text-slate-500 font-mono">
              Room ID: {interview.roomName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {interview.status === "SCHEDULED" && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const updated = await startVideoInterview(id);
                  setInterview((prev) =>
                    prev ? { ...prev, status: updated?.status || "IN_PROGRESS" } : prev,
                  );
                  toast.success("Interview started.");
                } catch (err: any) {
                  toast.error(err?.message || "Failed to start interview.");
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 transition-colors"
            >
              <Video className="h-3.5 w-3.5" />
              Start Interview
            </button>
          )}
          <button
            onClick={copyCandidateLink}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 border border-teal-200 dark:border-teal-800 transition-colors"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedLink ? "Link Copied!" : "Copy Candidate Join Link"}
          </button>
        </div>
      </div>

      {/* Split Body */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden">
        {/* Left: HD Video Room (7 cols) */}
        <div className="lg:col-span-7 h-full rounded-2xl overflow-hidden border border-slate-800 shadow-md">
          <NativeWebRtcRoom
            roomName={interview.roomName}
            roomUrl={interview.roomUrl}
            signalToken={interview.interviewerSignalToken}
            candidateJoinUrl={
              typeof window !== "undefined" && interview.candidateAccessToken
                ? `${window.location.origin}/interview/${interview.candidateAccessToken}`
                : undefined
            }
            displayName={interview.interviewer?.name || "QuestEdge Interviewer"}
            isAdmin={true}
          />
        </div>

        {/* Right: Candidate Dossier & Evaluation Scorecard (5 cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 overflow-y-auto space-y-6">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base mb-1">Live Evaluation Scorecard</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Score the candidate across key dimensions in real time. Notes and scores are saved directly to their pipeline profile.
            </p>
          </div>

          {/* Candidate Quick Profile */}
          <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-2">
                <User className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                {interview.candidateProfile?.name}
              </div>
              {interview.application?.aiMatchScore && (
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded">
                  AI Fit: {interview.application.aiMatchScore}%
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{interview.candidateProfile?.email}</div>

            {interview.candidateProfile?.resumeUrl && interview.candidateProfile?.id && (
              <a
                href={`/resume-viewer?candidateId=${encodeURIComponent(interview.candidateProfile.id)}&name=${encodeURIComponent(interview.candidateProfile.name || "Candidate")}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline pt-1 font-semibold"
              >
                <FileText className="h-3.5 w-3.5" /> View Resume
              </a>
            )}
          </div>

          {/* Scoring Form */}
          <form onSubmit={handleFinishInterview} className="space-y-4 text-xs">
            {/* Technical Score Slider */}
            <div>
              <div className="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>Technical Competence</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">{technicalScore} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={technicalScore}
                onChange={(e) => setTechnicalScore(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>

            {/* Communication Score Slider */}
            <div>
              <div className="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>Communication & Articulation</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">{communicationScore} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={communicationScore}
                onChange={(e) => setCommunicationScore(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>

            {/* Culture Fit Slider */}
            <div>
              <div className="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>Culture & Values Alignment</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">{cultureFitScore} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={cultureFitScore}
                onChange={(e) => setCultureFitScore(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>

            {/* Leadership Slider */}
            <div>
              <div className="flex justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                <span>Problem Solving & Ownership</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">{leadershipScore} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={leadershipScore}
                onChange={(e) => setLeadershipScore(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>

            {/* Recommendation */}
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Hiring Recommendation
              </label>
              <select
                value={recommendation}
                onChange={(e) => setRecommendation(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 font-semibold text-slate-800 dark:text-slate-200"
              >
                <option value="STRONG_HIRE">Strong Hire</option>
                <option value="HIRE">Hire</option>
                <option value="LEAN_HIRE">Lean Hire</option>
                <option value="LEAN_REJECT">Lean Reject</option>
                <option value="REJECT">Reject</option>
              </select>
            </div>

            {/* Notes */}
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Interviewer Notes & Rationale
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Key takeaways, system design depth, behavioral observations..."
                className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Key Strengths</label>
                <textarea
                  rows={2}
                  value={strengths}
                  onChange={(e) => setStrengths(e.target.value)}
                  placeholder="e.g. Fast problem solver, strong SQL skills"
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Areas to Improve</label>
                <textarea
                  rows={2}
                  value={weaknesses}
                  onChange={(e) => setWeaknesses(e.target.value)}
                  placeholder="e.g. Needs deeper caching experience"
                  className="w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-xl"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-4 py-2.5 rounded-xl font-bold text-white bg-emerald-700 hover:bg-emerald-800 shadow-sm transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {interview?.status === "COMPLETED" ? "Update Evaluation Feedback" : "Submit Evaluation & Complete Round"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

