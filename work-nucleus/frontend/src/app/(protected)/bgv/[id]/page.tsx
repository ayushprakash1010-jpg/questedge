"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { RefreshCw, Sparkles } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BrandLoader } from "@/components/ui/brand-loader";
import { toast } from "@/components/ui/toaster";
import { readResponseError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmailConsentLinkButton } from "@/components/bgv/email-consent-link-button";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/shared/data-table";

interface OverrideEntry {
  userId?: string;
  actorName?: string;
  from?: string;
  to?: string;
  justification?: string;
  at?: string;
}

interface Check {
  id: string;
  type: string;
  status: string;
  finding: string;
  reportUrl: string | null;
  costInPaise: number | null;
  retryCount: number;
  failureReason: string | null;
  startedAt: string | null;
  completedAt: string | null;
  response?: { overrides?: OverrideEntry[] } | null;
}

interface AiSummary {
  overall_recommendation?: string;
  key_findings?: string[];
  discrepancies?: Array<{ check: string; severity: string; recommended_action: string }>;
  executive_summary?: string;
  cancelledReason?: string;
  cancelledAt?: string;
}

interface ProfileDetail {
  id: string;
  status: string;
  vendor: string;
  riskScore: string | null;
  consentedAt: string | null;
  consentSignedName?: string | null;
  consentNoticeVersion?: string | null;
  startedAt: string | null;
  completedAt: string | null;
  retentionDays: number;
  candidate: { id: string; name: string; email: string; phone: string | null };
  offer: { id: string; status: string } | null;
  checks: Check[];
  aiSummary: AiSummary | null;
}

const bgvStatusVariant: Record<string, BadgeProps["variant"]> = {
  CONSENT_PENDING: "warning",
  IN_PROGRESS: "info",
  NEEDS_REVIEW: "warning",
  COMPLETED: "success",
  CANCELLED: "secondary",
};

const riskVariant: Record<string, BadgeProps["variant"]> = {
  GREEN: "success",
  AMBER: "warning",
  RED: "destructive",
};

const findingVariant: Record<string, BadgeProps["variant"]> = {
  PENDING: "secondary",
  CLEAR: "success",
  DISCREPANCY: "destructive",
  UNABLE_TO_VERIFY: "warning",
};

