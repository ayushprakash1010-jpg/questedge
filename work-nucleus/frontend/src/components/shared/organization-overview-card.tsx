"use client";

import { Building2, ExternalLink, Globe, MapPin, Users } from "lucide-react";
import {
  formatWebsiteDisplay,
  getSafeExternalUrl,
  type PublicOrganizationProfile,
} from "@/lib/organization-utils";
import { cn } from "@/lib/utils";

interface OrganizationOverviewCardProps {
  organization?: PublicOrganizationProfile | null;
  fallbackDescription?: string | null;
  variant?: "card" | "compact";
  className?: string;
}

/**
 * Displays company overview, industry, team size, headquarters, and safe website link
 * across Candidate, Talent Scout, Consent, and Public Job views.
 */
export function OrganizationOverviewCard({
  organization,
  fallbackDescription,
  variant = "card",
  className,
}: OrganizationOverviewCardProps) {
  const name = organization?.name?.trim() || "the Company";
  const description =
    organization?.description?.trim() || fallbackDescription?.trim() || "";
  const industry = organization?.industry?.trim() || "";
  const location = organization?.location?.trim() || "";
  const companySize = organization?.companySize?.trim() || "";
  const isConfidential = Boolean(organization?.isConfidential);
  const postedVia = organization?.postedVia?.trim() || "";
  const safeWebsite = isConfidential
    ? null
    : getSafeExternalUrl(organization?.website);

  const showIndustryBadge = Boolean(industry && industry.toLowerCase() !== "general");

  if (
    !description &&
    !safeWebsite &&
    !location &&
    !companySize &&
    !showIndustryBadge &&
    !isConfidential &&
    !postedVia
  ) {
    return null;
  }

  const isCompact = variant === "compact";

  return (
    <div
      className={cn(
        isCompact
          ? "rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-2.5"
          : "rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xs space-y-3",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
            <Building2 className="h-3.5 w-3.5" />
          </div>
          <h3
            className={cn(
              "font-semibold text-slate-900 dark:text-slate-100 truncate",
              isCompact ? "text-sm" : "text-base",
            )}
          >
            About {name}
          </h3>
        </div>

        {safeWebsite && (
          <a
            href={safeWebsite}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors shrink-0"
          >
            <Globe className="h-3 w-3" />
            <span>{formatWebsiteDisplay(safeWebsite)}</span>
            <ExternalLink className="h-3 w-3 opacity-75" />
          </a>
        )}
      </div>

      {(showIndustryBadge || companySize || location || isConfidential || postedVia) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          {isConfidential && (
            <span className="inline-flex items-center rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 font-medium text-amber-800 dark:text-amber-300">
              Confidential client
            </span>
          )}
          {postedVia && (
            <span className="inline-flex items-center rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 font-medium text-emerald-800 dark:text-emerald-300">
              Posted via {postedVia}
            </span>
          )}
          {showIndustryBadge && (
            <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">
              {industry}
            </span>
          )}
          {companySize && (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">
              <Users className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              {companySize}
            </span>
          )}
          {location && (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">
              <MapPin className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              {location}
            </span>
          )}
        </div>
      )}

      {description && (
        <p
          className={cn(
            "text-slate-600 dark:text-slate-400 whitespace-pre-line leading-relaxed",
            isCompact ? "text-xs" : "text-sm",
          )}
        >
          {description}
        </p>
      )}
    </div>
  );
}
