"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";
import { ShareMandateButton } from "@/components/marketplace/share-mandate-button";
import { withVisitorDeadline } from "@/lib/mandate-utils";
import type { UnifiedPublicJob } from "@/lib/public-job";
import {
  readCurrentUtmParams,
  trackAnalyticsEvent,
} from "@/lib/analytics-events";
import {
  Briefcase,
  MapPin,
  Building2,
  Check,
  Upload,
  FileText,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  Award,
  Users,
  ArrowLeft,
  ArrowRight,
  GraduationCap,
  IndianRupee,
  LogIn,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

type SubmitState = "idle" | "submitting" | "success" | "error" | "conflict";

const JD_HEADING_KEYWORDS = new Set([
  "about the role",
  "about us",
  "about the company",
  "role overview",
  "job overview",
  "overview",
  "summary",
  "job summary",
  "job description",
  "key responsibilities",
  "responsibilities",
  "role responsibilities",
  "what you will do",
  "what you'll do",
  "what you'll work on",
  "qualifications",
  "qualifications & skills",
  "qualifications and skills",
  "requirements",
  "required qualifications",
  "preferred qualifications",
  "skills & qualifications",
  "skills and qualifications",
  "skills",
  "must have",
  "must-have",
  "nice to have",
  "good to have",
  "education",
  "experience",
  "benefits",
  "perks",
  "perks & benefits",
  "what we offer",
  "why join us",
  "compensation",
  "how to apply",
]);

const MINOR_TITLE_WORDS = new Set([
  "and",
  "or",
  "of",
  "the",
  "in",
  "for",
  "to",
  "with",
  "on",
  "at",
  "by",
  "a",
  "an",
  "&",
  "/",
]);

function isSubheadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 42 || /[.,;?!:()]/.test(trimmed)) {
    return false;
  }
  const words = trimmed.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  return words.every((word, idx) => {
    if (idx > 0 && MINOR_TITLE_WORDS.has(word.toLowerCase())) return true;
    return /^[A-Z]/.test(word);
  });
}

function isHeadingLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 60) return false;
  if (trimmed.endsWith(":")) {
    return /^[A-Za-z][A-Za-z0-9 &/()'’\-]+:$/.test(trimmed);
  }
  if (/[.,;?!]$/.test(trimmed)) return false;
  if (JD_HEADING_KEYWORDS.has(trimmed.toLowerCase())) return true;
  if (
    trimmed.length >= 3 &&
    trimmed.length <= 45 &&
    /^[A-Z][A-Z0-9 &/\-]+$/.test(trimmed) &&
    /[A-Z]{2,}/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function renderFormattedDescription(text: string): React.ReactNode {
  const rawLines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let keyCounter = 0;
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    // Bullet list block
    if (/^[•\-*–—]\s+/.test(line)) {
      const items: string[] = [];
      while (i < rawLines.length && /^[•\-*–—]\s+/.test(rawLines[i].trim())) {
        items.push(rawLines[i].trim().replace(/^[•\-*–—]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${keyCounter++}`}
          className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 marker:text-emerald-600"
        >
          {items.map((item, idx) => (
            <li key={idx} className="break-words">
              {item}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list block
    if (/^\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < rawLines.length && /^\d+[.)]\s+/.test(rawLines[i].trim())) {
        items.push(rawLines[i].trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${keyCounter++}`}
          className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 marker:font-semibold marker:text-slate-500"
        >
          {items.map((item, idx) => (
            <li key={idx} className="break-words">
              {item}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Standalone heading line
    if (isHeadingLine(line)) {
      blocks.push(
        <h3
          key={`h-${keyCounter++}`}
          className="pt-2 text-sm font-bold tracking-[-0.01em] text-slate-900 first:pt-0"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {line.replace(/:$/, "")}
        </h3>,
      );
      i += 1;
      continue;
    }

    // Key-value metadata line (e.g. "Position: HR Lead", avoiding URLs)
    const kvMatch = line.match(/^([A-Z][A-Za-z0-9 &/()'’\-]{1,36}):\s+(.+)$/);
    if (kvMatch && !/^https?$/i.test(kvMatch[1])) {
      blocks.push(
        <p
          key={`kv-${keyCounter++}`}
          className="break-words text-sm leading-relaxed text-slate-700"
        >
          <span className="font-semibold text-slate-900">{kvMatch[1]}:</span>{" "}
          {kvMatch[2]}
        </p>,
      );
      i += 1;
      continue;
    }

    // Title-Case standalone subheading (e.g. "Recruitment & Onboarding")
    if (isSubheadingLine(line)) {
      blocks.push(
        <h4
          key={`sh-${keyCounter++}`}
          className="pt-1 text-[13px] font-semibold text-slate-900 first:pt-0"
        >
          {line}
        </h4>,
      );
      i += 1;
      continue;
    }

    // Paragraph block (merge consecutive ordinary lines)
    const paraLines: string[] = [line];
    i += 1;
    while (i < rawLines.length) {
      const next = rawLines[i].trim();
      if (
        !next ||
        /^[•\-*–—]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        isHeadingLine(next) ||
        isSubheadingLine(next)
      ) {
        break;
      }
      const nextKv = next.match(/^([A-Z][A-Za-z0-9 &/()'’\-]{1,36}):\s+(.+)$/);
      if (nextKv && !/^https?$/i.test(nextKv[1])) break;
      paraLines.push(next);
      i += 1;
    }
    blocks.push(
      <p
        key={`p-${keyCounter++}`}
        className="break-words text-sm leading-relaxed text-slate-700"
      >
        {paraLines.join(" ")}
      </p>,
    );
  }

  return <div className="space-y-3">{blocks}</div>;
}

export function PublicJobView({
  initialJob,
}: {
  initialJob: UnifiedPublicJob | null;
}) {
  // The first render must match the server's, which doesn't know the visitor's date
  const [isInBrowser, setIsInBrowser] = useState(false);
  useEffect(() => setIsInBrowser(true), []);
  const job = useMemo(
    () => (isInBrowser && initialJob ? withVisitorDeadline(initialJob) : initialJob),
    [isInBrowser, initialJob],
  );
  const [showForm, setShowForm] = useState(false);
  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [currentRole, setCurrentRole] = useState("");
  const [currentCompany, setCurrentCompany] = useState("");
  const [experienceYears, setExperienceYears] = useState("");
  const [education, setEducation] = useState("");
  const [noticePeriodDays, setNoticePeriodDays] = useState("");
  const [expectedCtc, setExpectedCtc] = useState("");
  const [coverLetter, setCoverLetter] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [conflictMessage, setConflictMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const trackedSlugRef = useRef<string | null>(null);

  useEffect(() => {
    if (!job || trackedSlugRef.current === job.slug) return;
    trackedSlugRef.current = job.slug;
    trackAnalyticsEvent("public_job_viewed", {
      jobId: job.id,
      slug: job.slug,
      kind: job.kind,
      title: job.title,
      organization: job.organization,
      isClosed: job.isClosed,
      ...readCurrentUtmParams(job.slug),
    });
  }, [job]);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      (window.location.hash === "#apply-form" || window.location.hash === "#apply") &&
      job &&
      !job.isClosed &&
      job.acceptsDirectApply
    ) {
      setShowForm(true);
      setTimeout(() => {
        formRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 150);
    }
  }, [job]);

  const handleApplyClick = () => {
    if (job) {
      trackAnalyticsEvent("public_job_apply_opened", {
        jobId: job.id,
        slug: job.slug,
        kind: job.kind,
        ...readCurrentUtmParams(job.slug),
      });
    }
    setShowForm(true);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
    ];
    const hasValidExt = /\.(pdf|docx?)$/i.test(file.name);
    if (!validTypes.includes(file.type) && !hasValidExt) {
      setErrorMessage("Please upload a PDF, DOCX, or DOC file");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage("File size must not exceed 10 MB");
      return;
    }
    setResumeFile(file);
    setErrorMessage("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!job) return;
    if (!resumeFile) {
      setErrorMessage("Please upload your resume");
      return;
    }

    const trimmedLinkedin = linkedinUrl.trim();
    if (trimmedLinkedin) {
      const candidateUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedLinkedin)
        ? trimmedLinkedin
        : `https://${trimmedLinkedin}`;
      let validLinkedin = false;
      try {
        const parsed = new URL(candidateUrl);
        const host = parsed.hostname.toLowerCase();
        validLinkedin =
          (parsed.protocol === "https:" || parsed.protocol === "http:") &&
          !parsed.username &&
          !parsed.password &&
          !parsed.port &&
          (host === "linkedin.com" || host.endsWith(".linkedin.com")) &&
          /^\/(?:in|pub)\/[^/\s]+/i.test(parsed.pathname);
      } catch {
        validLinkedin = false;
      }
      if (!validLinkedin) {
        setShowExtraDetails(true);
        setErrorMessage(
          "Please enter a valid LinkedIn profile URL (for example linkedin.com/in/your-name).",
        );
        return;
      }
    }

    setSubmitState("submitting");
    setErrorMessage("");
    setConflictMessage("");

    const utm = readCurrentUtmParams(job.slug);
    const formData = new FormData();
    formData.append("name", name.trim());
    formData.append("email", email.trim());
    if (phone.trim()) formData.append("phone", phone.trim());
    if (trimmedLinkedin) formData.append("linkedinUrl", trimmedLinkedin);
    if (currentRole.trim()) formData.append("currentRole", currentRole.trim());
    if (currentCompany.trim()) formData.append("currentCompany", currentCompany.trim());
    if (experienceYears.trim()) formData.append("experienceYears", experienceYears.trim());
    if (education.trim()) formData.append("education", education.trim());
    if (noticePeriodDays.trim()) formData.append("noticePeriodDays", noticePeriodDays.trim());
    if (expectedCtc.trim()) formData.append("expectedCtc", expectedCtc.trim());
    if (coverLetter.trim()) formData.append("coverLetter", coverLetter.trim());
    if (utm.utm_source) formData.append("utmSource", utm.utm_source);
    if (utm.utm_medium) formData.append("utmMedium", utm.utm_medium);
    if (utm.utm_campaign) formData.append("utmCampaign", utm.utm_campaign);
    formData.append("resume", resumeFile);

    try {
      const res = await fetch(
        `/api/public/jobs/${encodeURIComponent(job.slug)}/apply?kind=${job.kind}`,
        {
          method: "POST",
          body: formData,
        },
      );

      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        setConflictMessage(
          data.message ||
            "You have already applied to this position with this email address.",
        );
        setSubmitState("conflict");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErrorMessage(
          data.message || data.error || "Failed to submit application",
        );
        setSubmitState("error");
        return;
      }

      trackAnalyticsEvent("public_job_applied", {
        jobId: job.id,
        slug: job.slug,
        kind: job.kind,
        title: job.title,
        organization: job.organization,
        ...readCurrentUtmParams(job.slug),
      });
      setSubmitState("success");
    } catch {
      setErrorMessage("Something went wrong. Please try again.");
      setSubmitState("error");
    }
  };

  if (!job) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-28 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Briefcase className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-2xl font-bold text-slate-900">Job Not Found</h1>
        <p className="mt-2 text-sm text-slate-500">
          This job listing may have been removed, made private, or is no longer active.
        </p>
        <Link
          href="/jobs"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[var(--qe-brand-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--qe-brand-primary-hover)] transition-colors"
        >
          Browse open roles
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  const formattedDeadline = job.applicationDeadline
    ? new Date(job.applicationDeadline).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  const showDepartment = Boolean(
    job.department &&
      job.department.trim().toLowerCase() !== job.title.trim().toLowerCase(),
  );

  const candidateSignInHref = `/auth/login?returnTo=${encodeURIComponent(
    `/candidate/applications`,
  )}`;
  const scoutReferHref = `/auth/login?returnTo=${encodeURIComponent(
    `/recruiter/mandates/${job.id}`,
  )}`;

  return (
    <div className="qe-public min-h-screen bg-[var(--qe-bg-surface)] pb-16">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Top nav bar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/jobs"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            All open roles
          </Link>

          <ShareMandateButton
            variant="outline"
            label="Share this role"
            mandate={{
              id: job.id,
              publicSlug: job.slug,
              title: job.title,
              department: job.department,
              location: job.location,
              workModel: job.workModel,
              requiredExperience: job.requiredExperience,
              mandatorySkills: job.mandatorySkills,
              referralRewardAmount: job.referralRewardAmount,
              referralRewardType: job.referralRewardType,
              currency: job.currency,
              status: job.status,
              acceptsDirectApply: job.acceptsDirectApply,
              acceptsReferrals: job.acceptsReferrals,
              applicationDeadline: job.applicationDeadline,
              organization: { name: job.organization },
            }}
          />
        </div>

        {/* Closed / expired banner */}
        {job.isClosed && (
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">
                  This position is no longer accepting applications
                </p>
                <p className="text-xs text-amber-800 mt-0.5">
                  {job.isDeadlinePassed
                    ? "The application deadline has passed."
                    : `Status: ${job.status.toLowerCase()}.`}
                </p>
              </div>
            </div>
            <Link
              href="/jobs"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 transition-colors"
            >
              Browse open roles
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr] lg:items-start">
          {/* Header card */}
          <div className="min-w-0 rounded-2xl border border-[var(--qe-border-subtle)] bg-white p-6 shadow-xs sm:p-8 lg:col-start-1 lg:row-start-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-600">
              <Building2 className="h-4 w-4 shrink-0 text-[var(--qe-brand-primary)]" />
              <span>{job.organization}</span>
              {showDepartment && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500">{job.department}</span>
                </>
              )}
            </div>

            <h1
              className="mt-2 break-words text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {job.title}
            </h1>

            {/* Meta badges */}
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {job.location && (
                <Badge variant="outline" className="border-slate-200 bg-slate-50/70 text-slate-700">
                  <MapPin className="mr-1.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <span>{job.location}</span>
                </Badge>
              )}
              {job.workModel &&
                job.workModel.trim().toLowerCase() !== job.location?.trim().toLowerCase() && (
                  <Badge variant="outline" className="border-slate-200 bg-slate-50/70 text-slate-700">
                    <Briefcase className="mr-1.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                    {job.workModel}
                  </Badge>
                )}
              {job.employmentType && (
                <Badge variant="outline" className="border-slate-200 bg-slate-50/70 text-slate-700">
                  {job.employmentType}
                </Badge>
              )}
              {job.requiredExperience && (
                <Badge variant="outline" className="border-slate-200 bg-slate-50/70 text-slate-700">
                  <Clock className="mr-1.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                  {job.requiredExperience}
                </Badge>
              )}
              {job.numberOfOpenings && job.numberOfOpenings > 1 && (
                <Badge variant="outline" className="border-slate-200 bg-slate-50/70 text-slate-700">
                  <Users className="mr-1.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                  {job.numberOfOpenings} openings
                </Badge>
              )}
              {formattedDeadline && (
                <Badge
                  variant="outline"
                  className={
                    job.isDeadlinePassed
                      ? "border-red-200 bg-red-50 text-red-700"
                      : "border-amber-200 bg-amber-50 text-amber-800"
                  }
                >
                  <Clock className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                  {job.isDeadlinePassed
                    ? `Closed ${formattedDeadline}`
                    : `Apply by ${formattedDeadline}`}
                </Badge>
              )}
            </div>
          </div>

          {/* Sticky Right Action & Summary Rail (immediately after header on mobile) */}
          <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {(!job.isClosed || job.compensationLabel || (job.acceptsReferrals && job.rewardLabel)) && (
              <div className="rounded-2xl border border-[var(--qe-border-subtle)] bg-white p-6 shadow-xs space-y-4">
                {job.compensationLabel && (
                  <div className="flex items-start justify-between gap-3 border-b border-[var(--qe-border-subtle)] pb-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Compensation
                      </p>
                      <p
                        className="mt-1 inline-flex items-center gap-1 text-lg font-bold text-slate-900"
                        style={{
                          fontFamily: "var(--font-display)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        <IndianRupee className="h-4 w-4 text-[var(--qe-brand-primary)]" />
                        <span>{job.compensationLabel}</span>
                      </p>
                    </div>
                  </div>
                )}

                {job.acceptsReferrals && job.rewardLabel && !job.isClosed && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                    <Award className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>Scout Referral Reward: {job.rewardLabel} on verified hire</span>
                  </div>
                )}

                {!job.isClosed && (
                  <div className="flex flex-col gap-2.5">
                    {job.acceptsDirectApply ? (
                      <Button
                        size="lg"
                        onClick={handleApplyClick}
                        className="w-full bg-[var(--qe-brand-primary)] text-white hover:bg-[var(--qe-brand-primary-hover)]"
                      >
                        Apply directly
                      </Button>
                    ) : (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-600">
                        Direct applications disabled — accepting talent scout referrals
                      </div>
                    )}

                    {job.acceptsReferrals && (
                      <a
                        href={scoutReferHref}
                        onClick={() =>
                          trackAnalyticsEvent("public_job_refer_clicked", {
                            jobId: job.id,
                            slug: job.slug,
                            ...readCurrentUtmParams(job.slug),
                          })
                        }
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                      >
                        <Users className="h-4 w-4 text-emerald-700" />
                        Refer candidate
                      </a>
                    )}

                    {job.acceptsDirectApply && (
                      <a
                        href={candidateSignInHref}
                        onClick={() =>
                          trackAnalyticsEvent("public_job_signin_clicked", {
                            jobId: job.id,
                            slug: job.slug,
                            ...readCurrentUtmParams(job.slug),
                          })
                        }
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 px-3 text-xs font-semibold text-slate-600 hover:text-[var(--qe-brand-primary)] transition-colors"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        Or sign in for AI Match
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* About Company */}
            <OrganizationOverviewCard
              organization={job.organizationProfile ?? { name: job.organization }}
              fallbackDescription={job.aboutCompany || undefined}
              variant="compact"
            />
          </aside>

          {/* Left Main Content: Role Description, Skills, Application Form */}
          <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-2">
            {/* Role Description */}
            {job.kind === "mandate" ? (
              <>
                {job.description && (
                  <Card className="border-[var(--qe-border-subtle)] bg-white">
                    <CardHeader>
                      <CardTitle className="text-lg">Role Description</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {renderFormattedDescription(job.description)}
                    </CardContent>
                  </Card>
                )}

                {(job.mandatorySkills.length > 0 ||
                  job.preferredSkills.length > 0 ||
                  job.educationRequirement) && (
                  <Card className="border-[var(--qe-border-subtle)] bg-white">
                    <CardHeader>
                      <CardTitle className="text-lg">Skills &amp; Qualifications</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-5">
                      {job.mandatorySkills.length > 0 && (
                        <div>
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Required Skills
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {job.mandatorySkills.map((skill) => (
                              <Badge
                                key={skill}
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50/70 text-emerald-800"
                              >
                                {skill}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}

                      {job.preferredSkills.length > 0 && (
                        <div>
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Good to Have
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {job.preferredSkills.map((skill) => (
                              <Badge
                                key={skill}
                                variant="outline"
                                className="border-slate-200 bg-slate-50 text-slate-700"
                              >
                                {skill}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}

                      {job.educationRequirement && (
                        <div className="flex items-start gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3 text-sm text-slate-700">
                          <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                          <span>{job.educationRequirement}</span>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </>
            ) : (
              <>
                {job.summary && (
                  <Card className="border-slate-200 bg-white">
                    <CardHeader>
                      <CardTitle className="text-lg">About the Role</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm leading-relaxed text-slate-600">{job.summary}</p>
                    </CardContent>
                  </Card>
                )}

                {job.responsibilities && job.responsibilities.length > 0 && (
                  <Card className="border-slate-200 bg-white">
                    <CardHeader>
                      <CardTitle className="text-lg">Key Responsibilities</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ol className="ml-4 list-decimal space-y-2">
                        {job.responsibilities.map((r, i) => (
                          <li key={i} className="text-sm text-slate-600">
                            {r}
                          </li>
                        ))}
                      </ol>
                    </CardContent>
                  </Card>
                )}

                {job.qualifications && (
                  <div className="grid gap-6 sm:grid-cols-2">
                    <Card className="border-slate-200 bg-white">
                      <CardHeader>
                        <CardTitle className="text-base text-green-700">
                          Required Qualifications
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="space-y-2">
                          {job.qualifications.required?.map((q, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-slate-600">
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-500" />
                              {q}
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                    <Card className="border-slate-200 bg-white">
                      <CardHeader>
                        <CardTitle className="text-base text-[var(--qe-text-primary)]">
                          Preferred Qualifications
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="space-y-2">
                          {job.qualifications.preferred?.map((q, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-slate-600">
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--qe-brand-primary)]" />
                              {q}
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                  </div>
                )}

                {job.skills && job.skills.length > 0 && (
                  <Card className="border-slate-200 bg-white">
                    <CardHeader>
                      <CardTitle className="text-lg">Required Skills</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="flex flex-wrap gap-2">
                        {job.skills.map((s, i) => (
                          <Badge
                            key={i}
                            variant="outline"
                            className={
                              s.priority === "MUST_HAVE"
                                ? "border-red-200 bg-red-50 text-red-700"
                                : "border-slate-200 bg-slate-50 text-slate-700"
                            }
                          >
                            {s.name}
                            {s.priority === "MUST_HAVE" && (
                              <span className="ml-1 text-xs">(Required)</span>
                            )}
                          </Badge>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}
              </>
            )}

            {/* Guest Application Form */}
            {showForm && !job.isClosed && job.acceptsDirectApply && (
              <div ref={formRef} id="apply-form">
            {submitState === "success" ? (
              <Card className="border-green-200 bg-green-50">
                <CardContent className="flex flex-col items-center py-12 text-center">
                  <CheckCircle2 className="h-16 w-16 text-green-600" />
                  <h3 className="mt-4 text-xl font-semibold text-green-800">
                    Application Submitted!
                  </h3>
                  <p className="mt-2 max-w-md text-sm text-green-700">
                    Thank you for applying to {job.title} at {job.organization}. We&apos;ll email <span className="font-medium">{email.trim()}</span> shortly. If that email asks you to confirm your application, open the link in it. The hiring team will reach out if you&apos;re shortlisted.
                  </p>
                  <a
                    href={candidateSignInHref}
                    className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-green-300 bg-white px-4 py-2 text-xs font-semibold text-green-800 hover:bg-green-100 transition-colors"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Create account to track your application
                  </a>
                </CardContent>
              </Card>
            ) : submitState === "conflict" ? (
              <Card className="border-amber-200 bg-amber-50">
                <CardContent className="flex flex-col items-center py-12 text-center">
                  <AlertCircle className="h-16 w-16 text-amber-600" />
                  <h3 className="mt-4 text-xl font-semibold text-amber-800">
                    Application Already Exists
                  </h3>
                  <p className="mt-2 max-w-md text-sm text-amber-800">
                    {conflictMessage}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <Card className="border-slate-200 bg-white">
                <CardHeader>
                  <CardTitle className="text-xl">
                    Apply for {job.title}
                  </CardTitle>
                  <p className="text-xs text-slate-500">
                    Takes ~30 seconds — no account required. Just your name, email, and resume.
                  </p>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSubmit} className="space-y-5">
                    <div className="grid gap-5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-sm font-medium text-slate-700">
                          Full Name <span className="text-red-600">*</span>
                        </label>
                        <Input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          required
                          placeholder="Ayush Prakash"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-sm font-medium text-slate-700">
                          Email <span className="text-red-600">*</span>
                        </label>
                        <Input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                          placeholder="ayush@example.com"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-slate-700">
                        Resume <span className="text-red-600">*</span>
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.docx,.doc"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      {resumeFile ? (
                        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                          <FileText className="h-5 w-5 text-[var(--qe-brand-primary)]" />
                          <span className="flex-1 truncate text-sm text-slate-700">
                            {resumeFile.name}
                          </span>
                          <span className="text-xs text-slate-500">
                            {(resumeFile.size / 1024 / 1024).toFixed(1)} MB
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setResumeFile(null);
                              if (fileInputRef.current)
                                fileInputRef.current.value = "";
                            }}
                            className="rounded p-1 hover:bg-slate-200"
                          >
                            <X className="h-4 w-4 text-slate-500" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 px-4 py-6 text-sm text-slate-500 transition hover:border-[var(--qe-brand-primary)] hover:text-[var(--qe-brand-ink)]"
                        >
                          <Upload className="h-5 w-5" />
                          Click to upload resume (PDF, DOCX, or DOC — max 10 MB)
                        </button>
                      )}
                    </div>

                    {/* Expandable optional details — keeps initial Quick Apply to 3 fields */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60">
                      <button
                        type="button"
                        aria-expanded={showExtraDetails}
                        onClick={() => setShowExtraDetails((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-100/70 rounded-xl"
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-medium text-slate-800">
                            Add extra details (optional)
                          </span>
                          <p className="text-xs text-slate-500">
                            Phone, LinkedIn profile, experience, CTC &amp; cover letter
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {(() => {
                            const count = [
                              phone,
                              linkedinUrl,
                              currentRole,
                              currentCompany,
                              experienceYears,
                              education,
                              noticePeriodDays,
                              expectedCtc,
                              coverLetter,
                            ].filter((v) => v.trim().length > 0).length;
                            return count > 0 ? (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                                {count} filled
                              </span>
                            ) : null;
                          })()}
                          {showExtraDetails ? (
                            <ChevronUp className="h-4 w-4 text-slate-500" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-500" />
                          )}
                        </div>
                      </button>

                      {showExtraDetails && (
                        <div className="space-y-4 border-t border-slate-200 bg-white px-4 py-4 rounded-b-xl">
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Phone
                              </label>
                              <Input
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                                placeholder="+91 98765 43210"
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                LinkedIn Profile URL <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                type="text"
                                inputMode="url"
                                value={linkedinUrl}
                                onChange={(e) => setLinkedinUrl(e.target.value)}
                                maxLength={300}
                                placeholder="https://www.linkedin.com/in/your-name"
                              />
                            </div>
                          </div>

                          <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Current Role <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                value={currentRole}
                                onChange={(e) => setCurrentRole(e.target.value)}
                                maxLength={160}
                                placeholder="e.g. Assistant HR Manager"
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Current Company <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                value={currentCompany}
                                onChange={(e) => setCurrentCompany(e.target.value)}
                                maxLength={160}
                                placeholder="e.g. Acme Technologies"
                              />
                            </div>
                          </div>

                          <div className="grid items-end gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Experience (Years) <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                type="number"
                                min="0"
                                max="60"
                                step="0.5"
                                value={experienceYears}
                                onChange={(e) => setExperienceYears(e.target.value)}
                                placeholder="e.g. 4"
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Education <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                value={education}
                                onChange={(e) => setEducation(e.target.value)}
                                maxLength={300}
                                placeholder="e.g. MBA, B.Tech"
                              />
                            </div>
                          </div>

                          <div className="grid items-end gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Notice Period (Days) <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                type="number"
                                min="0"
                                max="365"
                                step="1"
                                value={noticePeriodDays}
                                onChange={(e) => setNoticePeriodDays(e.target.value)}
                                placeholder="e.g. 30"
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                                Expected CTC <span className="font-normal text-slate-500">(Optional)</span>
                              </label>
                              <Input
                                type="number"
                                min="0"
                                step="10000"
                                value={expectedCtc}
                                onChange={(e) => setExpectedCtc(e.target.value)}
                                placeholder="e.g. 1200000 / yr"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="mb-1.5 block text-sm font-medium text-slate-700">
                              Cover Letter
                            </label>
                            <Textarea
                              value={coverLetter}
                              onChange={(e) => setCoverLetter(e.target.value)}
                              placeholder="Tell us why you're interested in this role..."
                              className="min-h-[100px]"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {errorMessage && (
                      <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        {errorMessage}
                      </div>
                    )}

                    <Button
                      type="submit"
                      size="lg"
                      className="w-full bg-[var(--qe-brand-primary)] text-white hover:bg-[var(--qe-brand-primary-hover)]"
                      disabled={submitState === "submitting"}
                    >
                      {submitState === "submitting"
                        ? "Submitting..."
                        : "Submit Application"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}
          </div>
        )}
          </div>
        </div>
      </div>
    </div>
  );
}
