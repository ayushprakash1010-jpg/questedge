"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Download, ExternalLink, X, FileText, AlertCircle } from "lucide-react";
import { BrandLoader } from "@/components/ui/brand-loader";
import { getClientApiUrl, getDemoRole } from "@/lib/api";
import { extractTextFromDocxBuffer } from "@/lib/pdf-extract";

type ResumeFormat = "pdf" | "docx" | "doc";

function detectResumeFormat(url: string | null): ResumeFormat {
  if (!url) return "pdf";
  const lower = url.toLowerCase();
  try {
    const parsed = new URL(url, typeof window !== "undefined" ? window.location.origin : "https://questedge.in");
    const pathLower = decodeURIComponent(parsed.pathname).toLowerCase();
    const disposition = decodeURIComponent(
      parsed.searchParams.get("response-content-disposition") || "",
    ).toLowerCase();
    if (pathLower.endsWith(".docx") || disposition.includes(".docx")) return "docx";
    if (pathLower.endsWith(".doc") || disposition.includes(".doc")) return "doc";
  } catch {
    if (lower.includes(".docx")) return "docx";
    if (lower.includes(".doc")) return "doc";
  }
  return "pdf";
}

function ResumeViewerContent() {
  const searchParams = useSearchParams();
  const candidateId = searchParams.get("candidateId");
  const isMyResume = searchParams.get("myResume") === "true";
  const scope = searchParams.get("scope");
  const rawName = searchParams.get("name") || "Candidate";
  const cleanName = rawName.trim().replace(/[^a-zA-Z0-9_-]/g, "_") || "Candidate";

  const [resumeUrl, setResumeUrl] = useState<string | null>(null);
  const [docFormat, setDocFormat] = useState<ResumeFormat>("pdf");
  const [docxText, setDocxText] = useState<string | null>(null);
  const [docxLoading, setDocxLoading] = useState(false);
  const [docxError, setDocxError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    // Set browser tab title dynamically so it never shows "(anonymous)"
    document.title = `${rawName} - Resume | QuestEdge`;
  }, [rawName]);

  const loadResumeUrl = async () => {
    try {
      setLoading(true);
      setError(null);
      setDocxText(null);
      setDocxError(null);

      const tokenRes = await fetch("/api/auth/token");
      if (!tokenRes.ok) {
        throw new Error("Authentication required. Please sign in.");
      }
      const { accessToken } = await tokenRes.json();
      const apiUrl = getClientApiUrl();
      const demoRole =
        getDemoRole() ||
        (isMyResume ? (scope === "recruiter" ? "RECRUITER" : "CANDIDATE") : "COMPANY");

      const endpoint = isMyResume
        ? scope === "recruiter"
          ? `${apiUrl}/api/v1/recruiter/profile/resume`
          : `${apiUrl}/api/v1/candidate/profile/my/resume`
        : `${apiUrl}/api/v1/candidate/profile/${candidateId}/resume`;

      const res = await fetch(endpoint, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(demoRole ? { "X-Demo-Role": demoRole } : {}),
        },
      });

      if (!res.ok) {
        if (res.status === 403) {
          throw new Error("You do not have permission to view this resume.");
        }
        if (res.status === 404) {
          throw new Error("No resume has been uploaded for this candidate.");
        }
        throw new Error("Failed to load resume. Please try again.");
      }

      const data = await res.json();
      if (!data.url) {
        throw new Error("Invalid resume document URL received.");
      }

      const detected = detectResumeFormat(data.url);
      setDocFormat(detected);
      setResumeUrl(data.url);
    } catch (err: any) {
      console.error("Failed to load resume", err);
      setError(err?.message || "Failed to load candidate resume.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (candidateId || isMyResume) {
      loadResumeUrl();
    } else {
      setError("No candidate identifier specified.");
      setLoading(false);
    }
  }, [candidateId, isMyResume, scope]);

  useEffect(() => {
    if (!resumeUrl || docFormat !== "docx") return;
    let cancelled = false;
    setDocxLoading(true);
    setDocxError(null);

    fetch(resumeUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => extractTextFromDocxBuffer(buf))
      .then((text) => {
        if (cancelled) return;
        if (!text) {
          setDocxError("Document contained no extractable text — download the Word file to inspect formatting.");
        } else {
          setDocxText(text);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDocxError("Browser inline preview is unavailable for this Word document — click Download below to open it.");
        }
      })
      .finally(() => {
        if (!cancelled) setDocxLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [resumeUrl, docFormat]);

  const handleDownload = async () => {
    if (!resumeUrl) return;
    const downloadFilename = `${cleanName}_Resume.${docFormat}`;
    try {
      setIsDownloading(true);
      const res = await fetch(resumeUrl);
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Download failed, opening direct link", err);
      window.open(resumeUrl, "_blank");
    } finally {
      setIsDownloading(false);
    }
  };

  const formatLabel = docFormat.toUpperCase();

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-900 text-slate-100 overflow-hidden select-none">
      {/* Top Application Bar */}
      <header className="h-14 bg-slate-950 border-b border-slate-800 px-4 sm:px-6 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-emerald-700 flex items-center justify-center font-bold text-white shadow-sm shrink-0">
            Q
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-white truncate max-w-[200px] sm:max-w-md">
                {rawName}
              </h1>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 uppercase tracking-wider">
                {formatLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
              {cleanName}_Resume.{docFormat} • QuestEdge Verified
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {resumeUrl && (
            <>
              <button
                type="button"
                onClick={handleDownload}
                disabled={isDownloading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors shadow-sm disabled:opacity-60"
                title={`Download this resume as a ${formatLabel} file`}
              >
                {isDownloading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Download</span>
              </button>

              <a
                href={resumeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors border border-slate-700 hidden sm:inline-flex"
                title="Open raw storage link"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Raw</span>
              </a>
            </>
          )}

          <button
            type="button"
            onClick={() => window.close()}
            className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-white hover:bg-slate-800 transition-colors"
            title="Close viewer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Document Viewport */}
      <main className="flex-1 w-full bg-slate-900 relative overflow-hidden">
        {(loading || docxLoading) && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/90 z-10">
            <BrandLoader
              fullscreen={false}
              message={
                docxLoading
                  ? `Rendering ${rawName}'s Word resume...`
                  : `Loading ${rawName}'s resume securely...`
              }
            />
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center z-10">
            <div className="h-12 w-12 rounded-full bg-red-950/60 border border-red-800 text-red-400 flex items-center justify-center mb-3">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-white mb-1">
              Resume Unavailable
            </h2>
            <p className="text-sm text-slate-400 dark:text-slate-500 max-w-md mb-4">{error}</p>
            <button
              type="button"
              onClick={loadResumeUrl}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
            >
              Retry
            </button>
          </div>
        )}

        {resumeUrl && !loading && docFormat === "pdf" && (
          <iframe
            src={`${resumeUrl}#toolbar=1`}
            className="w-full h-full border-0 bg-slate-800"
            title={`${rawName} Resume`}
          />
        )}

        {resumeUrl && !loading && docFormat === "docx" && !docxLoading && docxText && (
          <div className="h-full w-full overflow-y-auto bg-slate-800/70 p-4 sm:p-8 select-text">
            <article className="mx-auto max-w-3xl rounded-xl bg-white text-slate-900 shadow-2xl p-6 sm:p-10 font-sans text-sm leading-relaxed whitespace-pre-wrap border border-slate-200">
              {docxText}
            </article>
          </div>
        )}

        {resumeUrl &&
          !loading &&
          ((docFormat === "docx" && !docxLoading && !docxText) || docFormat === "doc") && (
            <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center">
              <div className="h-14 w-14 rounded-2xl bg-slate-800 border border-slate-700 text-emerald-400 flex items-center justify-center mb-4">
                <FileText className="h-7 w-7" />
              </div>
              <h2 className="text-base font-semibold text-white mb-1">
                {cleanName}_Resume.{docFormat}
              </h2>
              <p className="text-sm text-slate-400 max-w-md mb-5">
                {docFormat === "doc"
                  ? "Legacy .doc files cannot preview inline in browsers — download the file to open it in Word."
                  : docxError || "Click below to download and inspect the full formatted Word document."}
              </p>
              <button
                type="button"
                onClick={handleDownload}
                disabled={isDownloading}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-700 hover:bg-emerald-600 text-white transition-colors shadow-lg disabled:opacity-60"
              >
                {isDownloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Download {formatLabel} Resume
              </button>
            </div>
          )}
      </main>
    </div>
  );
}

export default function ResumeViewerPage() {
  return (
    <Suspense fallback={<BrandLoader message="Loading resume viewer..." />}>
      <ResumeViewerContent />
    </Suspense>
  );
}
