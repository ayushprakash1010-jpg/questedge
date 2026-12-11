"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/ui/brand-loader";
import { toast } from "@/components/ui/toaster";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import { ArrowLeft, CheckCircle2, Upload, Clock, AlertCircle, Eye } from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

interface ChecklistItem {
  key: string;
  label: string;
  required?: boolean;
  docTypes?: string[];
  owner: "CANDIDATE" | "HR";
}

interface SubmissionRecord {
  status?: string;
  fileUrl?: string;
  submittedAt?: string;
  reviewStatus?: string;
  reviewerNotes?: string;
}

interface JoiningView {
  id: string;
  status: string;
  joinDate: string;
  submissions: Record<string, SubmissionRecord>;
  checklist: { id: string; name: string; items: ChecklistItem[] };
  offer: {
    organization: { name: string };
    application: { candidate: { name: string; email: string } };
  };
}

export default function PublicJoiningPage() {
  return (
    <Suspense fallback={<BrandLoader message="Loading onboarding checklist..." />}>
      <PublicJoiningContent />
    </Suspense>
  );
}

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  READY_TO_JOIN: {
    label: "Ready to Join",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  IN_PROGRESS: {
    label: "In Progress",
    className:
      "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300",
  },
  COMPLETED: {
    label: "Completed",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  PENDING: {
    label: "Pending",
    className:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  },
};

function formatJoiningStatus(status: string) {
  return (
    STATUS_LABELS[status] ?? {
      label: status
        .toLowerCase()
        .split("_")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" "),
      className:
        "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
    }
  );
}

const MIME_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/jpg": "JPG",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
};

function formatDocTypes(docTypes?: string[]) {
  if (!docTypes || docTypes.length === 0) return "Any document";
  return docTypes
    .map((t) => MIME_LABELS[t.toLowerCase()] ?? t.replace(/^\./, "").toUpperCase())
    .join(", ");
}

function PublicJoiningContent() {
  const { token } = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "1";
  const shell = useOptionalWorkspaceShell();
  const backHref =
    shell?.userType === "company"
      ? "/candidates"
      : shell?.userType === "recruiter"
        ? "/recruiter/applications"
        : "/candidate/applications";
  const backLabel =
    shell?.userType === "company" ? "Back to Candidates" : "Back to Applications & Referrals";
  const [data, setData] = useState<JoiningView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch(`${API_BASE}/api/v2/public/joining/${token}`);
    if (!res.ok) {
      setError("Joining record not found");
      return;
    }
    setData(await res.json());
  }

  useEffect(() => {
    refresh().catch((err) => setError(err instanceof Error ? err.message : "Error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function handleUpload(item: ChecklistItem, file: File) {
    setUploading(item.key);
    try {
      // Re-using the public-apply upload endpoint pattern: POST as multipart, get S3 key
      const fd = new FormData();
      fd.append("file", file);
      const upRes = await fetch(`${API_BASE}/api/v2/public/joining/${token}/upload`, {
        method: "POST",
        body: fd,
      }).catch(() => null);

      if (!upRes || !upRes.ok) {
        let msg = "Document upload failed. Please check the file format and try again.";
        if (upRes) {
          const errBody = await upRes.json().catch(() => null);
          msg = errBody?.error?.message || errBody?.message || msg;
        }
        throw new Error(msg);
      }

      const j = await upRes.json();
      const fileUrl = j.key ?? j.fileUrl;
      if (!fileUrl) {
        throw new Error("Document upload succeeded without a storage key");
      }

      const res = await fetch(`${API_BASE}/api/v2/public/joining/${token}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemKey: item.key, fileUrl }),
      });
      if (!res.ok) throw new Error("Failed to record submission");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(null);
    }
  }

  if (error) {
    return (
      <div className={shell ? "mx-auto max-w-md py-12" : "flex flex-1 items-center justify-center px-4 py-12"}>
        <Card className="w-full max-w-md">
          <CardContent className="p-8 text-center">
            <AlertCircle className="mx-auto mb-4 h-12 w-12 text-red-500" />
            <p className="text-lg font-medium text-slate-900 dark:text-slate-100">{error}</p>
            {shell && (
              <Link
                href={backHref}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLabel}
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }
  if (!data) {
    return <BrandLoader message="Loading onboarding checklist..." />;
  }

  const items = data.checklist.items.filter((i) => i.owner === "CANDIDATE");
  const submitted = items.filter((i) => data.submissions[i.key]?.status === "SUBMITTED").length;
  const statusMeta = formatJoiningStatus(data.status);

  return (
    <div className={shell ? "mx-auto max-w-3xl space-y-6 pb-8" : "mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12 space-y-6"}>
      <div>
        {shell && (
          <Link
            href={backHref}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Link>
        )}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              PRE-ONBOARDING CHECKLIST
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
              {data.offer.organization.name}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Hi {data.offer.application.candidate.name}, welcome! Please upload the following documents before your join
              date ({new Date(data.joinDate).toLocaleDateString()}).
            </p>
          </div>
          <Badge variant="outline" className={`shrink-0 px-2.5 py-1 text-xs font-semibold ${statusMeta.className}`}>
            {statusMeta.label}
          </Badge>
        </header>
      </div>

      {isPreview && (
        <Card className="border-slate-200 bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900">
          <CardContent className="flex items-center gap-2.5 p-4 text-sm text-slate-600 dark:text-slate-300">
            <Eye className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
            <span>
              <strong>HR Preview Mode</strong> — Document uploads are disabled in preview. Candidates upload directly from their QuestEdge Candidate Portal.
            </span>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
            {submitted} of {items.length} documents submitted
          </p>
          <div className="mt-2 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-2 rounded-full bg-emerald-600 transition-all"
              style={{ width: `${items.length === 0 ? 0 : (submitted / items.length) * 100}%` }}
            />
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {items.map((item) => {
          const sub = data.submissions[item.key];
          return (
            <Card key={item.key}>
              <CardContent className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{item.label}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatDocTypes(item.docTypes)}
                    {item.required === false ? " · Optional" : " · Required"}
                  </p>
                  {sub?.reviewStatus === "NEEDS_REVISION" && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      HR requested a revision: {sub.reviewerNotes ?? "please re-upload"}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 self-end sm:self-center">
                  {sub?.status === "SUBMITTED" && sub.reviewStatus === "APPROVED" && (
                    <span className="flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" /> Approved
                    </span>
                  )}
                  {sub?.status === "SUBMITTED" && sub.reviewStatus !== "APPROVED" && (
                    <span className="flex items-center gap-1 text-sm text-slate-500 dark:text-slate-400">
                      <Clock className="h-4 w-4" /> In review
                    </span>
                  )}
                  {!isPreview && (
                    <label className="cursor-pointer">
                      <input
                        type="file"
                        className="hidden"
                        accept={item.docTypes?.join(",")}
                        disabled={uploading === item.key}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUpload(item, f);
                        }}
                      />
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                        <Upload className="h-3.5 w-3.5" />
                        {sub?.status === "SUBMITTED" ? "Replace" : "Upload"}
                      </span>
                    </label>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
