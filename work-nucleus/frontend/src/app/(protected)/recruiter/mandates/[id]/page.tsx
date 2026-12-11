"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  getMandate,
  joinMandate,
  leaveMandate,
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
import { formatRequiredExperience } from "@/lib/mandate-utils";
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
  Zap,
  Clock,
  FileText,
  Send,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";

async function extractTextFromPDF(file: File): Promise<string> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    let lastY: number | null = null;
    let pageText = "";
    for (const item of (textContent.items as any[])) {
      if (!item.str && !item.hasEOL) continue;
      if (lastY !== null && Math.abs(item.transform[5] - lastY) > 5) {
        pageText += "\n";
      } else if (pageText && !pageText.endsWith(" ") && !pageText.endsWith("\n") && item.str) {
        pageText += " ";
      }
      pageText += item.str;
      if (item.hasEOL) {
        pageText += "\n";
      }
      lastY = item.transform[5];
    }
    text += pageText + "\n\n";

    // Extract hidden hyperlinks from the PDF (e.g., behind text like "LinkedIn", "GitHub", "LeetCode")
    try {
      const annotations = await page.getAnnotations();
      const links = annotations
        .filter((anno: any) => anno.subtype === "Link" && (anno.url || anno.unsafeUrl))
        .map((anno: any) => anno.url || anno.unsafeUrl)
        .filter(Boolean)
        .join(" ");
      if (links) {
        text += "\n[Links / Social Profiles in PDF: " + links + "]\n";
      }
    } catch (e) {
      console.warn("Failed to parse annotations", e);
    }
  }
  return text.trim();
}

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

        // 1. Fetch mandate data and render the job card instantly (< 100ms)
        const data = await getMandate(accessToken, id);
        if (isMounted) {
          setMandate({ ...data, isJoined: data.isJoined ?? false });
          setLoading(false);
        }

        // 2. Load AI matched talent pool non-blockingly in the background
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

        // 3. Load recruiter's own candidate profile & direct application state if available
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
    setIsParsingResume(true);
    setResumeFileName(file.name);
    setReferralResumeFile(file);
    setReferralResumeUrl(null);

    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      // Upload PDF to S3 in parallel with client-side text extraction
      const [uploadedResult, textResult] = await Promise.allSettled([
        uploadReferralResume(accessToken, file),
        extractTextFromPDF(file).then((text) => parseResumeText(accessToken, text)),
      ]);

      if (uploadedResult.status === "fulfilled" && uploadedResult.value?.resumeUrl) {
        setReferralResumeUrl(uploadedResult.value.resumeUrl);
      } else if (uploadedResult.status === "rejected") {
        toast.warning(
          uploadedResult.reason?.message ||
            "Resume PDF could not be stored yet — will retry on submit.",
        );
      }

      const parsedData =
        textResult.status === "fulfilled" ? textResult.value : null;

      if (parsedData) {
        setFormData((prev) => ({
          ...prev,
          candidateName: parsedData.name || prev.candidateName,
          candidateEmail: parsedData.email || prev.candidateEmail,
          candidatePhone: parsedData.phone || prev.candidatePhone,
        }));
        const skills = parsedData.skills || [];
        const exp = parsedData.experienceYears !== undefined && parsedData.experienceYears !== null
          ? Number(parsedData.experienceYears)
          : undefined;
        setCandidateSkills(skills);
        setCandidateExperience(exp);
        setCandidateHeadline(parsedData.headline || parsedData.currentDesignation || "");

        toast.success(`Resume uploaded & parsed! Found ${skills.length} skills.`);

        // Auto-evaluate match against this mandate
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
        toast.success("Resume PDF uploaded and attached.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error("Failed to parse resume PDF. You can still enter details manually.");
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

      const text = await extractTextFromPDF(file);
      const parsedData = await parseResumeText(accessToken, text);

      if (parsedData) {
        const skills = parsedData.skills || [];
        setMyCandidateSkills(skills);
        await upsertCandidateProfile(accessToken, {
          name: parsedData.name || "Me",
          phone: parsedData.phone || undefined,
          currentDesignation: parsedData.currentDesignation || undefined,
          currentCompany: parsedData.currentCompany || undefined,
          experienceYears: parsedData.experienceYears
            ? Number(parsedData.experienceYears)
            : undefined,
          skills: skills.map((s: any) => (typeof s === "string" ? s : s?.name || "")).filter(Boolean),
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
          experienceYears: parsedData.experienceYears
            ? Number(parsedData.experienceYears)
            : undefined,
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
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
      </div>
    );
  }

  if (!mandate) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center shadow-xs space-y-4">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <Briefcase className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Mandate Not Found</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            This job mandate may have been closed, removed, or is not available to your account.
          </p>
          <Button
            onClick={() => router.push("/recruiter/discover")}
            className="bg-emerald-700 hover:bg-emerald-800 text-white"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Discover Mandates
          </Button>
        </div>
      </div>
    );
  }

  const isDeadlinePassed = mandate.applicationDeadline
    ? new Date(mandate.applicationDeadline).getTime() < Date.now()
    : false;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 relative pb-16">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-6 py-6">
          <button
            onClick={() => router.back()}
            className="text-slate-400 dark:text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors mb-4 flex items-center gap-1 text-sm font-medium"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Discover
          </button>

          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-sm text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
                  <Building2 className="h-4 w-4" /> {mandate.organization.name}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mb-3">{mandate.title}</h1>
              <div className="flex flex-wrap items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
                {mandate.location && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-4 w-4" />
                    {mandate.location}
                  </span>
                )}
                {mandate.workModel && (
                  <span className="flex items-center gap-1.5">
                    <Briefcase className="h-4 w-4" />
                    {mandate.workModel}
                  </span>
                )}
                {formatRequiredExperience(mandate.requiredExperience) && (
                  <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                    <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    {formatRequiredExperience(mandate.requiredExperience)}
                  </span>
                )}
                <MandateStatusBadge status={mandate.status} isDeadlinePassed={isDeadlinePassed} />
                {mandate.applicationDeadline && (
                  <span className={isDeadlinePassed ? "text-red-600 dark:text-red-400 font-medium" : "text-amber-700 dark:text-amber-400 font-medium"}>
                    · Deadline: {new Date(mandate.applicationDeadline).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}
                    {isDeadlinePassed ? " (Expired)" : ""}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col items-end gap-3">
              {mandate.referralRewardAmount && (
                <RewardBadge
                  amount={mandate.referralRewardAmount}
                  rewardType={mandate.referralRewardType}
                  currency={mandate.currency}
                  compensationMin={mandate.compensationMin}
                  compensationMax={mandate.compensationMax}
                />
              )}
              <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto">
                <ShareMandateButton
                  variant="outline"
                  label="Share"
                  shareContext="recruiter"
                  mandate={mandate}
                  className="h-11 px-4"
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
                  size="lg"
                  className={
                    isAlreadyApplied
                      ? "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-semibold gap-2 w-full sm:w-auto cursor-default"
                      : "border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 hover:border-teal-300 font-semibold shadow-xs gap-2 w-full sm:w-auto cursor-pointer"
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
                    className={`h-4 w-4 ${isAlreadyApplied ? "text-slate-400 dark:text-slate-500" : "text-teal-600 dark:text-teal-400"}`}
                  />
                  {isAlreadyApplied ? "Applied" : "Apply for Myself"}
                </Button>
                <Button
                  disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                  onClick={() => {
                    setPreflightResult(null);
                    setIsModalOpen(true);
                  }}
                  size="lg"
                  className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white shadow-md gap-2 w-full sm:w-auto font-semibold cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" />
                  {isDeadlinePassed ? "Deadline Passed" : mandate.status !== "ACTIVE" ? "Mandate Closed" : "Refer a Candidate"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-8 grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="md:col-span-2 space-y-6">
          {/* Job Description */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-2xs">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-lg mb-4">Job Description</h3>
            <div className="prose prose-sm max-w-none text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed">
              {mandate.description}
            </div>
          </div>

          {/* ── AI Talent Pool Matcher Section ──────────────────────── */}
          <div className="bg-gradient-to-br from-purple-50/50 dark:from-purple-950/30 via-white dark:via-slate-900 to-slate-50 dark:to-slate-900 rounded-xl border border-purple-200/80 dark:border-purple-900/60 p-6 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-purple-600 text-white shadow-2xs">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
                    AI Talent Matcher for this Mandate
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Candidates from your talent network evaluated by QuestEdge AI
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">
                {talentMatches.length} Found
              </span>
            </div>

            {talentLoading ? (
              <div className="py-8 text-center flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-purple-600 dark:text-purple-400" />
                <span>Evaluating talent network against mandate requirements...</span>
              </div>
            ) : talentMatches.length === 0 ? (
              <div className="p-6 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800 text-center">
                <Users className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No candidates in your network yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1 mb-3">
                  As you refer candidates and build your talent pool, QuestEdge AI will automatically surface top matches here.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                  onClick={() => setIsModalOpen(true)}
                  className="text-xs text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5 mr-1" />
                  {isDeadlinePassed ? "Deadline Passed" : mandate.status !== "ACTIVE" ? "Mandate Closed" : "Refer Candidate Directly"}
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {talentMatches.map((item) => (
                  <div
                    key={item.candidate.id}
                    className="p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs hover:border-emerald-300 hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">{item.candidate.name}</h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                            {item.candidate.headline || item.candidate.currentDesignation || "Talent Pool Member"}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-black border ${
                            item.match.matchScore >= 80
                              ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                              : item.match.matchScore >= 65
                              ? "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800"
                              : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                          }`}
                        >
                          <Sparkles className="h-3 w-3" />
                          {item.match.matchScore}%
                        </span>
                      </div>

                      {/* Skill tags */}
                      <div className="flex flex-wrap gap-1">
                        {item.match.matchedSkills.slice(0, 3).map((skill) => (
                          <span
                            key={skill}
                            className="text-[10px] font-medium px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 mt-3 flex items-center justify-between">
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {item.candidate.experienceYears ? `${item.candidate.experienceYears} yrs exp` : "Experienced"}
                      </span>
                      <Button
                        size="sm"
                        disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                        onClick={() => handleQuickRefer(item)}
                        className="h-7 text-xs bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-medium"
                      >
                        {isDeadlinePassed ? "Deadline Passed" : mandate.status !== "ACTIVE" ? "Closed" : "Refer Candidate"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-2xs">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-4">Requirements</h3>
            {formatRequiredExperience(mandate.requiredExperience) && (
              <div className="mb-4">
                <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                  Required Experience
                </span>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {formatRequiredExperience(mandate.requiredExperience)}
                </p>
              </div>
            )}
            {mandate.educationRequirement && (
              <div className="mb-4">
                <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                  Education / Minimum Qualification
                </span>
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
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
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-2xs">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-4">Team & Reporting</h3>
              {mandate.hiringManagerName && (
                <div className="mb-4">
                  <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                    Reports To
                  </span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">{mandate.hiringManagerName}</div>
                  {mandate.hiringManagerTitle && (
                    <div className="text-sm text-slate-500 dark:text-slate-400">{mandate.hiringManagerTitle}</div>
                  )}
                </div>
              )}
              {mandate.teamDescription && (
                <div>
                  <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                    About the Team
                  </span>
                  <div className="text-sm text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{mandate.teamDescription}</div>
                </div>
              )}
            </div>
          )}

          <div className="bg-slate-100/70 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center shadow-2xs space-y-3">
            <div>
              <h3 className="font-semibold text-slate-800 dark:text-slate-200 mb-1">Mandate Actions</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Submit candidate referrals from your network, or apply for this role yourself.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                onClick={() => {
                  setPreflightResult(null);
                  setIsModalOpen(true);
                }}
                disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
              >
                <UserPlus className="h-4 w-4 mr-2" />
                Submit Candidate Referral
              </Button>
              {mandate.acceptsDirectApply && (
                <Button
                  onClick={handleOpenSelfApply}
                  disabled={mandate.status !== "ACTIVE" || isDeadlinePassed}
                  variant="outline"
                  className="w-full bg-white dark:bg-slate-900 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/60 font-semibold cursor-pointer"
                >
                  <Briefcase className="h-4 w-4 mr-2 text-teal-600 dark:text-teal-400" />
                  Apply for Myself
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Referral Submission Modal with AI Pre-flight Checker */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-800 flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-teal-700 text-white">
                  <UserPlus className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">Refer a Candidate</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">For {mandate.title}</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {submitSuccess ? (
                <div className="py-8 text-center flex flex-col items-center">
                  <div className="h-16 w-16 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mb-4">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1">Referral Submitted!</h4>
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center">
                    An email has been dispatched to the candidate for consent. Your {mandate.ownershipPeriodDays}-day ownership lock is now active.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleReferralSubmit} className="space-y-4">
                  {/* Quick Resume Upload */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Upload className="h-3.5 w-3.5 text-teal-700 dark:text-teal-300" />
                        Attach Candidate Resume (PDF)
                      </label>
                      {resumeFileName && (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Auto-filled
                        </span>
                      )}
                    </div>
                    <input
                      type="file"
                      accept=".pdf"
                      onChange={handleResumeUpload}
                      disabled={isParsingResume}
                      className="block w-full text-xs text-slate-500 dark:text-slate-400 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-teal-50 dark:file:bg-teal-950/40 file:text-teal-800 dark:file:text-teal-300 hover:file:bg-teal-100 dark:hover:file:bg-teal-900/50 cursor-pointer disabled:opacity-50"
                    />
                    {isParsingResume && (
                      <div className="flex items-center gap-1.5 mt-2 text-xs text-teal-700 dark:text-teal-300 font-medium">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Extracting resume skills & running AI match...
                      </div>
                    )}
                    {candidateSkills.length > 0 && !isParsingResume && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {candidateSkills.slice(0, 5).map((s, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 px-1.5 py-0.5 rounded font-medium"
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
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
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
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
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
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">We'll send the secure consent link here.</p>
                  </div>

                  {/* Preflight AI Match Card */}
                  {preflightResult ? (
                    <div className="p-4 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-purple-950 dark:text-purple-100 flex items-center gap-1">
                          <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                          AI Match Score: {preflightResult.matchScore}%
                        </span>
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                          {preflightResult.verdict.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{preflightResult.aiSummary}</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRunPreflightCheck}
                      disabled={preflightLoading}
                      className="w-full py-2 px-3 rounded-lg border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/30 hover:bg-purple-100/70 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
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
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Phone Number <span className="text-slate-400 dark:text-slate-500 font-normal">(Optional)</span>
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
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Talent Scout Pitch Note <span className="text-slate-400 dark:text-slate-500 font-normal">(Optional)</span>
                    </label>
                    <textarea
                      className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-2xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 min-h-[75px]"
                      placeholder="Why is this candidate an exceptional fit for this mandate?..."
                      value={formData.recruiterNote}
                      onChange={(e) =>
                        setFormData({ ...formData, recruiterNote: e.target.value })
                      }
                    />
                  </div>

                  {submitError && (
                    <div className="p-3 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-sm rounded-lg border border-red-100 dark:border-red-900/60">
                      {submitError}
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={submitting}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white mt-4 font-semibold"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : (
                      <UserPlus className="h-4 w-4 mr-2" />
                    )}
                    {submitting ? "Submitting..." : "Send Consent Request"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Recruiter Self-Apply Modal ──────────────────────────────── */}
      {isSelfApplyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-800 flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-teal-700 text-white">
                  <Briefcase className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">Apply for Myself</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">For {mandate.title}</p>
                </div>
              </div>
              <button
                onClick={() => setIsSelfApplyModalOpen(false)}
                className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 p-1 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {selfApplySuccess ? (
                <div className="py-8 text-center flex flex-col items-center">
                  <div className="h-16 w-16 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mb-4">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1">Application Submitted!</h4>
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center max-w-sm mb-5">
                    Your application has been received by {mandate.organization.name}. You can track interview progress and updates in My Applications.
                  </p>
                  <div className="flex items-center gap-3">
                    <Button
                      onClick={() => router.push("/recruiter/applications")}
                      className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      View in My Applications &rarr;
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setIsSelfApplyModalOpen(false)}
                      className="text-xs font-semibold cursor-pointer"
                    >
                      Done
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSelfApplySubmit} className="space-y-4">
                  {/* Resume status or upload */}
                  <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                        My Resume
                      </span>
                      {myProfileCandidate?.resumeUrl && (
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                          <Check className="h-3 w-3" /> Attached from Profile
                        </span>
                      )}
                    </div>

                    <div className="border border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-400 rounded-lg p-3 bg-white dark:bg-slate-900 text-center transition-colors">
                      <input
                        type="file"
                        id="self-apply-resume-upload"
                        accept=".pdf"
                        onChange={handleSelfResumeUpload}
                        disabled={isParsingSelfResume}
                        className="hidden"
                      />
                      <label
                        htmlFor="self-apply-resume-upload"
                        className="cursor-pointer flex flex-col items-center justify-center gap-1"
                      >
                        {isParsingSelfResume ? (
                          <div className="flex items-center gap-1.5 text-xs text-teal-600 dark:text-teal-400 font-medium py-1">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Extracting resume text & calculating AI fit...
                          </div>
                        ) : (
                          <>
                            <Upload className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              {myProfileCandidate?.resumeUrl
                                ? "Click to upload a different resume PDF"
                                : "Upload your resume PDF for this application"}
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
                            className="text-[10px] bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 px-1.5 py-0.5 rounded font-medium"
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

                  {/* AI Preflight Match Score for recruiter self-apply */}
                  {selfPreflightResult && (
                    <div className="p-4 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-purple-950 dark:text-purple-100 flex items-center gap-1">
                          <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                          AI Match Fit: {selfPreflightResult.matchScore}%
                        </span>
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                          {selfPreflightResult.verdict.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {selfPreflightResult.aiSummary}
                      </p>
                    </div>
                  )}

                  {/* Note / Cover Letter */}
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Cover Note to Hiring Manager <span className="text-slate-400 dark:text-slate-500 font-normal">(Optional)</span>
                    </label>
                    <textarea
                      className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-2xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 min-h-[90px]"
                      placeholder="Highlight your engineering/professional experience, availability, or reason for applying..."
                      value={selfApplyCoverLetter}
                      onChange={(e) => setSelfApplyCoverLetter(e.target.value)}
                    />
                  </div>

                  {selfApplyError && (
                    <div className="p-3 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-sm rounded-lg border border-red-100 dark:border-red-900/60">
                      {selfApplyError}
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={selfApplySubmitting || isParsingSelfResume}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white mt-2 font-semibold cursor-pointer"
                  >
                    {selfApplySubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : (
                      <Send className="h-4 w-4 mr-2" />
                    )}
                    {selfApplySubmitting ? "Submitting Application..." : "Submit My Application"}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
