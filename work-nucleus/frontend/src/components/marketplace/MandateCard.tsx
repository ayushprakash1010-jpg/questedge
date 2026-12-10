"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  formatCompensationRange,
  formatRequiredExperience,
  getCandidateApplyState,
  getMandateDeadlineState,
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
  };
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
  onClick?: (id: string) => void;
}

const statusConfig: Record<MandateStatus, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "bg-slate-100 text-slate-600 border-slate-200" },
  ACTIVE: { label: "Active", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  PAUSED: { label: "Paused", className: "bg-amber-50 text-amber-700 border-amber-200" },
  FILLED: { label: "Filled", className: "bg-blue-50 text-blue-700 border-blue-200" },
  CLOSED: { label: "Closed", className: "bg-red-50 text-red-600 border-red-200" },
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
      <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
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
  "inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-700 group-hover:bg-amber-100 transition-colors";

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
        <span className="text-amber-500">🏆</span>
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
      <span className="text-amber-500">🏆</span>
      {formatted} reward
    </span>
  );
}

export function SkillChip({ skill }: { skill: string }) {
  return (
    <span
      title={skill}
      className="inline-flex items-center max-w-[175px] rounded-md bg-indigo-50 border border-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-700"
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
  const companyPreview = viewAs !== "company" ? organization?.description?.trim() || "" : "";
  const hasActionBar = viewAs === "candidate" || viewAs === "recruiter";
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
        "group relative flex flex-col gap-3 p-5 cursor-pointer border border-slate-200 bg-white rounded-xl",
        "transition-all duration-200 ease-out",
        "hover:border-indigo-200 hover:shadow-[0_4px_24px_rgba(79,70,229,0.08)] hover:-translate-y-0.5",
        onClick && "cursor-pointer"
      )}
      onClick={() => onClick?.(id)}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-x-2 gap-y-1 mb-1 flex-wrap">
            <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
              <Building2 className="h-3 w-3 shrink-0" />
              {organization?.name || "Company"}
            </span>
            {organization?.industry &&
              organization.industry.toLowerCase() !== "general" && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <span className="text-slate-300">·</span>
                  <span>{organization.industry}</span>
                </span>
              )}
            {department && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <span className="text-slate-300">·</span>
                <span>{department}</span>
              </span>
            )}
            {safeWebsite && viewAs !== "company" && (
              <a
                href={safeWebsite}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                title={`Visit ${formatWebsiteDisplay(safeWebsite)}`}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-100 bg-indigo-50/70 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
              >
                <Globe className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate max-w-[130px]">{formatWebsiteDisplay(safeWebsite)}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-75" />
              </a>
            )}
            {aiMatchScore !== undefined && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border",
                  aiMatchScore >= 80
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : aiMatchScore >= 65
                    ? "bg-blue-50 text-blue-700 border-blue-200"
                    : "bg-amber-50 text-amber-700 border-amber-200"
                )}
              >
                <Sparkles className="h-2.5 w-2.5 text-indigo-500" />
                {aiMatchScore}% Match
              </span>
            )}
          </div>
          <h3 className="font-semibold text-slate-900 text-base leading-tight truncate group-hover:text-indigo-700 transition-colors">
            {title}
          </h3>
          {companyPreview && (
            <p className="mt-1 text-xs text-slate-500 line-clamp-1">
              {companyPreview}
            </p>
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
                  ? "border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-slate-700"
              )}
            >
              <Bookmark className={cn("h-3.5 w-3.5", isSaved && "fill-current")} />
            </button>
          )}
          <MandateStatusBadge status={status} isDeadlinePassed={isDeadlinePassed} />
        </div>
      </div>

      {/* Meta row */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
        {location && (
          <span className="flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" />
            {location}
          </span>
        )}
        {workModel && (
          <span className="flex items-center gap-1">
            <Briefcase className="h-3.5 w-3.5" />
            {workModel}
          </span>
        )}
        {numberOfOpenings && (
          <span className="flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {numberOfOpenings} opening{numberOfOpenings > 1 ? "s" : ""}
          </span>
        )}
        {(deadlineText || publishedDateStr) && (
          <div className="flex items-center gap-2.5 ml-auto text-xs">
            {deadlineText ? (
              <span
                className={cn(
                  "flex items-center gap-1 font-medium",
                  isDeadlinePassed ? "text-red-600" : "text-amber-600"
                )}
              >
                <Clock className="h-3 w-3" />
                {deadlineText}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-slate-400">
                <Clock className="h-3 w-3" />
                No deadline
              </span>
            )}
            {publishedDateStr && (
              <span className="flex items-center gap-1 text-slate-400">
                <Calendar className="h-3 w-3" />
                Posted {publishedDateStr}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Skills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleSkills.map((skill) => (
          <SkillChip key={skill} skill={skill} />
        ))}
        {overflowCount > 0 && (
          <span className="text-xs text-slate-400 font-medium">+{overflowCount} more</span>
        )}
      </div>

      {/* Compensation (Candidate) or Reward & stats row (Company / Scout) */}
      {(viewAs !== "candidate" || compensationLabel || formattedExperience) && (
        <div
          className={cn(
            "mt-auto flex flex-wrap items-center justify-between gap-2",
            hasActionBar ? "pt-1" : "pt-3 border-t border-slate-100"
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            {viewAs === "candidate" ? (
              <>
                {compensationLabel && (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                    {compensationLabel} CTC
                  </span>
                )}
                {formattedExperience && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    <Clock className="h-3 w-3 text-slate-400" />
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
                  <span className="inline-flex items-center rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                    No referral reward
                  </span>
                )}
                {referralCount !== undefined && (
                  <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
                    <Users className="h-3 w-3 text-sky-500" />
                    {referralCount} referral{referralCount === 1 ? "" : "s"}
                  </span>
                )}
                {recruiterCount !== undefined && (
                  <span className="text-xs text-slate-400 flex items-center gap-1">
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
          className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-100"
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
                      ? "bg-slate-100 border border-slate-200 text-slate-500 cursor-default"
                      : "border-indigo-200 text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100 hover:border-indigo-300"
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
                    ? "border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                    : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm hover:shadow"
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
                  className="h-7 px-2.5 text-xs font-semibold border-indigo-200 text-indigo-700 bg-indigo-50/50 hover:bg-indigo-100 hover:border-indigo-300 transition-all"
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
                        ? "border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                        : "border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50"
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
                    ? "bg-slate-100 border border-slate-200 text-slate-500 cursor-default"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-100"
                )}
                onClick={() => onApply?.(id)}
              >
                {candidateApplyState.label}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
