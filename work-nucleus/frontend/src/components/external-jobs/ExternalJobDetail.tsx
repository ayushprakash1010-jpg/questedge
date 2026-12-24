"use client";

import { useEffect, useState } from "react";
import { ExternalJob, ExternalJobMatchData, reportExternalJobInactive } from "@/lib/external-jobs-api";
import { sanitizeJobDescriptionHtml } from "@/lib/sanitize-html";
import { toast } from "@/components/ui/toaster";
import { CompanyLogo } from "./CompanyLogo";
import {
  formatEmploymentType,
  formatWorkplaceType,
  getLinkBackUrl,
  getLocationLabel,
  getSalaryLabel,
  getSourceLabel,
} from "./job-labels";
import {
  X,
  MapPin,
  Building2,
  Briefcase,
  Clock,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Sparkles,
  Banknote,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ChevronRight,
  Flag,
  Loader2,
} from "lucide-react";

interface ExternalJobDetailProps {
  job: ExternalJob | null;
  isOpen: boolean;
  onClose: () => void;
  onSave?: (jobId: string) => void;
  onApply?: (job: ExternalJob) => void;
  isSaved?: boolean;
}

function isDifferentFieldMatch(match: ExternalJobMatchData): boolean {
  return (
    match.skillsScore === 0 &&
    match.roleFitScore === 0 &&
    match.preferencesScore === 0 &&
    match.totalScore <= 5
  );
}

function getScoreColor(score: number, isDifferentField = false): string {
  if (isDifferentField) return "text-slate-600 dark:text-slate-300";
  if (score >= 80) return "text-emerald-600 dark:text-emerald-400";
  if (score >= 65) return "text-teal-700 dark:text-teal-300";
  return "text-amber-600";
}

function getScoreBg(score: number, isDifferentField = false): string {
  if (isDifferentField) {
    return "bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700";
  }
  if (score >= 80) return "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800";
  if (score >= 65) return "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800";
  return "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800";
}

function getScoreLabel(score: number, isDifferentField = false): string {
  if (isDifferentField) return "Different Field";
  if (score >= 80) return "Strong Match";
  if (score >= 65) return "Good Match";
  if (score >= 40) return "Fair Match";
  return "Weak Match";
}

/** Tailwind removes the browser's own list and heading styles, so descriptions get them back here. */
const DESCRIPTION_STYLE = [
  "text-sm leading-relaxed break-words text-slate-600 dark:text-slate-400",
  "[&>*:first-child]:mt-0 [&_p]:my-2 [&_p:empty]:hidden",
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1",
  "[&_:is(h1,h2,h3,h4,h5,h6)]:mt-4 [&_:is(h1,h2,h3,h4,h5,h6)]:mb-1.5",
  "[&_:is(h1,h2,h3,h4,h5,h6)]:text-[15px] [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold",
  "[&_:is(h1,h2,h3,h4,h5,h6,strong,b)]:text-slate-800 dark:[&_:is(h1,h2,h3,h4,h5,h6,strong,b)]:text-slate-200",
  "[&_:is(strong,b)]:font-semibold [&_pre]:whitespace-pre-wrap",
  "[&_a]:text-emerald-700 [&_a]:underline dark:[&_a]:text-emerald-400",
].join(" ");

