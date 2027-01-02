"use client";

import { useState } from "react";
import { ExternalLink, Globe, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The link to a job's public page. The page is only open while the hiring plan is active. */
export function PublicPageBanner({ url, planStatus }: { url: string; planStatus: string }) {
  const [copied, setCopied] = useState(false);

  if (planStatus !== "ACTIVE") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700">
        <Globe className="h-4 w-4 shrink-0 text-slate-500" />
        {planStatus === "DRAFT"
          ? "The public page is closed because the plan is a draft. Activate the plan to open it at the same link."
          : `The public page is closed because the plan is ${planStatus.toLowerCase()}. Reopen the plan to use the same link again.`}
      </div>
    );
  }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5">
      <div className="flex items-center gap-2 text-sm">
        <Globe className="h-4 w-4 text-indigo-600" />
        <span className="font-medium text-indigo-700">Published</span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-indigo-600 underline hover:text-indigo-800"
        >
          {url}
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={handleCopyLink}
        className="border-indigo-200 text-indigo-700 hover:bg-indigo-100"
      >
        <Link2 className="h-3 w-3" />
        {copied ? "Copied!" : "Copy"}
      </Button>
    </div>
  );
}
