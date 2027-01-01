"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  formatCompensationRange,
  formatRequiredExperience,
  getCandidateApplyState,
  getMandateDeadlineState,
  isMandateCompanyHidden,
  resolveMandateDisplayCompany,
} from "@/lib/mandate-utils";
import { formatWebsiteDisplay, getSafeExternalUrl } from "@/lib/organization-utils";
import { cn } from "@/lib/utils";
import { ShareMandateButton } from "./share-mandate-button";
import {
  MapPin,
  Briefcase,
  Users,
  Clock,
  Calendar,
  CheckCircle2,
  Building2,
  Sparkles,
  Bookmark,
  Globe,
  ExternalLink,
  ChevronRight,
  Trophy,
  Trash2,
} from "lucide-react";

export type MandateStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "FILLED" | "CLOSED";

interface MandateCardProps {
  id: string;
  publicSlug?: string | null;
  title: string;
  department?: string;
  organization: {
    id: string;
    name: string;
    industry?: string | null;
    description?: string | null;
    website?: string | null;
    location?: string | null;
    companySize?: string | null;
    isConfidential?: boolean | null;
  };
  clientCompany?: {
    id?: string;
    name?: string | null;
    industry?: string | null;
  } | null;
  clientCompanyId?: string | null;
  hideClientIdentity?: boolean | null;
  displayCompanyName?: string | null;
  location?: string;
  workModel?: string;
  requiredExperience?: string;
  mandatorySkills: string[];
  referralRewardAmount?: number;
  referralRewardType?: "FIXED" | "PERCENTAGE" | string;
  compensationMin?: number;
  compensationMax?: number;
  currency?: string;
  status: MandateStatus;
  numberOfOpenings?: number;
  recruiterCount?: number;
  referralCount?: number;
  publishedAt?: string;
  applicationDeadline?: string;
  acceptsDirectApply?: boolean;
  acceptsReferrals?: boolean;
  participationType?: string;
  isJoined?: boolean;
  isSaved?: boolean;
  isApplied?: boolean;
  viewAs?: "company" | "recruiter" | "candidate";
  aiMatchScore?: number;
  aiMatchVerdict?: string;
  showShareButton?: boolean;
  onJoin?: (id: string) => void;
  onSave?: (id: string) => void;
  onApply?: (id: string) => void;
  onDeleteDraft?: (id: string) => void;
  onClick?: (id: string) => void;
}

const statusConfig: Record<MandateStatus, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700" },
  ACTIVE: { label: "Active", className: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900" },
  PAUSED: { label: "Paused", className: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900/60" },
  FILLED: { label: "Filled", className: "bg-forest-50 text-forest-900 border-forest-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900" },
  CLOSED: { label: "Closed", className: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900/60" },
};

export function MandateStatusBadge({
  status,
  isDeadlinePassed = false,
}: {
  status: MandateStatus;
  isDeadlinePassed?: boolean;
}) {
  if (isDeadlinePassed && status === "ACTIVE") {
    return (
      <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
        Deadline Passed
      </span>
    );
  }
  // Guard against undefined/unknown status values from AI recommendations
  const config = statusConfig[status] ?? statusConfig['ACTIVE'];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        config.className
      )}
    >
      {config.label}
    </span>
  );
}

const REWARD_BADGE_CLASS =
  "inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 group-hover:bg-emerald-100 transition-colors dark:bg-emerald-950/50 dark:border-emerald-900 dark:text-emerald-300 dark:group-hover:bg-emerald-950";

export function RewardBadge({
  amount,
  rewardType,
  currency = "INR",
  compensationMin,
  compensationMax,
}: {
  amount: number;
  rewardType?: "FIXED" | "PERCENTAGE" | string;
  currency?: string;
  compensationMin?: number;
  compensationMax?: number;
}) {
  const isPercentage = rewardType === "PERCENTAGE";

  if (isPercentage) {
    let estRange = "";
    if (compensationMin || compensationMax) {
      const currSymbol = currency === "INR" ? "₹" : currency === "USD" ? "$" : `${currency} `;
      const formatLakhsOrK = (val: number) => {
        if (currency === "INR") {
          if (val >= 10000000) return `${currSymbol}${(val / 10000000).toFixed(1).replace(/\.0$/, "")}Cr`;
          if (val >= 100000) return `${currSymbol}${(val / 100000).toFixed(1).replace(/\.0$/, "")}L`;
          return `${currSymbol}${Math.round(val).toLocaleString("en-IN")}`;
        }
        if (val >= 1000) return `${currSymbol}${Math.round(val / 1000)}k`;
        return `${currSymbol}${Math.round(val)}`;
      };

      const minPayout = compensationMin ? Math.round((compensationMin * amount) / 100) : null;
      const maxPayout = compensationMax ? Math.round((compensationMax * amount) / 100) : null;
      if (minPayout && maxPayout) {
        estRange = ` (≈ ${formatLakhsOrK(minPayout)} – ${formatLakhsOrK(maxPayout)})`;
      } else if (minPayout) {
        estRange = ` (≈ from ${formatLakhsOrK(minPayout)})`;
      } else if (maxPayout) {
        estRange = ` (≈ up to ${formatLakhsOrK(maxPayout)})`;
      }
    }

    return (
      <span className={REWARD_BADGE_CLASS}>
        <Trophy aria-hidden="true" className="h-3 w-3 shrink-0" />
        {amount}% of CTC{estRange}
      </span>
    );
  }

  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);

  return (
    <span className={REWARD_BADGE_CLASS}>
      <Trophy aria-hidden="true" className="h-3 w-3 shrink-0" />
      {formatted} reward
    </span>
  );
}

