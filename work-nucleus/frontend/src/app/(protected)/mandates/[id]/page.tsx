"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { getMandate, fillMandate, closeMandate, publishMandate, deleteMandate, Mandate } from "@/lib/marketplace-api";
import { MandateStatusBadge, RewardBadge, SkillChip } from "@/components/marketplace/MandateCard";
import { ShareMandateButton } from "@/components/marketplace/share-mandate-button";
import { formatRequiredExperience } from "@/lib/mandate-utils";
import { useProfile } from "@/hooks/use-profile";
import {
  Loader2,
  ArrowLeft,
  Users,
  FileText,
  CheckCircle2,
  Inbox,
  Check,
  X,
  AlertCircle,
  Clock,
  Rocket,
  Trophy,
  ArrowRight,
  Pencil,
  Copy,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PipelineKanban } from "./PipelineKanban";

export default function MandateDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useProfile();
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"pipeline" | "description">("pipeline");
  const [actionLoading, setActionLoading] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [showFillModal, setShowFillModal] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ text: string; type: "ok" | "err" } | null>(null);
  const [hasPendingRankings, setHasPendingRankings] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(`mandate_pending_ranking_${id}`)) {
        setHasPendingRankings(true);
      }
    } catch (e) { }
  }, [id]);

  const fetchMandate = useCallback(async () => {
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const data = await getMandate(accessToken, id);
      setMandate(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchMandate();
  }, [fetchMandate]);

  const handleFill = async () => {
    setActionLoading(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const updated = await fillMandate(accessToken, id);
      setMandate(updated);
      setShowFillModal(false);
      setActionMsg({
        text: "Mandate successfully marked as FILLED! Referral verification check-ins have been dispatched.",
        type: "ok",
      });
    } catch (err: any) {
      setActionMsg({ text: err?.message || "Failed to mark as filled.", type: "err" });
    } finally {
      setActionLoading(false);
      setTimeout(() => setActionMsg(null), 5000);
    }
  };

  const handleClose = async () => {
    setActionLoading(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const updated = await closeMandate(accessToken, id);
      setMandate(updated);
      setShowCloseModal(false);
      setActionMsg({
        text: "Mandate has been CLOSED.",
        type: "ok",
      });
    } catch (err: any) {
      setActionMsg({ text: err?.message || "Failed to close mandate.", type: "err" });
    } finally {
      setActionLoading(false);
      setTimeout(() => setActionMsg(null), 5000);
    }
  };

  const handlePublish = async () => {
    setIsPublishing(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const updated = await publishMandate(accessToken, id);
      setMandate(updated);
      setActionMsg({
        text: "Mandate published to the marketplace and is now active.",
        type: "ok",
      });
    } catch (err: any) {
      setActionMsg({ text: err?.message || "Failed to publish mandate.", type: "err" });
    } finally {
      setIsPublishing(false);
      setTimeout(() => setActionMsg(null), 5000);
    }
  };

  const handleDeleteDraft = async () => {
    setActionLoading(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await deleteMandate(accessToken, id);
      setShowDeleteModal(false);
      router.push("/mandates");
    } catch (err: any) {
      setShowDeleteModal(false);
      setActionMsg({ text: err?.message || "Failed to delete draft mandate.", type: "err" });
      setTimeout(() => setActionMsg(null), 5000);
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
      </div>
    );
  }

  if (!mandate) return <div className="flex items-center justify-center min-h-[60vh] text-slate-400 dark:text-slate-500 text-sm">Mandate not found.</div>;

  const isDeadlinePassed = mandate.applicationDeadline
    ? new Date(mandate.applicationDeadline).getTime() < Date.now()
    : false;

  const canMutate = mandate.status === "ACTIVE" || mandate.status === "PAUSED";
  const canPublish = mandate.status === "DRAFT" || mandate.status === "PAUSED";
  const canEdit = mandate.status !== "CLOSED" && mandate.status !== "FILLED";
  const canDeleteDraft =
    mandate.status === "DRAFT" &&
    (!profile || (profile.userType === "COMPANY_ADMIN" && profile.role === "ADMIN"));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-800/50">
      {/* Toast Alert */}
      {actionMsg && (
        <div
          className={`px-6 py-3 text-sm font-medium text-center ${actionMsg.type === "ok"
              ? "bg-emerald-600 text-white"
              : "bg-red-600 text-white"
            }`}
        >
          {actionMsg.text}
        </div>
      )}

      {/* Page header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center gap-4">
          <button
            onClick={() => router.back()}
            className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 truncate">{mandate.title}</h1>
              <MandateStatusBadge status={mandate.status} isDeadlinePassed={isDeadlinePassed} />
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {[mandate.department, mandate.location, mandate.workModel].filter(Boolean).join(" · ")}
              {formatRequiredExperience(mandate.requiredExperience) && (
                <span className="whitespace-nowrap">
                  {[mandate.department, mandate.location, mandate.workModel].some(Boolean) ? " · " : ""}
                  {formatRequiredExperience(mandate.requiredExperience)}
                </span>
              )}
              {mandate.applicationDeadline ? (
                <span className={`whitespace-nowrap ${isDeadlinePassed ? "ml-2 text-red-600 dark:text-red-400 font-medium" : "ml-2 text-amber-700 dark:text-amber-400 font-medium"}`}>
                  · Deadline: {new Date(mandate.applicationDeadline).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}
                  {isDeadlinePassed ? " (Expired)" : ""}
                </span>
              ) : (
                <span className="ml-2 text-slate-400 dark:text-slate-500 whitespace-nowrap">
                  · Deadline: None (Open until filled)
                </span>
              )}
            </p>
          </div>

            <div className="flex flex-wrap items-center gap-2.5 flex-shrink-0">
              {canPublish && (
                <Button
                  size="sm"
                  onClick={handlePublish}
                  disabled={isPublishing || actionLoading}
                  className="gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  {isPublishing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Rocket className="h-4 w-4" />
                  )}
                  {isPublishing
                    ? "Publishing..."
                    : mandate.status === "PAUSED"
                      ? "Reactivate Mandate"
                      : "Publish to Marketplace"}
                </Button>
              )}

              {canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push(`/mandates/create?edit=${id}`)}
                  className="gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
              )}

              {canDeleteDraft && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDeleteModal(true)}
                  disabled={actionLoading || isPublishing}
                  className="gap-1.5 text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Draft
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push(`/mandates/create?duplicate=${id}`)}
                title="Create a new mandate pre-filled from this role"
                className="gap-1.5"
              >
                <Copy className="h-3.5 w-3.5" />
                {canEdit ? "Duplicate" : "Repost"}
              </Button>

              <ShareMandateButton
                variant="outline"
                label="Share"
                shareContext="company"
                mandate={mandate}
              />

              {/* Referral Inbox shortcut button */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push(`/mandates/${id}/referrals`)}
                className="gap-2 border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60"
              >
                <Inbox className="h-4 w-4" />
                Referral Inbox
                {((mandate as any).stats?.totalReferrals ?? mandate._count?.referrals ?? 0) > 0 && (
                  <span className="ml-1 bg-emerald-700 text-white text-[10px] font-bold rounded-full px-1.5 py-0.5">
                    {(mandate as any).stats?.totalReferrals ?? mandate._count?.referrals}
                  </span>
                )}
              </Button>

              {/* AI Resume Ranking */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push(`/mandates/${id}/ranking`)}
                className="gap-2 border-yellow-200 dark:border-yellow-900/60 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-50"
              >
                <Trophy className="h-4 w-4" />
                AI Rank Resumes
              </Button>

              {/* Lifecycle actions */}
              {canMutate && (
                <>
                  <Button
                    size="sm"
                    onClick={() => setShowFillModal(true)}
                    className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Check className="h-4 w-4" />
                    Mark as Filled
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowCloseModal(true)}
                    className="gap-1.5 text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200"
                  >
                    <X className="h-4 w-4" />
                    Close
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Carried-forward AI rankings banner */}
        {hasPendingRankings && (
          <div className="bg-gradient-to-r from-amber-500/10 via-yellow-500/10 to-emerald-600/10 border-b border-amber-200 dark:border-amber-900/60 px-6 py-3">
            <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-amber-900 dark:text-amber-200">
                <Trophy className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Candidates evaluated from your Resume Ranker session are ready for this mandate!</span>
              </div>
              <Button
                size="sm"
                onClick={() => router.push(`/mandates/${id}/ranking`)}
                className="bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs shadow-xs gap-1.5 shrink-0"
              >
                View Ranked Candidates <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Expired Deadline Notice Banner */}
        {isDeadlinePassed && mandate.status === "ACTIVE" && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 px-6 py-2.5">
            <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4 text-xs font-medium text-amber-800 dark:text-amber-300">
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                The application deadline ({new Date(mandate.applicationDeadline!).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}) has passed. Candidates can no longer submit direct applications.
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowCloseModal(true)}
                className="h-6 text-xs text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800 hover:bg-amber-100 shrink-0"
              >
                Close Mandate
              </Button>
            </div>
          </div>
        )}

        {/* Fill Confirmation Modal */}
        {showFillModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border bg-white dark:bg-slate-900 p-6 shadow-xl">
              <div className="flex items-center gap-3 mb-3 text-emerald-600 dark:text-emerald-400">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-900/40">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Mark Mandate as Filled?</h3>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
                Marking <strong>{mandate.title}</strong> as filled signals that your open headcount is met. Active candidate verification check-ins will be scheduled, and unselected referrals will be gracefully wrapped up.
              </p>
              <div className="flex items-center justify-end gap-3 pt-3 border-t">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowFillModal(false)}
                  disabled={actionLoading}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleFill}
                  disabled={actionLoading}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {actionLoading ? "Updating..." : "Yes, Mark as Filled"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Close Confirmation Modal */}
        {showCloseModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border bg-white dark:bg-slate-900 p-6 shadow-xl">
              <div className="flex items-center gap-3 mb-3 text-red-600 dark:text-red-400">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 dark:bg-red-900/40">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Close Mandate?</h3>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
                Are you sure you want to close <strong>{mandate.title}</strong>? Talent scouts will no longer be able to submit referrals, and candidate check-ins will verify the hiring status of any candidates currently in process.
              </p>
              <div className="flex items-center justify-end gap-3 pt-3 border-t">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowCloseModal(false)}
                  disabled={actionLoading}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleClose}
                  disabled={actionLoading}
                  className="bg-red-600 hover:bg-red-700 text-white"
                >
                  {actionLoading ? "Closing..." : "Close Mandate"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Draft Confirmation Modal */}
        {showDeleteModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border bg-white dark:bg-slate-900 p-6 shadow-xl">
              <div className="flex items-center gap-3 mb-3 text-red-600 dark:text-red-400">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 dark:bg-red-900/40">
                  <Trash2 className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Delete Draft Mandate?</h3>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
                Permanently delete draft <strong>{mandate.title}</strong>? This removes the unpublished draft from your workspace and cannot be undone.
              </p>
              <div className="flex items-center justify-end gap-3 pt-3 border-t">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={actionLoading}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleDeleteDraft}
                  disabled={actionLoading}
                  className="bg-red-600 hover:bg-red-700 text-white"
                >
                  {actionLoading ? "Deleting..." : "Delete Draft"}
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-5">
          {/* Top bar: Tab switcher + compact summary strip on pipeline view */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 w-fit">
              {(["pipeline", "description"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === tab
                      ? "bg-emerald-700 text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                    }`}
                >
                  {tab === "pipeline" ? "Candidate Pipeline" : "Role Details & JD"}
                </button>
              ))}
            </div>

            {activeTab === "pipeline" && (
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <div className="flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-slate-600 dark:text-slate-400">
                  <Users className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Referrals:</span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {(mandate as any).stats?.totalReferrals ?? mandate._count?.referrals ?? 0}
                  </strong>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-slate-600 dark:text-slate-400">
                  <FileText className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>Direct Apps:</span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {(mandate as any).stats?.totalApplications ?? mandate._count?.applications ?? 0}
                  </strong>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 px-3 py-1.5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Talent Scouts:</span>
                  <strong>
                    {(mandate as any).stats?.activeRecruiters ?? mandate._count?.participations ?? 0}
                  </strong>
                </div>
                {mandate.referralRewardAmount && (
                  <RewardBadge
                    amount={mandate.referralRewardAmount}
                    rewardType={mandate.referralRewardType}
                    currency={mandate.currency}
                    compensationMin={mandate.compensationMin}
                    compensationMax={mandate.compensationMax}
                  />
                )}
              </div>
            )}
          </div>

          {activeTab === "pipeline" && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg">Candidate Pipeline</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Applications and accepted referrals in your pipeline.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("description")}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline"
                >
                  View Requirements, Deadline &amp; JD →
                </button>
              </div>
              <PipelineKanban
                mandateId={id}
                mandateTitle={mandate.title}
                onUpdated={fetchMandate}
              />
            </div>
          )}

          {activeTab === "description" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
                <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-4">Job Description</h3>
                <div className="prose prose-sm max-w-none text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
                  {mandate.description}
                </div>
              </div>

              {/* Sidebar */}
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-4">Referral Stats</h3>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                      <span className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                        <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" /> Total Referrals
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {(mandate as any).stats?.totalReferrals ?? mandate._count?.referrals ?? 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                      <span className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                        <FileText className="h-4 w-4 text-teal-700 dark:text-teal-400" /> Direct Apps
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {(mandate as any).stats?.totalApplications ?? mandate._count?.applications ?? 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60">
                      <span className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Active Talent Scouts
                      </span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                        {(mandate as any).stats?.activeRecruiters ?? mandate._count?.participations ?? 0}
                      </span>
                    </div>
                  </div>

                  {/* Quick link to referral inbox */}
                  <button
                    onClick={() => router.push(`/mandates/${id}/referrals`)}
                    className="mt-4 w-full flex items-center justify-between p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors group"
                  >
                    <span className="flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                      <Inbox className="h-4 w-4" />
                      Open Referral Inbox
                    </span>
                    <span className="text-emerald-400 group-hover:translate-x-0.5 transition-transform">→</span>
                  </button>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-2">
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> Application Deadline
                  </h3>
                  {mandate.applicationDeadline ? (
                    <div>
                      <p className={isDeadlinePassed ? "text-sm font-semibold text-red-600 dark:text-red-400" : "text-sm font-semibold text-slate-800 dark:text-slate-200"}>
                        {new Date(mandate.applicationDeadline).toLocaleDateString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                      <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                        {isDeadlinePassed ? "Deadline has expired" : "Applications accepted until closing date"}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Open until filled</p>
                      <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">No fixed closing deadline set for this mandate</p>
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-4">Requirements</h3>
                  {formatRequiredExperience(mandate.requiredExperience) && (
                    <div className="mb-4">
                      <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                        Required Experience
                      </span>
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {formatRequiredExperience(mandate.requiredExperience)}
                      </p>
                    </div>
                  )}
                  {mandate.educationRequirement && (
                    <div className="mb-4">
                      <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                        Education / Minimum Qualification
                      </span>
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                        {mandate.educationRequirement}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {mandate.mandatorySkills.map((skill) => (
                      <SkillChip key={skill} skill={skill} />
                    ))}
                  </div>
                  {mandate.referralRewardAmount && (
                    <RewardBadge
                      amount={mandate.referralRewardAmount}
                      rewardType={mandate.referralRewardType}
                      currency={mandate.currency}
                      compensationMin={mandate.compensationMin}
                      compensationMax={mandate.compensationMax}
                    />
                  )}
                </div>

                {(mandate.hiringManagerName || mandate.teamDescription) && (
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-3">Team &amp; Reporting</h3>
                    {mandate.hiringManagerName && (
                      <div className="mb-3">
                        <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Reports To</span>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{mandate.hiringManagerName}</div>
                        {mandate.hiringManagerTitle && (
                          <div className="text-sm text-slate-500 dark:text-slate-400">{mandate.hiringManagerTitle}</div>
                        )}
                      </div>
                    )}
                    {mandate.teamDescription && (
                      <div>
                        <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">About the Team</span>
                        <div className="text-sm text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{mandate.teamDescription}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      );
}
