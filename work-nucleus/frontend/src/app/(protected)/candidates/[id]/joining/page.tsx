"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toaster";
import { readResponseError } from "@/lib/api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ArrowLeft, CheckCircle2, Copy, Eye, XCircle } from "lucide-react";

interface ChecklistItem {
  key: string;
  label: string;
  required?: boolean;
  owner: "CANDIDATE" | "HR";
}

interface Joining {
  id: string;
  status: string;
  joinDate: string;
  candidateToken?: string;
  submissions: Record<string, { status?: string; fileUrl?: string; reviewStatus?: string; reviewerNotes?: string }>;
  checklist: { id: string; name: string; items: ChecklistItem[] };
  offer: {
    id: string;
    application: {
      mandateId?: string | null;
      candidate: { id: string; name: string };
      mandate?: { title: string } | null;
      hiringPlan: { designation: string };
    };
  };
}

export default function HRCandidateJoiningPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Joining | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviseItemKey, setReviseItemKey] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v2/joining?applicationId=${id}`);
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to load joining record"));
      }
      const text = await res.text();
      const j = text ? JSON.parse(text) : null;
      setData(j ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load joining record");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function review(itemKey: string, decision: "APPROVED" | "NEEDS_REVISION") {
    if (!data) return;
    if (decision === "NEEDS_REVISION") {
      setReviseItemKey(itemKey);
      return;
    }
    await submitReview(itemKey, decision);
  }

  async function openSubmittedDoc(itemKey: string, fileUrl: string) {
    if (!data) return;
    if (/^https?:\/\//i.test(fileUrl)) {
      window.open(fileUrl, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      const res = await fetch(
        `/api/v2/joining/${data.id}/documents/${encodeURIComponent(itemKey)}`
      );
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Unable to load document"));
      }
      const j = await res.json();
      if (!j?.url) throw new Error("No document link returned");
      window.open(j.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to load document");
    }
  }

  async function submitReview(
    itemKey: string,
    decision: "APPROVED" | "NEEDS_REVISION",
    notes?: string
  ) {
    if (!data) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v2/joining/${data.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemKey, decision, notes }),
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Review failed"));
      toast.success(decision === "APPROVED" ? "Document approved" : "Revision requested");
      setReviseItemKey(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Review failed");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="p-6 text-slate-500 dark:text-slate-400">Loading joining record...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-2xl space-y-3">
        <Link href="/candidates" className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400 hover:underline">
          <ArrowLeft className="h-4 w-4" />
          Back to Candidates
        </Link>
        <p className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-400">{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 max-w-2xl space-y-3">
        <Link href="/candidates" className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400 hover:underline">
          <ArrowLeft className="h-4 w-4" />
          Back to Candidates
        </Link>
        <p className="text-slate-500 dark:text-slate-400">
          No joining record yet — it will be created automatically when the offer is signed.
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <Link
        href={
          data.offer.application.mandateId
            ? `/mandates/${data.offer.application.mandateId}`
            : "/candidates"
        }
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 mb-3"
      >
        <ArrowLeft className="h-4 w-4" />
        {data.offer.application.mandateId ? "Back to Mandate Pipeline" : "Back to Candidates"}
      </Link>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">
            Joining: {data.offer.application.candidate.name}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {data.offer.application.mandate?.title || data.offer.application.hiringPlan.designation} · Join date {new Date(data.joinDate).toLocaleDateString()}
          </p>
          <Badge className="mt-2">{data.status}</Badge>
        </div>
        {data.candidateToken && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const url = `${window.location.origin}/joining/${data.candidateToken}`;
                navigator.clipboard.writeText(url);
                toast.success("Candidate onboarding link copied");
              }}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              Copy Onboarding Link
            </Button>
            <Link
              href={`/joining/${data.candidateToken}?preview=1`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button type="button" size="sm" variant="outline">
                <Eye className="mr-1.5 h-3.5 w-3.5" />
                Preview Onboarding Form
              </Button>
            </Link>
          </div>
        )}
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Document submissions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.checklist.items
            .filter((i) => i.owner === "CANDIDATE")
            .map((item) => {
              const sub = data.submissions[item.key];
              return (
                <div key={item.key} className="flex items-start justify-between border rounded-md p-3">
                  <div>
                    <p className="font-medium">{item.label}</p>
                    {sub?.status === "SUBMITTED" ? (
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Submitted ·{" "}
                        {sub.fileUrl && !sub.fileUrl.startsWith("pending-upload://") ? (
                          <button
                            type="button"
                            className="cursor-pointer text-emerald-700 dark:text-emerald-400 underline hover:text-emerald-900 dark:hover:text-emerald-200 transition-colors"
                            onClick={() => openSubmittedDoc(item.key, sub.fileUrl!)}
                          >
                            view file
                          </button>
                        ) : (
                          "file pending"
                        )}
                        {sub.reviewStatus && ` · ${sub.reviewStatus}`}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-slate-500">Not submitted</p>
                    )}
                    {sub?.reviewerNotes && (
                      <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">Reviewer note: {sub.reviewerNotes}</p>
                    )}
                  </div>
                  {sub?.status === "SUBMITTED" && sub.reviewStatus !== "APPROVED" && (
                    <div className="flex gap-1">
                      <Button size="sm" onClick={() => review(item.key, "APPROVED")} disabled={busy}>
                        <CheckCircle2 className="w-4 h-4 mr-1" /> Approve
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => review(item.key, "NEEDS_REVISION")} disabled={busy}>
                        <XCircle className="w-4 h-4 mr-1" /> Revise
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={Boolean(reviseItemKey)}
        onClose={() => setReviseItemKey(null)}
        onConfirm={async (notes) => {
          if (reviseItemKey) {
            await submitReview(reviseItemKey, "NEEDS_REVISION", notes);
          }
        }}
        title="Request Document Revision"
        description="Specify what needs to be updated so the candidate can re-upload the document."
        confirmLabel="Request Revision"
        loading={busy}
        input={{
          label: "Revision notes",
          type: "textarea",
          required: true,
          placeholder: "Describe the issue or requested update...",
        }}
      />
    </div>
  );
}