export function SkillChip({ skill }: { skill: string }) {
  return (
    <span
      title={skill}
      className="inline-flex items-center max-w-[210px] rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300"
    >
      <span className="truncate">{skill}</span>
    </span>
  );
}

export function MandateCard({
  id,
  publicSlug,
  title,
  department,
  organization,
  clientCompany,
  clientCompanyId,
  hideClientIdentity,
  displayCompanyName,
  location,
  workModel,
  requiredExperience,
  mandatorySkills,
  referralRewardAmount,
  referralRewardType,
  compensationMin,
  compensationMax,
  currency,
  status,
  numberOfOpenings,
  recruiterCount,
  referralCount,
  publishedAt,
  applicationDeadline,
  acceptsDirectApply = true,
  acceptsReferrals = true,
  participationType,
  isJoined = false,
  isSaved = false,
  isApplied = false,
  viewAs = "company",
  aiMatchScore,
  aiMatchVerdict,
  showShareButton = true,
  onJoin,
  onSave,
  onApply,
  onDeleteDraft,
  onClick,
}: MandateCardProps) {
  const safeSkills = mandatorySkills || [];
  const visibleSkills = safeSkills.slice(0, 3);
  const overflowCount = safeSkills.length - visibleSkills.length;
  const publishedDateStr = publishedAt
    ? new Date(publishedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })
    : null;

  const { isDeadlinePassed, deadlineText } = getMandateDeadlineState(applicationDeadline);
  const formattedExperience = formatRequiredExperience(requiredExperience);
  const compensationLabel = formatCompensationRange(compensationMin, compensationMax, currency);
  const safeWebsite = getSafeExternalUrl(organization?.website);
  const isCompanyHidden = isMandateCompanyHidden({
    organization,
    clientCompany,
    clientCompanyId,
    hideClientIdentity,
    displayCompanyName,
  });
  const orgName = resolveMandateDisplayCompany(
    { organization, clientCompany, clientCompanyId, hideClientIdentity, displayCompanyName },
    "Company",
  );
  const postedOrgName = organization?.name?.trim() || "";
  const orgTitle =
    viewAs === "company" && !isCompanyHidden && clientCompany?.name?.trim() && postedOrgName && orgName !== postedOrgName
      ? `${orgName} (via ${postedOrgName})`
      : orgName;
  const visibleIndustry =
    !isCompanyHidden && clientCompany?.industry
      ? clientCompany.industry
      : organization?.industry;
  const orgContextParts = [
    visibleIndustry && visibleIndustry.toLowerCase() !== "general"
      ? visibleIndustry.trim()
      : null,
    department?.trim() || null,
  ].filter(Boolean) as string[];
  const companyPreview = viewAs !== "company" ? organization?.description?.trim() || "" : "";
  const hasActionBar = viewAs === "candidate" || viewAs === "recruiter";
  const hasBottomStatsRow =
    viewAs !== "candidate" || Boolean(compensationLabel) || Boolean(formattedExperience);
  const candidateApplyState = getCandidateApplyState({
    status,
    applicationDeadline,
    acceptsDirectApply,
    isApplied,
    appliedLabel: "Applied ✓",
    defaultLabel: "Apply Now",
  });

  return (
    <Card
      className={cn(
        "group relative flex flex-col gap-3 p-5 cursor-pointer border border-slate-200 bg-white rounded-xl dark:border-slate-800 dark:bg-slate-900",
        "transition-all duration-200 ease-out",
        "hover:border-emerald-200 hover:shadow-[0_4px_24px_rgba(4,120,87,0.08)] hover:-translate-y-0.5 dark:hover:border-emerald-800",
        onClick && "cursor-pointer"
      )}
      onClick={() => onClick?.(id)}
    >
      {/* Top utility row: single-line company label + right actions */}
      <div className="flex items-center justify-between gap-2 min-h-[28px]">
        <div className="flex items-center gap-1.5 min-w-0 flex-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="truncate" title={orgTitle}>
            {orgName}
          </span>
          {viewAs === "company" && isCompanyHidden && (
            <span className="shrink-0 inline-flex items-center rounded bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
              Confidential
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {showShareButton && (
            <ShareMandateButton
              variant="icon"
              shareContext={viewAs}
              mandate={{
                id,
                publicSlug,
                title,
                department,
                location,
                workModel,
                requiredExperience,
                mandatorySkills,
                referralRewardAmount,
                referralRewardType,
                currency,
                status,
                participationType,
                acceptsDirectApply,
                acceptsReferrals,
                applicationDeadline,
                organization,
                clientCompany,
                clientCompanyId,
                hideClientIdentity,
                displayCompanyName,
              }}
            />
          )}
          {viewAs === "candidate" && onSave && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSave(id);
              }}
              aria-label={isSaved ? "Remove from saved jobs" : "Save job"}
              title={isSaved ? "Saved" : "Save job"}
              className={cn(
                "inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors",
                isSaved
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                  : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              <Bookmark className={cn("h-3.5 w-3.5", isSaved && "fill-current")} />
            </button>
          )}
          {viewAs === "company" && status === "DRAFT" && onDeleteDraft && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteDraft(id);
              }}
              aria-label="Delete draft"
              title="Delete draft"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 hover:border-red-300 transition-colors dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/60"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <MandateStatusBadge status={status} isDeadlinePassed={isDeadlinePassed} />
        </div>
      </div>

      {/* Role title & org context (full card width so titles stay aligned across grid columns) */}
      <div className="min-w-0">
        <h3
          title={title}
          className="font-semibold text-slate-900 text-base leading-snug group-hover:text-emerald-700 transition-colors dark:text-slate-100 dark:group-hover:text-emerald-400"
        >
          {/* For the keyboard: the click is handled by the card */}
          {onClick ? (
            <button type="button" className="block rounded text-left">
              <span className="line-clamp-2">{title}</span>
            </button>
          ) : (
            <span className="line-clamp-2">{title}</span>
          )}
        </h3>
        {(orgContextParts.length > 0 || (safeWebsite && viewAs !== "company")) && (
          <div className="mt-1.5 flex items-center gap-2 min-h-[22px] min-w-0 text-xs text-slate-500 dark:text-slate-400">
            {orgContextParts.length > 0 && (
              <span className="truncate min-w-0" title={orgContextParts.join(" · ")}>
                {orgContextParts.join(" · ")}
              </span>
            )}
            {safeWebsite && viewAs !== "company" && (
              <a
                href={safeWebsite}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                title={`Visit ${formatWebsiteDisplay(safeWebsite)}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-100 bg-emerald-50/70 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 transition-colors dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950"
              >
                <Globe className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate max-w-[130px]">{formatWebsiteDisplay(safeWebsite)}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-75" />
              </a>
            )}
          </div>
        )}
        {aiMatchScore !== undefined && (
          <div className="mt-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border",
                aiMatchScore >= 80
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900"
                  : aiMatchScore >= 65
                  ? "bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-900"
                  : "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900/60"
              )}
            >
              <Sparkles className="h-2.5 w-2.5 text-purple-600 dark:text-purple-300" />
              {aiMatchScore}% Match
            </span>
          </div>
        )}
        {companyPreview && (
          <p className="mt-1.5 text-xs text-slate-500 line-clamp-1 dark:text-slate-400">
            {companyPreview}
          </p>
        )}
      </div>

      {/* Meta rows */}
      {(location || workModel || numberOfOpenings || deadlineText || publishedDateStr) && (
        <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
          {(location || workModel || numberOfOpenings) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {location && (
                <span className="inline-flex items-center gap-1 min-w-0">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-[180px]" title={location}>
                    {location}
                  </span>
                </span>
              )}
              {workModel && workModel.toLowerCase() !== location?.trim().toLowerCase() && (
                <span className="inline-flex items-center gap-1 shrink-0">
                  <Briefcase className="h-3.5 w-3.5 shrink-0" />
                  {workModel}
                </span>
              )}
              {numberOfOpenings && (
                <span className="inline-flex items-center gap-1 shrink-0">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  {numberOfOpenings} opening{numberOfOpenings > 1 ? "s" : ""}
                </span>
              )}
            </div>
          )}
          {(deadlineText || publishedDateStr) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {deadlineText && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-medium",
                    isDeadlinePassed ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-400"
                  )}
                >
                  <Clock className="h-3 w-3 shrink-0" />
                  {deadlineText}
                </span>
              )}
              {publishedDateStr && (
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <Calendar className="h-3 w-3 shrink-0" />
                  Posted {publishedDateStr}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Skills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleSkills.map((skill) => (
          <SkillChip key={skill} skill={skill} />
        ))}
        {overflowCount > 0 && (
          <span className="text-xs text-slate-500 font-medium dark:text-slate-400">+{overflowCount} more</span>
        )}
      </div>

      {/* Bottom anchor: compensation / reward pills + footer actions */}
      {(hasBottomStatsRow || hasActionBar) && (
        <div className="mt-auto flex flex-col gap-2.5 pt-1">
          {hasBottomStatsRow && (
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2",
                !hasActionBar && "pt-3 border-t border-slate-100 dark:border-slate-800"
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                {viewAs === "candidate" ? (
                  <>
                    {compensationLabel && (
                      <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-900 dark:text-emerald-300">
                        {compensationLabel} CTC
                      </span>
                    )}
                    {formattedExperience && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300">
                        <Clock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                        {formattedExperience}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    {referralRewardAmount && referralRewardAmount > 0 ? (
                      <RewardBadge
                        amount={referralRewardAmount}
                        rewardType={referralRewardType}
                        currency={currency}
                        compensationMin={compensationMin}
                        compensationMax={compensationMax}
                      />
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400">
                        No referral reward
                      </span>
                    )}
                    {referralCount !== undefined && (
                      <span className="text-xs text-slate-500 font-medium flex items-center gap-1 dark:text-slate-400">
                        <Users className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                        {referralCount} referral{referralCount === 1 ? "" : "s"}
                      </span>
                    )}
                    {recruiterCount !== undefined && (
                      <span className="text-xs text-slate-500 flex items-center gap-1 dark:text-slate-400">
                        <Users className="h-3 w-3" />
                        {recruiterCount} scout{recruiterCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Dedicated action bar based on viewAs */}
          {hasActionBar && (
            <div
              className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800"
              onClick={(e) => e.stopPropagation()}
            >
              {viewAs === "recruiter" && (
                <div className="flex items-center gap-1.5">
                  {acceptsDirectApply && onApply && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isApplied || candidateApplyState.isClosed}
                      className={cn(
                        "h-7 px-2.5 text-xs font-semibold transition-all",
                        isApplied
                          ? "bg-slate-100 border border-slate-200 text-slate-500 cursor-default dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400"
                          : "border-emerald-200 text-emerald-800 bg-emerald-50/70 hover:bg-emerald-100 hover:border-emerald-300 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950"
                      )}
                      onClick={() => onApply?.(id)}
                    >
                      {isApplied ? "Applied ✓" : candidateApplyState.isClosed ? "Closed" : "Apply"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={isJoined ? "outline" : "default"}
                    className={cn(
                      "h-7 px-3 text-xs font-semibold transition-all",
                      isJoined
                        ? "border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                        : "bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm hover:shadow dark:hover:bg-emerald-600"
                    )}
                    onClick={() => onJoin?.(id)}
                  >
                    {isJoined ? (
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Joined
                      </span>
                    ) : (
                      "Join & Refer"
                    )}
                  </Button>
                </div>
              )}

              {viewAs === "candidate" && (
                <div className="flex items-center gap-1.5">
                  {onClick ? (
                    <Button
                      size="sm"
                      variant="outline"
                      title="View company profile, requirements & AI match"
                      className="h-7 px-2.5 text-xs font-semibold border-emerald-200 text-emerald-800 bg-emerald-50/50 hover:bg-emerald-100 hover:border-emerald-300 transition-all dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950"
                      onClick={() => onClick(id)}
                    >
                      <span>Details</span>
                      <ChevronRight className="h-3 w-3 ml-0.5" />
                    </Button>
                  ) : (
                    onSave && (
                      <Button
                        size="sm"
                        variant="outline"
                        className={cn(
                          "h-7 px-2.5 text-xs font-semibold transition-all",
                          isSaved
                            ? "border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : "border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                        )}
                        onClick={() => onSave(id)}
                      >
                        {isSaved ? "Saved ✓" : "Save"}
                      </Button>
                    )
                  )}
                  <Button
                    size="sm"
                    disabled={candidateApplyState.disabled}
                    title={candidateApplyState.title}
                    className={cn(
                      "h-7 px-3 text-xs font-semibold shadow-xs transition-all",
                      candidateApplyState.disabled
                        ? "bg-slate-100 border border-slate-200 text-slate-500 cursor-default dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400"
                        : "bg-emerald-700 hover:bg-emerald-800 text-white dark:hover:bg-emerald-600"
                    )}
                    onClick={() => onApply?.(id)}
                  >
                    {candidateApplyState.label}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
