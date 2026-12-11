"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Calendar, CheckCircle2, ChevronRight, ClipboardCheck, ListChecks, Plus, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandLoader } from "@/components/ui/brand-loader";
import { PageHeader } from "@/components/shared/page-header";
import { toast } from "@/components/ui/toaster";
import { useProfile } from "@/hooks/use-profile";
import { readResponseError } from "@/lib/api";
import { CreateGoalDialog } from "@/components/appraisal/create-goal-dialog";
import { cn } from "@/lib/utils";

const STAGES = [
  "DRAFT",
  "GOAL_SETTING",
  "SELF_ASSESSMENT",
  "MANAGER_REVIEW",
  "PEER_FEEDBACK",
  "CALIBRATION",
  "COMMUNICATED",
  "CLOSED",
] as const;

interface CycleDetail {
  id: string;
  name: string;
  type: string;
  status: string;
  startDate: string;
  endDate: string;
  goalSettingDeadline: string;
  selfAssessmentDeadline: string;
  managerReviewDeadline: string;
  calibrationDeadline: string;
  ratingScale?: Array<{ value: number; label: string }>;
}

interface CycleGoalRow {
  id: string;
  title: string;
  type: string;
  weight: number;
  status: string;
  employee?: { id: string; name: string; email: string };
  manager?: { id: string; name: string; email: string };
}

function formatDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString();
}

export default function AdminAppraisalCycleDetailPage() {
  const { cycleId } = useParams<{ cycleId: string }>();
  const { profile } = useProfile();
  const [cycle, setCycle] = useState<CycleDetail | null>(null);
  const [cycleGoals, setCycleGoals] = useState<CycleGoalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [goalModalOpen, setGoalModalOpen] = useState(false);

  const loadCycle = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cycleRes, goalsRes] = await Promise.all([
        fetch(`/api/v2/appraisal/cycles/${cycleId}`),
        fetch(`/api/v2/appraisal/goals/cycle/${cycleId}`).catch(() => null),
      ]);
      if (!cycleRes.ok) {
        throw new Error(await readResponseError(cycleRes, "Appraisal cycle could not be loaded"));
      }
      setCycle(await cycleRes.json());
      if (goalsRes && goalsRes.ok) {
        const g = await goalsRes.json().catch(() => []);
        setCycleGoals(Array.isArray(g) ? g : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cycle");
    } finally {
      setLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    loadCycle();
  }, [loadCycle]);

  async function agreeGoal(goalId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/v2/appraisal/goals/${goalId}/agree`, { method: "POST" });
      if (!res.ok) throw new Error(await readResponseError(res, "Failed to agree goal"));
      toast.success("Goal agreed");
      await loadCycle();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to agree goal");
    } finally {
      setBusy(false);
    }
  }

  async function advanceStage() {
    if (!cycle) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v2/appraisal/cycles/${cycle.id}/advance`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Advance failed"));
      }
      const body = await res.json();
      toast.success(`Advanced cycle to ${body?.status || "next stage"}`);
      setCycle(body);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to advance stage");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <BrandLoader fullscreen={false} message="Loading appraisal cycle..." />;
  }

  if (error || !cycle) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <Card className="border-rose-200 dark:border-rose-800 bg-rose-50/40">
          <CardHeader>
            <CardTitle className="text-rose-900">Cycle Unavailable</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-rose-700 dark:text-rose-400">{error || "Cycle not found."}</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadCycle}>
                Retry
              </Button>
              <Link href="/admin/appraisal/cycles">
                <Button variant="ghost" size="sm">
                  <ArrowLeft className="h-4 w-4" />
                  Back to Cycles
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const currentStageIndex = STAGES.indexOf(cycle.status as (typeof STAGES)[number]);
  const scale = Array.isArray(cycle.ratingScale) ? cycle.ratingScale : [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Appraisal Administration"
        title={cycle.name}
        subtitle={
          <span className="inline-flex items-center gap-2">
            <Badge variant="outline">{cycle.type}</Badge>
            <Badge>{cycle.status}</Badge>
            <span>
              {formatDate(cycle.startDate)} – {formatDate(cycle.endDate)}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/appraisal/cycles">
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4" />
                Cycles
              </Button>
            </Link>
            <Link href={`/appraisal/cycles/${cycle.id}/assessment`}>
              <Button variant="outline" size="sm">
                <ClipboardCheck className="h-4 w-4" />
                Self-Assessment
              </Button>
            </Link>
            <Link href="/appraisal">
              <Button variant="outline" size="sm">
                <Scale className="h-4 w-4" />
                Appraisal Hub
              </Button>
            </Link>
            {cycle.status !== "CLOSED" && (
              <Button size="sm" disabled={busy} onClick={advanceStage}>
                {busy ? "Advancing..." : "Advance Stage"}
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Stage Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {STAGES.map((stage, idx) => {
              const completed = currentStageIndex > idx;
              const active = currentStageIndex === idx;
              return (
                <div
                  key={stage}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                    active
                      ? "border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300"
                      : completed
                        ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">{stage.replace(/_/g, " ")}</span>
                    {completed && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              Deadlines & Milestones
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {[
              ["Cycle Start", cycle.startDate],
              ["Goal Setting Deadline", cycle.goalSettingDeadline],
              ["Self-Assessment Deadline", cycle.selfAssessmentDeadline],
              ["Manager Review Deadline", cycle.managerReviewDeadline],
              ["Calibration Deadline", cycle.calibrationDeadline],
              ["Cycle End", cycle.endDate],
            ].map(([label, date]) => (
              <div key={label} className="flex items-center justify-between py-2.5">
                <span className="text-slate-600 dark:text-slate-400">{label}</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">{formatDate(date)}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Configured Rating Scale</CardTitle>
          </CardHeader>
          <CardContent>
            {scale.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Default scale configured.</p>
            ) : (
              <div className="space-y-2">
                {scale.map((item) => (
                  <div
                    key={item.value}
                    className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/60 px-3 py-2 text-sm"
                  >
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">{item.value}</span>
                    <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              Cycle Goals ({cycleGoals.length})
            </CardTitle>
            {cycleGoals.length === 0 ? (
              <Badge variant="warning">At least 1 goal required for SELF_ASSESSMENT</Badge>
            ) : (
              <Badge variant="success">Ready for stage progression</Badge>
            )}
          </div>
          <Button size="sm" onClick={() => setGoalModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Goal
          </Button>
        </CardHeader>
        <CardContent>
          {cycleGoals.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No employee goals have been created for this cycle yet. Add a goal to unblock advancing past Goal Setting.
            </p>
          ) : (
            <div className="space-y-2">
              {cycleGoals.map((g) => (
                <div
                  key={g.id}
                  className="flex flex-col gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{g.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {g.employee?.name || "Employee"} · Reviewer: {g.manager?.name || "Manager"} · {g.type} · {g.weight}%
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={g.status === "AGREED" ? "success" : "secondary"}>
                      {g.status}
                    </Badge>
                    {g.status !== "AGREED" && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => agreeGoal(g.id)}>
                        Agree
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <CreateGoalDialog
        open={goalModalOpen}
        onClose={() => setGoalModalOpen(false)}
        onCreated={() => {
          setGoalModalOpen(false);
          loadCycle();
        }}
        cycles={[cycle]}
        defaultCycleId={cycle.id}
        currentUserId={profile?.id}
        currentUserRole={profile?.role}
      />
    </div>
  );
}
