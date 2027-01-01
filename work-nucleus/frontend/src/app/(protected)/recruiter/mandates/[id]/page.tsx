"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  getMandate,
  getRecruiterTalentPoolMatches,
  runPreflightMatchCheck,
  submitReferral,
  uploadReferralResume,
  parseResumeText,
  applyDirectly,
  getCandidateProfile,
  getMyApplications,
  upsertCandidateProfile,
  Mandate,
  CandidateMatchItem,
  MatchEvaluationResult,
} from "@/lib/marketplace-api";
import { apiClient } from "@/lib/api";
import { MandateStatusBadge, RewardBadge, SkillChip } from "@/components/marketplace/MandateCard";
import { ShareMandateButton } from "@/components/marketplace/share-mandate-button";
import { formatCompensationRange, formatRequiredExperience } from "@/lib/mandate-utils";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";
import {
  Loader2,
  ArrowLeft,
  Building2,
  MapPin,
  Briefcase,
  CheckCircle2,
  Upload,
  UserPlus,
  X,
  Sparkles,
  Users,
  ShieldCheck,
  Clock,
  FileText,
  Send,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { Dialog } from "@/components/ui/dialog";
import {
  extractResumeText,
  isSupportedResumeFile,
  MAX_RESUME_BYTES,
  RESUME_FILE_ACCEPT,
} from "@/lib/pdf-extract";

export default function RecruiterMandateDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [mandate, setMandate] = useState<Mandate | null>(null);
  const [loading, setLoading] = useState(true);

  // AI Talent Pool State
  const [talentMatches, setTalentMatches] = useState<CandidateMatchItem[]>([]);
  const [talentLoading, setTalentLoading] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    candidateName: "",
    candidateEmail: "",
    candidatePhone: "",
    recruiterNote: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState(false);

  // Preflight AI check state
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightResult, setPreflightResult] = useState<MatchEvaluationResult | null>(null);
  const [candidateSkills, setCandidateSkills] = useState<string[]>([]);
  const [candidateExperience, setCandidateExperience] = useState<number | undefined>(undefined);
  const [candidateHeadline, setCandidateHeadline] = useState<string>("");
  const [isParsingResume, setIsParsingResume] = useState(false);
  const [resumeFileName, setResumeFileName] = useState<string>("");
  const [referralResumeFile, setReferralResumeFile] = useState<File | null>(null);
  const [referralResumeUrl, setReferralResumeUrl] = useState<string | null>(null);

  // Self-apply state
  const [isSelfApplyModalOpen, setIsSelfApplyModalOpen] = useState(false);
  const [selfApplyCoverLetter, setSelfApplyCoverLetter] = useState("");
  const [selfApplySubmitting, setSelfApplySubmitting] = useState(false);
  const [selfApplySuccess, setSelfApplySuccess] = useState(false);
  const [isAlreadyApplied, setIsAlreadyApplied] = useState(false);
  const [selfApplyError, setSelfApplyError] = useState("");
  const [myProfileCandidate, setMyProfileCandidate] = useState<any>(null);
  const [myCandidateSkills, setMyCandidateSkills] = useState<string[]>([]);
  const [selfPreflightResult, setSelfPreflightResult] = useState<MatchEvaluationResult | null>(null);
  const [selfPreflightLoading, setSelfPreflightLoading] = useState(false);
  const [isParsingSelfResume, setIsParsingSelfResume] = useState(false);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();

        const data = await getMandate(accessToken, id);
        if (isMounted) {
          setMandate({ ...data, isJoined: data.isJoined ?? false });
          setLoading(false);
        }

        if (isMounted) setTalentLoading(true);
        try {
          const pool = await getRecruiterTalentPoolMatches(accessToken, id, 6);
          if (isMounted) {
            setTalentMatches(pool);
          }
        } catch (e) {
          console.error("Failed to load talent pool matches:", e);
        } finally {
          if (isMounted) setTalentLoading(false);
        }

        const [candResult, appsResult] = await Promise.allSettled([
          getCandidateProfile(accessToken),
          getMyApplications(accessToken),
        ]);
        if (isMounted && candResult.status === "fulfilled" && candResult.value) {
          const cand = candResult.value;
          setMyProfileCandidate(cand);
          const skills: string[] = Array.isArray(cand.skills)
            ? cand.skills.map((s: any) => (typeof s === "string" ? s : s.name || ""))
            : [];
          setMyCandidateSkills(skills);
        }
        if (isMounted && appsResult.status === "fulfilled" && appsResult.value?.applications) {
          const applied = appsResult.value.applications.some(
            (a: any) => a.mandateId === id || a.mandate?.id === id,
          );
          setIsAlreadyApplied(applied);
        }
      } catch (err) {
        console.error(err);
        if (isMounted) setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [id]);

  const handleQuickRefer = (item: CandidateMatchItem) => {
    setFormData({
      candidateName: item.candidate.name,
      candidateEmail: item.candidate.email,
      candidatePhone: "",
      recruiterNote: `Referred based on verified qualifications in ${item.match.matchedSkills.slice(0, 3).join(", ")}. AI Match: ${item.match.matchScore}%.`,
    });
    setResumeFileName("");
    setReferralResumeFile(null);
    setReferralResumeUrl(null);
    setPreflightResult(item.match);
    setIsModalOpen(true);
  };

  const handleResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedResumeFile(file)) {
      toast.error("Please select a PDF or DOCX resume (.pdf, .docx).");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      toast.error("Resume exceeds 10 MB limit.");
      e.target.value = "";
      return;
    }
    setIsParsingResume(true);
    setResumeFileName(file.name);
    setReferralResumeFile(file);
    setReferralResumeUrl(null);

    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      const [uploadedResult, textResult] = await Promise.allSettled([
        uploadReferralResume(accessToken, file),
        extractResumeText(file).then((text) =>
          text && text.trim().length >= 20 ? parseResumeText(accessToken, text) : null,
        ),
      ]);

      if (uploadedResult.status === "fulfilled" && uploadedResult.value?.resumeUrl) {
        setReferralResumeUrl(uploadedResult.value.resumeUrl);
      } else if (uploadedResult.status === "rejected") {
        toast.warning(
          uploadedResult.reason?.message ||
            "Resume could not be stored yet — will retry on submit.",
        );
      }

      const parsedData = textResult.status === "fulfilled" ? textResult.value : null;

      if (parsedData) {
        setFormData((prev) => ({
          ...prev,
          candidateName: parsedData.name || prev.candidateName,
          candidateEmail: parsedData.email || prev.candidateEmail,
          candidatePhone: parsedData.phone || prev.candidatePhone,
        }));
        const skills = parsedData.skills || [];
        const exp =
          parsedData.experienceYears !== undefined && parsedData.experienceYears !== null
            ? Number(parsedData.experienceYears)
            : undefined;
        setCandidateSkills(skills);
        setCandidateExperience(exp);
        setCandidateHeadline(parsedData.headline || parsedData.currentDesignation || "");

        toast.success(`Resume uploaded & parsed! Found ${skills.length} skills.`);

        const res = await runPreflightMatchCheck(accessToken, {
          mandateId: id,
          candidateName: parsedData.name || formData.candidateName || "Candidate",
          candidateEmail: parsedData.email || formData.candidateEmail,
          skills,
          experienceYears: exp,
          headline: parsedData.headline || parsedData.currentDesignation,
        });
        setPreflightResult(res);
      } else if (uploadedResult.status === "fulfilled") {
        toast.success("Resume uploaded and attached.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error("Failed to parse resume. You can still enter details manually.");
    } finally {
      setIsParsingResume(false);
    }
  };

  const handleRunPreflightCheck = async () => {
    if (!formData.candidateName.trim()) {
      toast.error("Please enter a candidate name to check match");
      return;
    }
    setPreflightLoading(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const res = await runPreflightMatchCheck(accessToken, {
        mandateId: id,
        candidateName: formData.candidateName.trim(),
        candidateEmail: formData.candidateEmail.trim() || undefined,
        skills: candidateSkills.length > 0 ? candidateSkills : undefined,
        experienceYears: candidateExperience,
        headline: candidateHeadline || undefined,
      });
      setPreflightResult(res);
      toast.success(`AI Match calculated: ${res.matchScore}%`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to calculate pre-flight match");
    } finally {
      setPreflightLoading(false);
    }
  };

  const handleReferralSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError("");
    setSubmitSuccess(false);

    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      let finalResumeUrl = referralResumeUrl;
      if (!finalResumeUrl && referralResumeFile) {
        const uploaded = await uploadReferralResume(accessToken, referralResumeFile);
        finalResumeUrl = uploaded.resumeUrl;
        setReferralResumeUrl(finalResumeUrl);
      }

      await submitReferral(accessToken, {
        mandateId: id,
        ...formData,
        ...(finalResumeUrl ? { resumeUrl: finalResumeUrl } : {}),
      });

      setSubmitSuccess(true);
      toast.success("Consent request sent successfully!");
      setTimeout(() => {
        setIsModalOpen(false);
        setFormData({ candidateName: "", candidateEmail: "", candidatePhone: "", recruiterNote: "" });
        setPreflightResult(null);
        setResumeFileName("");
        setReferralResumeFile(null);
        setReferralResumeUrl(null);
        setCandidateSkills([]);
        setCandidateExperience(undefined);
        setCandidateHeadline("");
        setSubmitSuccess(false);
      }, 2000);
    } catch (err: any) {
      setSubmitError(err.message);
      toast.error(err.message || "Failed to submit referral.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenSelfApply = async () => {
    setIsSelfApplyModalOpen(true);
    setSelfApplySuccess(false);
    setSelfApplyError("");
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const cand = await getCandidateProfile(accessToken);
      if (cand) {
        setMyProfileCandidate(cand);
        const skills: string[] = Array.isArray(cand.skills)
          ? cand.skills.map((s: any) => (typeof s === "string" ? s : s.name || ""))
          : [];
        setMyCandidateSkills(skills);
        if (skills.length > 0) {
          setSelfPreflightLoading(true);
          const matchRes = await runPreflightMatchCheck(accessToken, {
            mandateId: id,
            candidateName: cand.name || "Me",
            skills,
            experienceYears: cand.experienceYears ? Number(cand.experienceYears) : undefined,
            headline: cand.headline || cand.currentDesignation || undefined,
          });
          setSelfPreflightResult(matchRes);
        }
      }
    } catch {
      // Prompt upload in modal
    } finally {
      setSelfPreflightLoading(false);
    }
  };

  const handleSelfResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedResumeFile(file)) {
      toast.error("Please select a PDF or DOCX resume (.pdf, .docx).");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      toast.error("Resume exceeds 10 MB limit.");
      e.target.value = "";
      return;
    }
    setIsParsingSelfResume(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      const formDataUpload = new FormData();
      formDataUpload.append("resume", file);
      const uploadData = await apiClient<{ resumeUrl: string }>(
        "/api/v1/candidate/profile/upload-resume",
        {
          method: "POST",
          token: accessToken,
          body: formDataUpload,
        },
      );

      const text = await extractResumeText(file);
      const parsedData =
        text && text.trim().length >= 20 ? await parseResumeText(accessToken, text) : null;

      if (parsedData) {
        const skills = parsedData.skills || [];
        setMyCandidateSkills(skills);
        await upsertCandidateProfile(accessToken, {
          name: parsedData.name || "Me",
          phone: parsedData.phone || undefined,
          currentDesignation: parsedData.currentDesignation || undefined,
          currentCompany: parsedData.currentCompany || undefined,
          experienceYears: parsedData.experienceYears ? Number(parsedData.experienceYears) : undefined,
          skills: skills
            .map((s: any) => (typeof s === "string" ? s : s?.name || ""))
            .filter(Boolean),
          headline: parsedData.headline || undefined,
        });
        setMyProfileCandidate((prev: any) => ({
          ...prev,
          resumeUrl: uploadData.resumeUrl,
          name: parsedData.name || prev?.name || "Me",
          phone: parsedData.phone || prev?.phone,
        }));
        toast.success(`Resume uploaded! Extracted ${skills.length} skills.`);

        setSelfPreflightLoading(true);
        const matchRes = await runPreflightMatchCheck(accessToken, {
          mandateId: id,
          candidateName: parsedData.name || "Me",
          skills,
          experienceYears: parsedData.experienceYears ? Number(parsedData.experienceYears) : undefined,
          headline: parsedData.headline || parsedData.currentDesignation || undefined,
        });
        setSelfPreflightResult(matchRes);
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Failed to upload and parse resume.");
    } finally {
      setIsParsingSelfResume(false);
      setSelfPreflightLoading(false);
    }
  };

  const handleSelfApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSelfApplySubmitting(true);
    setSelfApplyError("");
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await applyDirectly(id, accessToken, selfApplyCoverLetter);
      setSelfApplySuccess(true);
      setIsAlreadyApplied(true);
      toast.success("Application submitted successfully!");
    } catch (err: any) {
      setSelfApplyError(err.message || "Failed to submit application.");
      toast.error(err.message || "Failed to submit application.");
    } finally {
      setSelfApplySubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
      </div>
    );
  }

  if (!mandate) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <Briefcase className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Mandate Not Found</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            This job mandate may have been closed, removed, or is not available to your account.
          </p>
          <Button
            onClick={() => router.push("/recruiter/discover")}
            className="bg-emerald-700 text-white hover:bg-emerald-800"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Discover Mandates
          </Button>
        </div>
      </div>
    );
  }

  const isDeadlinePassed = mandate.applicationDeadline
    ? new Date(mandate.applicationDeadline).getTime() < Date.now()
    : false;
  const compensationRange = formatCompensationRange(
    mandate.compensationMin,
    mandate.compensationMax,
    mandate.currency,
  );
  const experienceText = formatRequiredExperience(mandate.requiredExperience);

  return (
    <div className="relative min-h-screen bg-slate-50/70 pb-16 dark:bg-slate-950">
      {/* Light Editorial Hero Header */}
      <div className="border-b border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto max-w-6xl px-6 py-7">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Discover
            </button>
            <MandateStatusBadge status={mandate.status} isDeadlinePassed={isDeadlinePassed} />
            {mandate.applicationDeadline && (
              <span
                className={`font-mono text-xs font-semibold ${
                  isDeadlinePassed
                    ? "text-red-600 dark:text-red-400"
                    : "text-amber-700 dark:text-amber-400"
                }`}
              >
                Closes{" "}
                {new Date(mandate.applicationDeadline).toLocaleDateString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
                {isDeadlinePassed ? " (Expired)" : ""}
              </span>
            )}
          </div>

          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                {mandate.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <Building2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  {mandate.organization.name}
                </span>
                {mandate.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-4 w-4 text-slate-400" />
                    {mandate.location}
                  </span>
                )}
                {mandate.workModel && (
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="h-4 w-4 text-slate-400" />
                    {mandate.workModel}
                  </span>
                )}
                {experienceText && (
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                    <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    {experienceText}
                  </span>
                )}
                {compensationRange && (
                  <span className="font-mono text-xs font-bold text-[#0E3F2B] dark:text-emerald-300">
                    · {compensationRange} CTC
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col items-start gap-2.5 lg:items-end">
              {mandate.referralRewardAmount && (
                <RewardBadge
                  amount={mandate.referralRewardAmount}
                  rewardType={mandate.referralRewardType}
                  currency={mandate.currency}
                  compensationMin={mandate.compensationMin}
                  compensationMax={mandate.compensationMax}
                />
              )}
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <ShareMandateButton
                  variant="outline"
                  label="Share"
                  shareContext="recruiter"
                  mandate={mandate}
                  className="h-10 px-4"
                />
                <Button
                  variant="outline"
                  disabled={
                    isAlreadyApplied ||
                    mandate.status !== "ACTIVE" ||
                    isDeadlinePassed ||
                    !mandate.acceptsDirectApply
                  }
                  onClick={handleOpenSelfApply}
                  className={
                    isAlreadyApplied
                      ? "h-10 cursor-default gap-2 border-slate-200 bg-slate-100 font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400"
                      : "h-10 cursor-pointer gap-2 border-teal-200 bg-teal-50/70 font-semibold text-teal-800 shadow-2xs hover:border-teal-300 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-900/50"
                  }
                  title={
                    isAlreadyApplied
                      ? "You have already applied directly to this mandate"
                      : !mandate.acceptsDirectApply
                      ? "Company only accepts talent scout referrals for this role"
                      : "Apply for this mandate yourself"
                  }
                >
                  <Briefcase
                    className={`h-4 w-4 ${
                      isAlreadyApplied
                        ? "text-slate-400 dark:text-slate-500"
                        : "text-teal-600 dark:text-teal-400"
                    }`}
                  />
                  {isAlreadyApplied ? "Applied" : "Apply for Myself"}
                </Button>
                <Button
                  disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                  onClick={() => {
                    setPreflightResult(null);
                    setIsModalOpen(true);
                  }}
                  className="h-10 cursor-pointer gap-2 bg-emerald-700 px-5 font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50 dark:hover:bg-emerald-600"
                >
                  <UserPlus className="h-4 w-4" />
                  {isDeadlinePassed
                    ? "Deadline Passed"
                    : mandate.status !== "ACTIVE"
                    ? "Mandate Closed"
                    : "Refer a Candidate"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content + Rail */}
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-7 px-6 py-8 lg:grid-cols-3">
        {/* Left Main */}
        <div className="space-y-6 lg:col-span-2">
          {/* Role Brief */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-lg font-bold text-slate-900 dark:text-slate-100">
              Role brief &amp; core requirements
            </h2>
            <div className="prose prose-sm max-w-none whitespace-pre-wrap leading-relaxed text-slate-600 dark:text-slate-400">
              {mandate.description}
            </div>
          </div>

          {/* AI Talent Pool Matcher Section */}
          <div className="space-y-4 rounded-2xl border border-purple-200/80 bg-gradient-to-br from-purple-50/50 via-white to-slate-50 p-6 shadow-2xs dark:border-purple-900/60 dark:from-purple-950/30 dark:via-slate-900 dark:to-slate-900">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-600 text-white shadow-2xs">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    AI Talent Matcher for this Mandate
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Candidates from your network evaluated against role criteria
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
                {talentMatches.length} Found
              </span>
            </div>

            {talentLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-purple-600 dark:text-purple-400" />
                <span>Evaluating talent network against mandate requirements...</span>
              </div>
            ) : talentMatches.length === 0 ? (
              <div className="rounded-xl border border-slate-200/70 bg-white/80 p-6 text-center dark:border-slate-800 dark:bg-slate-900/70">
                <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No candidates in your network yet
                </p>
                <p className="mx-auto mb-3 mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                  As you refer candidates and build your talent pool, QuestEdge AI will automatically
                  surface top matches here.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                  onClick={() => setIsModalOpen(true)}
                  className="border-emerald-200 text-xs text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/60"
                >
                  <UserPlus className="mr-1 h-3.5 w-3.5" />
                  {isDeadlinePassed
                    ? "Deadline Passed"
                    : mandate.status !== "ACTIVE"
                    ? "Mandate Closed"
                    : "Refer Candidate Directly"}
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {talentMatches.map((item) => (
                  <div
                    key={item.candidate.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs transition-all hover:border-emerald-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {item.candidate.name}
                          </h3>
                          <p className="line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                            {item.candidate.headline ||
                              item.candidate.currentDesignation ||
                              "Talent Pool Member"}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-black ${
                            item.match.matchScore >= 80
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
                              : item.match.matchScore >= 65
                              ? "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                          }`}
                        >
                          <Sparkles className="h-3 w-3" />
                          {item.match.matchScore}%
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {item.match.matchedSkills.slice(0, 3).map((skill) => (
                          <span
                            key={skill}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.candidate.experienceYears
                          ? `${item.candidate.experienceYears} yrs exp`
                          : "Experienced"}
                      </span>
                      <Button
                        size="sm"
                        disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                        onClick={() => handleQuickRefer(item)}
                        className="h-7 bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {isDeadlinePassed
                          ? "Deadline Passed"
                          : mandate.status !== "ACTIVE"
                          ? "Closed"
                          : "Refer Candidate"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Action & Context Rail */}
        <div className="space-y-6">
          {/* Quick Refer Card */}
          <div className="space-y-4 rounded-2xl border border-emerald-700/30 bg-white p-6 shadow-xs dark:border-emerald-800 dark:bg-slate-900">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Mandate Actions
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  {mandate.ownershipPeriodDays}d lock
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Consent-first: candidates receive a 7-day approval link before{" "}
                {mandate.organization.name} sees their profile.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Button
                onClick={() => {
                  setPreflightResult(null);
                  setIsModalOpen(true);
                }}
                disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                className="w-full cursor-pointer bg-emerald-700 font-semibold text-white hover:bg-emerald-800 dark:hover:bg-emerald-600"
              >
                <UserPlus className="mr-2 h-4 w-4" />
                Submit Candidate Referral
              </Button>
              {mandate.acceptsDirectApply && (
                <Button
                  onClick={handleOpenSelfApply}
                  disabled={isAlreadyApplied || mandate.status !== "ACTIVE" || isDeadlinePassed}
                  variant="outline"
                  className="w-full cursor-pointer border-teal-200 bg-white font-semibold text-teal-800 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
                >
                  <Briefcase className="mr-2 h-4 w-4 text-teal-600 dark:text-teal-400" />
                  {isAlreadyApplied ? "Already Applied" : "Apply for Myself"}
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-base font-bold text-slate-900 dark:text-slate-100">
              Requirements
            </h2>
            {experienceText && (
              <div className="mb-4">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Required Experience
                </span>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {experienceText}
                </p>
              </div>
            )}
            {mandate.educationRequirement && (
              <div className="mb-4">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Education / Minimum Qualification
                </span>
                <p className="whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">
                  {mandate.educationRequirement}
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {mandate.mandatorySkills.map((s) => (
                <SkillChip key={s} skill={s} />
              ))}
            </div>
          </div>

          <OrganizationOverviewCard organization={mandate.organization} />

          {(mandate.hiringManagerName || mandate.teamDescription) && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-4 text-base font-bold text-slate-900 dark:text-slate-100">
                Team &amp; Reporting
              </h2>
              {mandate.hiringManagerName && (
                <div className="mb-4">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Reports To
                  </span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {mandate.hiringManagerName}
                  </div>
                  {mandate.hiringManagerTitle && (
                    <div className="text-sm text-slate-500 dark:text-slate-400">
                      {mandate.hiringManagerTitle}
                    </div>
                  )}
                </div>
              )}
              {mandate.teamDescription && (
                <div>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    About the Team
                  </span>
                  <div className="whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-400">
                    {mandate.teamDescription}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Referral Submission Modal with AI Pre-flight Checker */}
      {isModalOpen && (
        <Dialog
          aria-labelledby="refer-candidate-title"
          onClose={() => setIsModalOpen(false)}
          className="bg-black/60 animate-in fade-in duration-150"
        >
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-teal-700 p-1.5 text-white">
                  <UserPlus className="h-4 w-4" />
                </div>
                <div>
                  <h3 id="refer-candidate-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Refer a Candidate
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">For {mandate.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {submitSuccess ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h4 className="mb-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                    Referral Submitted!
                  </h4>
                  <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                    A 7-day consent email has been dispatched to the candidate. Your{" "}
                    {mandate.ownershipPeriodDays}-day ownership lock is now active.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleReferralSubmit} className="space-y-4">
                  {/* Quick Resume Upload */}
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-950">
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        <Upload className="h-3.5 w-3.5 text-teal-700 dark:text-teal-300" />
                        Attach Candidate Resume (PDF or DOCX)
                      </label>
                      {resumeFileName && (
                        <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" /> Auto-filled
                        </span>
                      )}
                    </div>
                    <input
                      type="file"
                      accept={RESUME_FILE_ACCEPT}
                      onChange={handleResumeUpload}
                      disabled={isParsingResume}
                      className="block w-full cursor-pointer text-xs text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-teal-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-teal-800 hover:file:bg-teal-100 disabled:opacity-50 dark:text-slate-400 dark:file:bg-teal-950/40 dark:file:text-teal-300 dark:hover:file:bg-teal-900/50"
                    />
                    {isParsingResume && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Extracting resume skills &amp; running AI match...
                      </div>
                    )}
                    {candidateSkills.length > 0 && !isParsingResume && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {candidateSkills.slice(0, 5).map((s, idx) => (
                          <span
                            key={idx}
                            className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                          >
                            {s}
                          </span>
                        ))}
                        {candidateSkills.length > 5 && (
                          <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            +{candidateSkills.length - 5} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Candidate Full Name
                    </label>
                    <Input
                      required
                      placeholder="Jane Doe"
                      value={formData.candidateName}
                      onChange={(e) =>
                        setFormData({ ...formData, candidateName: e.target.value })
                      }
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Candidate Email
                    </label>
                    <Input
                      required
                      type="email"
                      placeholder="jane@example.com"
                      value={formData.candidateEmail}
                      onChange={(e) =>
                        setFormData({ ...formData, candidateEmail: e.target.value })
                      }
                    />
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      We&apos;ll send a secure 7-day consent verification link here.
                    </p>
                  </div>

                  {/* Preflight AI Match Card */}
                  {preflightResult ? (
                    <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/50 p-4 dark:border-purple-800 dark:bg-purple-950/30">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-xs font-bold text-purple-950 dark:text-purple-100">
                          <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                          AI Match Score: {preflightResult.matchScore}%
                        </span>
                        <span className="rounded border border-purple-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-purple-700 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300">
                          {preflightResult.verdict.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {preflightResult.aiSummary}
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRunPreflightCheck}
                      disabled={preflightLoading}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/50 px-3 py-2 text-xs font-semibold text-purple-700 transition-colors hover:bg-purple-100/70 dark:border-purple-800 dark:bg-purple-950/30 dark:text-purple-300 dark:hover:bg-purple-900/50"
                    >
                      {preflightLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                      )}
                      Check AI Fit Before Submitting
                    </button>
                  )}

                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Phone Number{" "}
                      <span className="font-normal text-slate-400 dark:text-slate-500">
                        (Optional)
                      </span>
                    </label>
                    <Input
                      placeholder="+91 98765 43210"
                      value={formData.candidatePhone}
                      onChange={(e) =>
                        setFormData({ ...formData, candidatePhone: e.target.value })
                      }
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Talent Scout Pitch Note{" "}
                      <span className="font-normal text-slate-400 dark:text-slate-500">
                        (Optional)
                      </span>
                    </label>
                    <textarea
                      className="flex min-h-[75px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-2xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      placeholder="Why is this candidate an exceptional fit for this mandate?..."
                      value={formData.recruiterNote}
                      onChange={(e) =>
                        setFormData({ ...formData, recruiterNote: e.target.value })
                      }
                    />
                  </div>

                  {submitError && (
                    <div className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-600 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400">
                      {submitError}
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={submitting}
                    className="mt-4 w-full bg-emerald-700 font-semibold text-white hover:bg-emerald-800"
                  >
                    {submitting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <UserPlus className="mr-2 h-4 w-4" />
                    )}
                    {submitting ? "Submitting..." : "Send 7-day consent link & refer →"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {/* Recruiter Self-Apply Modal */}
      {isSelfApplyModalOpen && (
        <Dialog
          aria-labelledby="self-apply-title"
          onClose={() => setIsSelfApplyModalOpen(false)}
          className="bg-black/60 animate-in fade-in duration-150"
        >
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-teal-700 p-1.5 text-white">
                  <Briefcase className="h-4 w-4" />
                </div>
                <div>
                  <h3 id="self-apply-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Apply for Myself
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">For {mandate.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSelfApplyModalOpen(false)}
                className="cursor-pointer p-1 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {selfApplySuccess ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h4 className="mb-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                    Application Submitted!
                  </h4>
                  <p className="mb-5 max-w-sm text-center text-sm text-slate-500 dark:text-slate-400">
                    Your application has been received by {mandate.organization.name}. You can track
                    interview progress and updates in My Applications.
                  </p>
                  <div className="flex items-center gap-3">
                    <Button
                      onClick={() => router.push("/recruiter/applications")}
                      className="cursor-pointer bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      View in My Applications &rarr;
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setIsSelfApplyModalOpen(false)}
                      className="cursor-pointer text-xs font-semibold"
                    >
                      Done
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSelfApplySubmit} className="space-y-4">
                  <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                        My Resume
                      </span>
                      {myProfileCandidate?.resumeUrl && (
                        <span className="flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400">
                          <Check className="h-3 w-3" /> Attached from Profile
                        </span>
                      )}
                    </div>

                    <div className="rounded-lg border border-dashed border-slate-300 bg-white p-3 text-center transition-colors hover:border-teal-400 dark:border-slate-700 dark:bg-slate-900">
                      <input
                        type="file"
                        id="self-apply-resume-upload"
                        accept={RESUME_FILE_ACCEPT}
                        onChange={handleSelfResumeUpload}
                        disabled={isParsingSelfResume}
                        className="hidden"
                      />
                      <label
                        htmlFor="self-apply-resume-upload"
                        className="flex cursor-pointer flex-col items-center justify-center gap-1"
                      >
                        {isParsingSelfResume ? (
                          <div className="flex items-center gap-1.5 py-1 text-xs font-medium text-teal-600 dark:text-teal-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Extracting resume text &amp; calculating AI fit...
                          </div>
                        ) : (
                          <>
                            <Upload className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              {myProfileCandidate?.resumeUrl
                                ? "Click to upload a different resume (PDF or DOCX)"
                                : "Upload your resume (PDF or DOCX) for this application"}
                            </span>
                          </>
                        )}
                      </label>
                    </div>

                    {myCandidateSkills.length > 0 && !isParsingSelfResume && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {myCandidateSkills.slice(0, 6).map((skill, idx) => (
                          <span
                            key={idx}
                            className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                          >
                            {skill}
                          </span>
                        ))}
                        {myCandidateSkills.length > 6 && (
                          <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            +{myCandidateSkills.length - 6} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {selfPreflightLoading && (
                    <div className="flex items-center gap-2 rounded-xl border border-purple-200 bg-purple-50/40 px-4 py-3 text-xs text-purple-700 dark:border-purple-800 dark:bg-purple-950/30 dark:text-purple-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Evaluating AI match for your profile...
                    </div>
                  )}

                  {selfPreflightResult && (
                    <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/50 p-4 dark:border-purple-800 dark:bg-purple-950/30">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-xs font-bold text-purple-950 dark:text-purple-100">
                          <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                          AI Match Fit: {selfPreflightResult.matchScore}%
                        </span>
                        <span className="rounded border border-purple-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-purple-700 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300">
                          {selfPreflightResult.verdict.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {selfPreflightResult.aiSummary}
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Cover Note to Hiring Manager{" "}
                      <span className="font-normal text-slate-400 dark:text-slate-500">
                        (Optional)
                      </span>
                    </label>
                    <textarea
                      className="flex min-h-[90px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-2xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      placeholder="Highlight your engineering/professional experience, availability, or reason for applying..."
                      value={selfApplyCoverLetter}
                      onChange={(e) => setSelfApplyCoverLetter(e.target.value)}
                    />
                  </div>

                  {selfApplyError && (
                    <div className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-600 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400">
                      {selfApplyError}
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={selfApplySubmitting || isParsingSelfResume}
                    className="mt-2 w-full cursor-pointer bg-emerald-700 font-semibold text-white hover:bg-emerald-800"
                  >
                    {selfApplySubmitting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="mr-2 h-4 w-4" />
                    )}
                    {selfApplySubmitting ? "Submitting Application..." : "Submit My Application"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