export function ExternalJobDetail({ job, isOpen, onClose, onSave, onApply, isSaved }: ExternalJobDetailProps) {
  const [reporting, setReporting] = useState(false);
  const [reportedJobId, setReportedJobId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isOpen, onClose]);

  if (!isOpen || !job) return null;

  const reported = reportedJobId === job.id;

  const handleReportClosed = async () => {
    if (!job || reported || reporting) return;
    try {
      setReporting(true);
      const res = await fetch("/api/auth/token");
      const { accessToken } = await res.json();
      const result = await reportExternalJobInactive(accessToken, job.id);
      setReportedJobId(job.id);
      toast.success(result.message || "Thank you! Listing has been flagged for verification.");
    } catch {
      toast.error("Could not submit report. Please try again.");
    } finally {
      setReporting(false);
    }
  };

  const salary = getSalaryLabel(job);
  const match = job.matchData;
  const isDifferentField = match ? isDifferentFieldMatch(match) : false;

  const displayLocation = getLocationLabel(job);
  const sourceLabel = getSourceLabel(job.sourceName);
  const linkBackUrl = getLinkBackUrl(job);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-slate-900 h-full overflow-y-auto shadow-2xl animate-in slide-in-from-right duration-300"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${job.title} at ${job.companyName}`}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 px-6 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <CompanyLogo
                companyName={job.companyName}
                logoUrl={job.companyLogoUrl}
                size="lg"
              />
              <div className="min-w-0">
                <h2 className="font-bold text-slate-900 dark:text-slate-100 text-lg leading-tight">
                  {job.title}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">{job.companyName}</p>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="h-5 w-5 text-slate-400 dark:text-slate-500" />
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-6">
          {/* Match Score Card */}
          {match && (
            <div className={`rounded-xl border p-4 ${getScoreBg(match.totalScore, isDifferentField)}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className={`h-5 w-5 ${getScoreColor(match.totalScore, isDifferentField)}`} />
                  <span className={`text-lg font-bold ${getScoreColor(match.totalScore, isDifferentField)}`}>
                    {match.totalScore}% {getScoreLabel(match.totalScore, isDifferentField)}
                  </span>
                </div>
              </div>
              {isDifferentField && (
                <p className="mb-3 text-xs text-slate-600 dark:text-slate-400">
                  Core skills and role track are in a different field, so logistics alignment is not counted.
                </p>
              )}

              {/* Score Breakdown */}
              <div className="grid grid-cols-2 gap-2">
                {[
                  { key: "skills", label: "Skills Fit", score: match.skillsScore, max: 40 },
                  { key: "experience", label: "Experience", score: match.experienceScore, max: 25 },
                  { key: "role", label: "Role Fit", score: match.roleFitScore, max: 20 },
                  { key: "preferences", label: "Preferences", score: match.preferencesScore, max: 15 },
                ].map((item) => {
                  const isLogisticsExcluded = item.key === "preferences" && isDifferentField;
                  return (
                  <div key={item.label} className="bg-white/80 dark:bg-slate-900/80 rounded-lg p-2">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 dark:text-slate-400">{item.label}</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {isLogisticsExcluded ? "Not counted" : `${item.score}/${item.max}`}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isLogisticsExcluded
                            ? "bg-slate-300 dark:bg-slate-600"
                            : item.score / item.max >= 0.7
                              ? "bg-emerald-500"
                              : item.score / item.max >= 0.5
                                ? "bg-teal-600"
                                : "bg-amber-500"
                        }`}
                        style={{ width: isLogisticsExcluded ? "0%" : `${(item.score / item.max) * 100}%` }}
                      />
                    </div>
                  </div>
                  );
                })}
              </div>
              {match.skillsScore + match.experienceScore + match.roleFitScore + match.preferencesScore !==
                match.totalScore && (
                <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
                  Overall score adjusted to {match.totalScore}% to reflect domain, role-focus, or seniority limits.
                </p>
              )}

              {/* Matched / Missing Skills */}
              {match.matchedSkills.length > 0 && (
                <div className="mt-3">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1 mb-1">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> Skills You Have
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {match.matchedSkills.map((s) => (
                      <span key={s} className="px-2 py-0.5 text-[10px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 rounded-md font-medium border border-emerald-200 dark:border-emerald-800">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {match.missingSkills.length > 0 && (
                <div className="mt-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1 mb-1">
                    <XCircle className="h-3 w-3 text-amber-600" /> Skills to Learn
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {match.missingSkills.map((s) => (
                      <span key={s} className="px-2 py-0.5 text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 rounded-md font-medium border border-amber-200 dark:border-amber-800">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Job Meta */}
          <div className="grid grid-cols-2 gap-3">
            {displayLocation && (
              <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <MapPin className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                {displayLocation}
              </div>
            )}
            {job.workplaceType && (
              <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <Building2 className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                {formatWorkplaceType(job.workplaceType)}
              </div>
            )}
            {job.employmentType && (
              <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <Briefcase className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                {formatEmploymentType(job.employmentType)}
              </div>
            )}
            {job.requiredExperience ? (
              <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <Clock className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                {job.requiredExperience} required
              </div>
            ) : job.experienceLevel ? (
              <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <Clock className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                {job.experienceLevel} level
              </div>
            ) : null}
          </div>

          {salary && (
            <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 rounded-xl px-4 py-2.5">
              <Banknote className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{salary}</span>
              {job.salaryPeriod && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400">per {job.salaryPeriod.toLowerCase()}</span>
              )}
            </div>
          )}

          {/* Skills */}
          {job.extractedSkills && job.extractedSkills.length > 0 && (
            <div>
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-2">
                Skills & Technologies
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {job.extractedSkills.map((skill) => (
                  <span
                    key={skill}
                    className="px-2.5 py-1 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Description */}
          {(job.descriptionHtml || job.descriptionPlain || job.descriptionSnippet) && (
            <div>
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-2">
                Job Description
              </h4>
              {job.descriptionHtml ? (
                <div
                  className={DESCRIPTION_STYLE}
                  dangerouslySetInnerHTML={{
                    __html: sanitizeJobDescriptionHtml(job.descriptionHtml),
                  }}
                />
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-wrap">
                  {(job.descriptionPlain || job.descriptionSnippet || '')
                    .replace(/<[^>]*>|<[^>]*$/g, '')
                    .replace(/&[a-z0-9#]+;?/gi, ' ')
                    .replace(/[^\S\n]+/g, ' ')
                    .replace(/\s*\n\s*/g, '\n')
                    .trim()}
                </p>
              )}
            </div>
          )}

          {/* External Redirect Disclaimer & Broken Link Report */}
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 p-3.5 space-y-2.5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>External Listing:</strong> We found this job on{" "}
                {linkBackUrl ? (
                  <a
                    href={linkBackUrl}
                    target="_blank"
                    rel="noopener"
                    className="font-bold underline"
                  >
                    {sourceLabel}
                  </a>
                ) : (
                  <strong>{sourceLabel}</strong>
                )}
                . &quot;Apply Now&quot; opens the original posting on another website.
              </p>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-amber-200/60 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300">
              <span className="text-[11px] text-amber-700/80 dark:text-amber-300/80">Found an issue with this opening?</span>
              <button
                type="button"
                onClick={handleReportClosed}
                disabled={reporting || reported}
                className="inline-flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300 hover:text-amber-950 dark:hover:text-amber-200 underline decoration-amber-300 hover:decoration-amber-600 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {reporting ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" /> Verifying link...
                  </>
                ) : reported ? (
                  <>
                    <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> Reported
                  </>
                ) : (
                  <>
                    <Flag className="h-3 w-3" /> Report closed / dead link
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="sticky bottom-0 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 px-6 py-4 flex items-center gap-3">
          <button
            onClick={() => onSave?.(job.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-all ${
              isSaved
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            {isSaved ? (
              <>
                <BookmarkCheck className="h-4 w-4" /> Saved
              </>
            ) : (
              <>
                <Bookmark className="h-4 w-4" /> Save
              </>
            )}
          </button>
          <button
            onClick={() => onApply?.(job)}
            className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-5 py-2.5 rounded-xl text-sm font-semibold transition-all shadow-lg shadow-emerald-200 hover:shadow-emerald-300 dark:shadow-none"
          >
            Apply Now <ExternalLink className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

