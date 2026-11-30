"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/ui/brand-loader";
import { toast } from "@/components/ui/toaster";
import { CheckCircle2, Upload, Clock, AlertCircle, Eye } from "lucide-react";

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

function PublicJoiningContent() {
  const { token } = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "1";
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
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-8">
        <Card className="max-w-md w-full">
          <CardContent className="p-8 text-center">
            <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
            <p className="text-lg font-medium">{error}</p>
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

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <header className="mb-8">
          <p className="text-sm uppercase tracking-wider text-slate-500">Pre-onboarding</p>
          <h1 className="mt-2 text-3xl font-semibold text-slate-900">{data.offer.organization.name}</h1>
          <p className="mt-1 text-slate-600">
            Hi {data.offer.application.candidate.name}, welcome! Please upload the following documents before your join
            date ({new Date(data.joinDate).toLocaleDateString()}).
          </p>
          <Badge className="mt-3">{data.status}</Badge>
        </header>

        {isPreview && (
          <Card className="mb-4 border-slate-200 bg-slate-100/80">
            <CardContent className="flex items-center gap-2.5 p-4 text-sm text-slate-600">
              <Eye className="h-4 w-4 shrink-0 text-slate-500" />
              <span>
                <strong>HR Preview Mode</strong> — Document uploads are disabled in preview. Candidates upload directly from their QuestEdge Candidate Portal.
              </span>
            </CardContent>
          </Card>
        )}

        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-slate-600">
              {submitted} of {items.length} documents submitted
            </p>
            <div className="w-full bg-slate-200 rounded-full h-2 mt-2">
              <div
                className="bg-emerald-500 h-2 rounded-full transition-all"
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
                <CardContent className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium text-slate-900">{item.label}</p>
                    <p className="text-xs text-slate-500">
                      {item.docTypes?.join(", ") ?? "Any document"}
                      {item.required === false ? " · Optional" : " · Required"}
                    </p>
                    {sub?.reviewStatus === "NEEDS_REVISION" && (
                      <p className="text-xs text-amber-700 mt-1">
                        HR requested a revision: {sub.reviewerNotes ?? "please re-upload"}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {sub?.status === "SUBMITTED" && sub.reviewStatus === "APPROVED" && (
                      <span className="text-emerald-600 text-sm flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" /> Approved
                      </span>
                    )}
                    {sub?.status === "SUBMITTED" && sub.reviewStatus !== "APPROVED" && (
                      <span className="text-slate-500 text-sm flex items-center gap-1">
                        <Clock className="w-4 h-4" /> In review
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
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 text-sm border rounded-md bg-white hover:bg-slate-50">
                          <Upload className="w-3.5 h-3.5" />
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
    </div>
  );
}
