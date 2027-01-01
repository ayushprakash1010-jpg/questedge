"use client";

import React, { useEffect, useState } from "react";
import { Copy, Check, Send, X, ExternalLink, Link2, Sparkles, AlertTriangle, RotateCcw, Users, User, Video } from "lucide-react";
import { sendAssessmentInvite, scheduleVideoInterview, HiringAssessment } from "@/lib/assessment-api";
import { Dialog } from "@/components/ui/dialog";

interface InviteModalProps {
  assessment: HiringAssessment;
  isOpen: boolean;
  onClose: () => void;
  defaultCandidateEmail?: string;
  defaultCandidateName?: string;
  applicationId?: string;
}

type TabType = "private" | "public";

export function InviteModal({
  assessment,
  isOpen,
  onClose,
  defaultCandidateEmail,
  defaultCandidateName,
  applicationId,
}: InviteModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>("private");
  const [candidateId, setCandidateId] = useState(defaultCandidateEmail || "");
  const [copied, setCopied] = useState(false);
  const [publicCopied, setPublicCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [generatedHostUrl, setGeneratedHostUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retakeWarning, setRetakeWarning] = useState<{
    score: number;
    percentage: string;
    passed?: boolean;
    completedAt?: string;
    candidateName?: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCandidateId(defaultCandidateEmail || "");
      setActiveTab("private");
      setGeneratedLink(null);
      setGeneratedHostUrl(null);
      setError(null);
      setRetakeWarning(null);
      setCopied(false);
    }
  }, [isOpen, defaultCandidateEmail, assessment?.id]);

  if (!isOpen) return null;

  const publicLink = typeof window !== "undefined"
    ? `${window.location.origin}/assessment/public/${assessment.id}`
    : "";

  const handleGenerate = async (e?: React.FormEvent, allowRetake = false) => {
    if (e) e.preventDefault();

    setIsGenerating(true);
    setError(null);
    setRetakeWarning(null);
    try {
      const payload: any = {
        allowRetake,
        ...(applicationId ? { applicationId } : {}),
        ...(defaultCandidateName ? { candidateName: defaultCandidateName } : {}),
      };
      const trimmed = candidateId.trim();
      if (trimmed) {
        if (trimmed.includes("@")) {
          payload.candidateEmail = trimmed;
        } else if (trimmed.includes("-") && trimmed.length >= 32) {
          payload.candidateId = trimmed;
        } else {
          payload.candidateEmail = trimmed;
        }
      }
      const isVideoInterview = assessment.type === "VIDEO_INTERVIEW";
      if (isVideoInterview) {
        const interview = await scheduleVideoInterview({
          ...(payload.candidateId ? { candidateId: payload.candidateId } : {}),
          ...(payload.candidateEmail ? { candidateEmail: payload.candidateEmail } : {}),
          ...(payload.candidateName ? { candidateName: payload.candidateName } : {}),
          ...(payload.applicationId ? { applicationId: payload.applicationId } : {}),
          ...(assessment.mandateId ? { mandateId: assessment.mandateId } : {}),
          ...(assessment.pipelineStageId ? { pipelineStageId: assessment.pipelineStageId } : {}),
        });
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        setGeneratedLink(`${origin}/interview/${interview.candidateAccessToken}`);
        setGeneratedHostUrl(`/assessments/video/${interview.id}`);
        return;
      }

      const attempt = await sendAssessmentInvite(assessment.id, payload);
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const path = `/assessment/${attempt.accessToken}`;
      setGeneratedLink(`${origin}${path}`);
    } catch (err: any) {
      const msg = err.message || "";
      if (err.alreadyCompleted || msg.toLowerCase().includes("already completed")) {
        setRetakeWarning({
          score: err.score ?? 0,
          percentage: err.percentage ?? "0.0",
          passed: err.passed,
          completedAt: err.completedAt,
          candidateName: err.candidateName,
        });
      } else {
        setError(msg || "Failed to generate assessment link");
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const copyToClipboard = () => {
    if (!generatedLink) return;
    navigator.clipboard.writeText(generatedLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const copyPublicLink = () => {
    navigator.clipboard.writeText(publicLink);
    setPublicCopied(true);
    setTimeout(() => setPublicCopied(false), 2000);
  };

  return (
    <Dialog aria-labelledby="invite-candidate-title" onClose={onClose} className="bg-slate-900/60">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <Link2 className="h-4 w-4" />
            </div>
            <div>
              <h3 id="invite-candidate-title" className="font-bold text-slate-900 dark:text-slate-100 text-base">Invite Candidate to Assessment</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{assessment.title}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Switcher (hidden for live 1-on-1 video interviews) */}
        {assessment.type !== "VIDEO_INTERVIEW" && (
          <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-5">
            <button
              onClick={() => { setActiveTab("private"); setGeneratedLink(null); setGeneratedHostUrl(null); setError(null); setRetakeWarning(null); }}
              className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                activeTab === "private"
                  ? "bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Private Invite
            </button>
            <button
              onClick={() => { setActiveTab("public"); setGeneratedLink(null); setGeneratedHostUrl(null); setError(null); setRetakeWarning(null); }}
              className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                activeTab === "public"
                  ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Public Share Link
            </button>
          </div>
        )}

        {/* ── Tab 1: Private Invite ── */}
        {activeTab === "private" && (
          <>
            {!generatedLink ? (
              <form onSubmit={handleGenerate} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Candidate Email or Profile ID
                  </label>
                  <input
                    type="text"
                    value={candidateId}
                    onChange={(e) => setCandidateId(e.target.value)}
                    placeholder="e.g. candidate@example.com or leave blank for instant link"
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                    Enter a candidate&apos;s email to send an invite, or leave blank to generate an open test link.
                  </p>
                </div>

                {retakeWarning && (
                  <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="h-8 w-8 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                        <AlertTriangle className="h-4 w-4" />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-xs font-bold text-amber-900">
                          Candidate Already Completed Assessment
                        </h4>
                        <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                          This candidate previously submitted this assessment with a score of{" "}
                          <strong>{retakeWarning.score} pts ({retakeWarning.percentage}%)</strong>
                          {retakeWarning.completedAt && (
                            <> on {new Date(retakeWarning.completedAt).toLocaleDateString()}</>
                          )}.
                        </p>
                        <p className="text-[11px] text-amber-700/80">
                          Retakes should only be granted for legitimate issues (e.g. tech failure or power loss).
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-amber-200/60">
                      <button
                        type="button"
                        onClick={() => setRetakeWarning(null)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-amber-100/60 rounded-xl transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => handleGenerate(undefined, true)}
                        className="px-4 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-sm transition-colors flex items-center gap-1.5"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {isGenerating ? "Generating..." : "Allow Retake"}
                      </button>
                    </div>
                  </div>
                )}

                {error && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 rounded-xl text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isGenerating}
                    className="px-5 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl shadow-sm transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isGenerating ? "Generating..." : "Generate Direct Link"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-bold mb-1">
                    {assessment.type === "VIDEO_INTERVIEW" ? (
                      <Video className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    )}
                    {assessment.type === "VIDEO_INTERVIEW"
                      ? "Video Interview Room Ready"
                      : "Assessment Invite Ready"}
                  </div>
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    {assessment.type === "VIDEO_INTERVIEW"
                      ? "Share the candidate join link below and open your interviewer room when ready."
                      : "Share this unique link with the candidate. The evaluation will occur entirely within QuestEdge with tab-switch proctoring."}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {assessment.type === "VIDEO_INTERVIEW"
                      ? "Candidate Video Join URL"
                      : "Candidate Assessment URL"}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={generatedLink}
                      className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl font-mono text-slate-700 dark:text-slate-300 select-all"
                    />
                    <button
                      type="button"
                      onClick={copyToClipboard}
                      className="p-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white transition-colors"
                      title="Copy link"
                    >
                      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    {generatedHostUrl && (
                      <a
                        href={generatedHostUrl}
                        className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline flex items-center gap-1"
                      >
                        Open Interviewer Room <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <a
                      href={generatedLink}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                    >
                      Preview candidate page <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Tab 2: Public Share Link ── */}
        {activeTab === "public" && (
          <div className="space-y-4">
            <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-bold mb-1">
                <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Public Assessment Link
              </div>
              <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
                Share this link on job posts, LinkedIn, WhatsApp groups, or campus drives. Any number of candidates can use it — each will self-register with their name and email before starting.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Shareable Assessment URL
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={publicLink}
                  className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl font-mono text-slate-700 dark:text-slate-300 select-all"
                />
                <button
                  type="button"
                  onClick={copyPublicLink}
                  className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                  title="Copy public link"
                >
                  {publicCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">How it works:</h4>
              <ol className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>Candidate opens the link in any browser (Incognito works too)</li>
                <li>They enter their <strong>full name</strong> and <strong>email address</strong></li>
                <li>QuestEdge creates their private test session automatically</li>
                <li>Each candidate gets a unique, isolated assessment with proctoring</li>
                <li>Results appear in your <strong>Candidate Scorecards</strong> with their name and email</li>
              </ol>
            </div>

            <div className="pt-2 flex justify-between items-center">
              <a
                href={publicLink}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
              >
                Preview registration page <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