export default function BgvDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<ProfileDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [overrideCheckId, setOverrideCheckId] = useState<string | null>(null);

  async function refresh() {
    setError(null);
    try {
      const res = await fetch(`/api/v2/bgv/${id}`);
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to load BGV profile"));
      }
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load BGV profile");
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function retry(checkId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/v2/bgv/checks/${checkId}/retry`, { method: "POST" });
      if (!res.ok) throw new Error(await readResponseError(res, "Retry failed"));
      await refresh();
      toast.success("Check retry queued");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Retry failed");
    } finally {
      setBusy(false);
    }
  }

  function override(checkId: string) {
    setOverrideCheckId(checkId);
  }

  const [cancelOpen, setCancelOpen] = useState(false);
  const [regeneratingAi, setRegeneratingAi] = useState(false);
  const [activeTab, setActiveTab] = useState("checks");

  async function regenerateSummary() {
    setRegeneratingAi(true);
    try {
      const res = await fetch(`/api/v2/bgv/${id}/ai-summary`, { method: "POST" });
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to regenerate AI summary"));
      }
      const updated = await res.json();
      setData(updated);
      toast.success("AI summary updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to regenerate AI summary");
    } finally {
      setRegeneratingAi(false);
    }
  }

  async function submitCancel(reason?: string) {
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v2/bgv/${id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Cancellation failed"));
      setCancelOpen(false);
      await refresh();
      toast.success("BGV profile cancelled");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cancellation failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitOverride(finding?: string, justification?: string) {
    if (!overrideCheckId || !finding || !justification) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v2/bgv/checks/${overrideCheckId}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finding, justification }),
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Override failed"));
      setOverrideCheckId(null);
      await refresh();
      toast.success("Finding overridden");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Override failed");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <Card className="border-rose-200 dark:border-rose-800 bg-rose-50/40">
          <CardHeader>
            <CardTitle className="text-rose-900">Unable to load BGV profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={refresh}>
                Retry
              </Button>
              <Link href="/bgv">
                <Button variant="ghost" size="sm">
                  ← All BGV profiles
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!data) {
    return <BrandLoader fullscreen={false} message="Loading background verification profile..." />;
  }

  const clearedCount = data.checks.filter(
    (c) => c.finding === "CLEAR" || c.finding === "OVERRIDDEN_CLEAR"
  ).length;
  const discrepancyCount = data.checks.filter(
    (c) => c.finding === "DISCREPANCY" || c.status === "FAILED"
  ).length;
  const canRegenerateAi =
    data.status !== "CANCELLED" &&
    data.checks.length > 0 &&
    data.checks.every((c) => c.status !== "QUEUED" && c.status !== "IN_PROGRESS");

  return (
    <div className="mx-auto max-w-6xl pb-8">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs mb-6">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Link
            href="/bgv"
            className="text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 font-medium transition-colors"
          >
            ← All BGV profiles
          </Link>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          <Badge variant={bgvStatusVariant[data.status] ?? "outline"}>
            {data.status.replace(/_/g, " ")}
          </Badge>
          {data.riskScore && (
            <Badge variant={riskVariant[data.riskScore] ?? "outline"}>
              {data.riskScore}
            </Badge>
          )}
          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
            {clearedCount} / {data.checks.length} checks clear
          </span>
          {discrepancyCount > 0 && (
            <span className="inline-flex items-center rounded-full border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
              {discrepancyCount} attention needed
            </span>
          )}
        </div>

        <header className="mt-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {data.candidate.name}
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {data.candidate.email} · vendor {data.vendor}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canRegenerateAi && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={regenerateSummary}
                disabled={regeneratingAi || busy}
                className="border-purple-200 dark:border-purple-900/60 bg-purple-50/70 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 hover:bg-purple-100/70 dark:hover:bg-purple-900/50"
              >
                {regeneratingAi ? (
                  <>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Regenerating...
                  </>
                ) : (
                  <>
                    <Sparkles className="mr-1.5 h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                    Regenerate AI summary
                  </>
                )}
              </Button>
            )}
            {data.status === "CONSENT_PENDING" && (
              <EmailConsentLinkButton profileId={data.id} variant="outline" disabled={busy} />
            )}
            {data.status !== "CANCELLED" && data.status !== "COMPLETED" && (
              <Button
                size="sm"
                variant="outline"
                className="border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                onClick={() => setCancelOpen(true)}
                disabled={busy}
              >
                Cancel BGV
              </Button>
            )}
          </div>
        </header>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="checks">
            Verification checks ({data.checks.length})
          </TabsTrigger>
          <TabsTrigger value="ai">AI risk summary</TabsTrigger>
          <TabsTrigger value="audit">Audit trail</TabsTrigger>
        </TabsList>

        <TabsContent value="checks">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
            <Card>
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle>Verification checks</CardTitle>
                {data.checks.some((c) => c.status === "QUEUED" || c.status === "FAILED") && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Vendor check pending or failed? Use <strong>HR override</strong> to record manual verification.
                  </p>
                )}
              </CardHeader>
              <CardContent className="px-0 pb-0">
                <DataTable className="rounded-none border-0 shadow-none">
                  <DataTableHeader>
                    <tr>
                      <DataTableHead>Check</DataTableHead>
                      <DataTableHead>Status</DataTableHead>
                      <DataTableHead>Finding</DataTableHead>
                      <DataTableHead>Cost</DataTableHead>
                      <DataTableHead>Actions</DataTableHead>
                    </tr>
                  </DataTableHeader>
                  <DataTableBody>
                    {data.checks.map((c) => {
                      const needsAttention =
                        c.finding === "DISCREPANCY" || c.status === "FAILED";
                      return (
                        <DataTableRow
                          key={c.id}
                          className={
                            needsAttention
                              ? "bg-rose-50/40 dark:bg-rose-950/20"
                              : undefined
                          }
                        >
                          <DataTableCell className="font-medium text-slate-900 dark:text-slate-100">
                            {c.type}
                          </DataTableCell>
                          <DataTableCell>
                            <span>{c.status}</span>
                            {c.failureReason && (
                              <p className="mt-0.5 max-w-xs text-[11px] text-rose-600 dark:text-rose-400">
                                {c.failureReason}
                              </p>
                            )}
                          </DataTableCell>
                          <DataTableCell>
                            <Badge variant={findingVariant[c.finding] ?? "outline"}>
                              {c.finding.replace(/_/g, " ")}
                            </Badge>
                          </DataTableCell>
                          <DataTableCell className="tabular-nums">
                            {c.costInPaise ? `₹${(c.costInPaise / 100).toFixed(2)}` : "—"}
                          </DataTableCell>
                          <DataTableCell>
                            <div className="flex flex-wrap gap-2">
                              {c.status === "FAILED" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => retry(c.id)}
                                  disabled={busy}
                                >
                                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => override(c.id)}
                                disabled={busy}
                              >
                                HR override
                              </Button>
                              {c.reportUrl && (
                                <a
                                  className="self-center text-xs font-medium text-emerald-700 dark:text-emerald-400 underline"
                                  href={c.reportUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Report
                                </a>
                              )}
                            </div>
                          </DataTableCell>
                        </DataTableRow>
                      );
                    })}
                  </DataTableBody>
                </DataTable>
              </CardContent>
            </Card>

            {/* Right Advisory Card (Advisory Only) */}
            <Card className="border-purple-200/80 dark:border-purple-900/60 bg-purple-50/40 dark:bg-purple-950/20">
              <CardHeader className="pb-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-800 dark:text-purple-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    AI Summary
                    {data.riskScore ? ` · ${data.riskScore.replace(/_/g, " ")}` : ""}
                  </span>
                  <span className="rounded-full border border-purple-200 dark:border-purple-800 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                    Advisory only
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {data.aiSummary ? (
                  <>
                    {data.aiSummary.overall_recommendation && (
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {data.aiSummary.overall_recommendation}
                      </p>
                    )}
                    {data.aiSummary.executive_summary && (
                      <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                        {data.aiSummary.executive_summary}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab("ai")}
                      className="text-xs font-semibold text-purple-700 dark:text-purple-300 hover:underline"
                    >
                      View full AI breakdown →
                    </button>
                  </>
                ) : (
                  <p className="leading-relaxed text-slate-600 dark:text-slate-400">
                    AI advisory summary generates automatically once vendor checks finish, or record a manual HR override anytime.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="ai">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <CardTitle className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-purple-600 to-purple-700">
                    <Sparkles className="h-3.5 w-3.5 text-white" />
                  </div>
                  AI advisory (review only)
                </CardTitle>
                <span className="rounded-full border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                  Advisory only
                </span>
              </div>
              {canRegenerateAi && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={regenerateSummary}
                    disabled={regeneratingAi || busy}
                    className="border-purple-200 dark:border-purple-900/60 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/40"
                  >
                    {regeneratingAi ? (
                      <>
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        Regenerating...
                      </>
                    ) : (
                      <>
                        <Sparkles className="mr-1.5 h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                        Regenerate AI Summary
                      </>
                    )}
                  </Button>
                )}
            </CardHeader>
            <CardContent className="space-y-4">
              {!data.aiSummary && (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  AI summary is generated once all checks reach a terminal state.
                </p>
              )}
              {data.aiSummary && (
                <>
                  {data.aiSummary.cancelledReason && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-700 dark:text-slate-300">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">Verification Cancelled</p>
                      <p className="mt-1">{data.aiSummary.cancelledReason}</p>
                      {data.aiSummary.cancelledAt && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Cancelled at {new Date(data.aiSummary.cancelledAt).toLocaleString()}
                        </p>
                      )}
                    </div>
                  )}
                  {data.aiSummary.overall_recommendation && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Recommendation
                      </p>
                      <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {data.aiSummary.overall_recommendation}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Advisory only — final hiring decision rests with HR.
                      </p>
                    </div>
                  )}
                  {data.aiSummary.executive_summary && (
                    <div>
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Executive summary
                      </p>
                      <p className="text-sm text-slate-700 dark:text-slate-300">
                        {data.aiSummary.executive_summary}
                      </p>
                    </div>
                  )}
                  {Array.isArray(data.aiSummary.key_findings) &&
                    data.aiSummary.key_findings.length > 0 && (
                      <div>
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Key findings
                        </p>
                        <ul className="list-inside list-disc space-y-1 text-sm text-slate-700 dark:text-slate-300">
                          {data.aiSummary.key_findings.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  {Array.isArray(data.aiSummary.discrepancies) &&
                    data.aiSummary.discrepancies.length > 0 && (
                      <div>
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Discrepancies
                        </p>
                        <ul className="space-y-2 text-sm">
                          {data.aiSummary.discrepancies.map((d, i) => (
                            <li
                              key={i}
                              className="rounded-md border border-slate-200/60 dark:border-slate-800 p-2"
                            >
                              <Badge variant="warning">{d.severity}</Badge>{" "}
                              <strong className="ml-1 text-slate-900 dark:text-slate-100">{d.check}</strong>
                              <p className="mt-1 text-slate-600 dark:text-slate-400">
                                {d.recommended_action}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Consent &amp; retention</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm text-slate-700 dark:text-slate-300 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Consent recorded
                </p>
                <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {data.consentedAt
                    ? new Date(data.consentedAt).toLocaleString()
                    : "—"}
                </p>
                {data.consentSignedName && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Signed by {data.consentSignedName}
                    {data.consentNoticeVersion && ` · Notice version ${data.consentNoticeVersion}`}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Started
                </p>
                <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {data.startedAt
                    ? new Date(data.startedAt).toLocaleString()
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Completed
                </p>
                <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {data.completedAt
                    ? new Date(data.completedAt).toLocaleString()
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Retention policy
                </p>
                <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {data.retentionDays} days post-completion
                </p>
              </div>
              {data.offer && (
                <div className="sm:col-span-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Linked offer
                  </p>
                  <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                    <Link
                      href={`/offers/${data.offer.id}`}
                      className="text-emerald-700 dark:text-emerald-400 underline"
                    >
                      {data.offer.id.slice(0, 8)}…
                    </Link>{" "}
                    ({data.offer.status})
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Manual Override History</CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {(() => {
                const overrideRows = data.checks
                  .flatMap((c) =>
                    (c.response?.overrides ?? []).map((o, idx) => ({
                      key: `${c.id}-${idx}`,
                      checkType: c.type,
                      from: o.from || "PENDING",
                      to: o.to || c.finding,
                      justification: o.justification || "—",
                      actor: o.actorName || o.userId || "HR Admin",
                      at: o.at || "",
                    }))
                  )
                  .sort(
                    (a, b) =>
                      new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime()
                  );

                if (overrideRows.length === 0) {
                  return (
                    <p className="px-6 pb-6 text-sm text-slate-500 dark:text-slate-400">
                      No manual overrides recorded — all checks were resolved via automated vendor checks.
                    </p>
                  );
                }

                return (
                  <DataTable className="rounded-none border-0 shadow-none">
                    <DataTableHeader>
                      <tr>
                        <DataTableHead>Check</DataTableHead>
                        <DataTableHead>Change</DataTableHead>
                        <DataTableHead>Justification</DataTableHead>
                        <DataTableHead>Reviewed By</DataTableHead>
                        <DataTableHead>Timestamp</DataTableHead>
                      </tr>
                    </DataTableHeader>
                    <DataTableBody>
                      {overrideRows.map((entry) => (
                        <DataTableRow key={entry.key}>
                          <DataTableCell className="font-medium text-slate-900 dark:text-slate-100">
                            {entry.checkType}
                          </DataTableCell>
                          <DataTableCell>
                            <span className="text-xs text-slate-500 dark:text-slate-400">{entry.from}</span>
                            <span className="mx-1.5 text-slate-400 dark:text-slate-500">→</span>
                            <Badge variant={findingVariant[entry.to] ?? "outline"}>
                              {entry.to}
                            </Badge>
                          </DataTableCell>
                          <DataTableCell className="max-w-xs text-sm text-slate-700 dark:text-slate-300">
                            {entry.justification}
                          </DataTableCell>
                          <DataTableCell className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            {entry.actor}
                          </DataTableCell>
                          <DataTableCell className="text-xs text-slate-500 dark:text-slate-400">
                            {entry.at ? new Date(entry.at).toLocaleString() : "—"}
                          </DataTableCell>
                        </DataTableRow>
                      ))}
                    </DataTableBody>
                  </DataTable>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={Boolean(overrideCheckId)}
        onClose={() => setOverrideCheckId(null)}
        onConfirm={submitOverride}
        title="Override BGV Check Finding"
        description="This manual override is permanently recorded in the audit log."
        confirmLabel="Apply Override"
        loading={busy}
        input={{
          label: "Override Finding",
          type: "select",
          required: true,
          defaultValue: "CLEAR",
          options: [
            { value: "CLEAR", label: "CLEAR" },
            { value: "DISCREPANCY", label: "DISCREPANCY" },
            { value: "UNABLE_TO_VERIFY", label: "UNABLE_TO_VERIFY" },
          ],
        }}
        secondInput={{
          label: "Justification (audit-logged)",
          type: "textarea",
          required: true,
          minLength: 5,
          placeholder: "Provide evidence or reason for manual override (min 5 characters)...",
        }}
      />
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={submitCancel}
        title="Cancel Background Verification"
        description="This stops pending vendor checks and marks the BGV profile as CANCELLED. You can re-initiate a fresh verification later if needed."
        confirmLabel="Cancel BGV"
        variant="danger"
        loading={busy}
        input={{
          label: "Cancellation reason",
          type: "textarea",
          required: true,
          minLength: 3,
          placeholder: "e.g., Candidate withdrew offer",
        }}
      />
    </div>
  );
}
