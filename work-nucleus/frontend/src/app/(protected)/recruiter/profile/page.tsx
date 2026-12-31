"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  getRecruiterProfile,
  createRecruiterProfile,
  updateRecruiterProfile,
  getCandidateProfile,
  upsertCandidateProfile,
  analyzeRecruiterResume,
  type ScoutResumeEvaluation,
} from "@/lib/marketplace-api";
import {
  extractResumeText,
  isSupportedResumeFile,
  MAX_RESUME_BYTES,
  RESUME_FILE_ACCEPT,
} from "@/lib/pdf-extract";
import { apiClient } from "@/lib/api";
import { useProfile } from "@/hooks/use-profile";
import {
  User,
  Briefcase,
  Link as LinkIcon,
  Check,
  Loader,
  Save,
  FileText,
  UploadCloud,
  Sparkles,
  ExternalLink,
  X,
  ShieldCheck,
} from "lucide-react";
import { toast } from "@/components/ui/toaster";
import { SkillComboboxInput } from "@/components/ui/skill-combobox-input";

const SPECIALIZATION_OPTIONS = [
  "Software Engineering",
  "Product Management",
  "Data Science & Analytics",
  "Design (UX/UI)",
  "Sales & Business Development",
  "Marketing",
  "Finance & Accounting",
  "Operations",
  "HR & Talent",
  "Legal & Compliance",
];

function mapNichesToProfileOptions(suggested: string[]): string[] {
  const aliasMap: Record<string, string> = {
    "ai & data science": "Data Science & Analytics",
    "sales & growth": "Sales & Business Development",
    "executive search": "HR & Talent",
    "cloud & devops": "Software Engineering",
    "fintech & web3": "Finance & Accounting",
  };
  const valid = new Map<string, string>(
    SPECIALIZATION_OPTIONS.map((item) => [item.toLowerCase(), item]),
  );
  const picked: string[] = [];
  for (const raw of suggested) {
    if (typeof raw !== "string") continue;
    const lower = raw.trim().toLowerCase();
    const mapped = valid.get(lower) || aliasMap[lower];
    if (mapped && !picked.includes(mapped)) {
      picked.push(mapped);
    }
  }
  return picked;
}

export default function RecruiterProfilePage() {
  const { refreshProfile } = useProfile();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isNew, setIsNew] = useState(false);

  const [form, setForm] = useState({
    name: "",
    phone: "",
    headline: "",
    bio: "",
    experienceYears: "",
    linkedinUrl: "",
    portfolioUrl: "",
    specializations: [] as string[],
  });
  const [isVerified, setIsVerified] = useState(false);
  const [scoutEval, setScoutEval] = useState<ScoutResumeEvaluation | null>(null);

  // Candidate / Resume Profile state for self-application
  const [resumeUrl, setResumeUrl] = useState<string | null>(null);
  const [pendingResumeFile, setPendingResumeFile] = useState<File | null>(null);
  const [candidateSkills, setCandidateSkills] = useState<string[]>([]);
  const [currentDesignation, setCurrentDesignation] = useState("");
  const [isUploadingResume, setIsUploadingResume] = useState(false);
  const [isDraggingResume, setIsDraggingResume] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();

        // 1. Load recruiter profile
        try {
          const profile = await getRecruiterProfile(accessToken);
          setForm({
            name: profile.name || "",
            phone: profile.phone || "",
            headline: profile.headline || "",
            bio: profile.bio || "",
            experienceYears: profile.experienceYears?.toString() || "",
            linkedinUrl: profile.linkedinUrl || "",
            portfolioUrl: profile.portfolioUrl || "",
            specializations: profile.specializations || [],
          });
          setIsVerified(profile.isVerified || false);
          if (profile.resumeUrl) {
            setResumeUrl(profile.resumeUrl);
          }
          if (profile.aiResumeEval) {
            setScoutEval(profile.aiResumeEval);
          }
        } catch {
          setIsNew(true);
        }

        // 2. Load linked candidate profile (resume & skills)
        try {
          const cand = await getCandidateProfile(accessToken);
          if (cand) {
            if (cand.resumeUrl) {
              setResumeUrl((prev) => prev || cand.resumeUrl);
            }
            setCandidateSkills(
              Array.isArray(cand.skills)
                ? (cand.skills as any[]).map((s) => (typeof s === "string" ? s : s.name || ""))
                : []
            );
            setCurrentDesignation(cand.currentDesignation || "");
          }
        } catch {
          // No candidate profile yet - will be auto-provisioned upon resume upload or apply
        }
      } catch (err) {
        console.error("Failed to load recruiter profiles:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const toggleSpecialization = (s: string) => {
    setForm((f) => ({
      ...f,
      specializations: f.specializations.includes(s)
        ? f.specializations.filter((x) => x !== s)
        : [...f.specializations, s],
    }));
  };

  const uploadScoutResumeFile = async (accessToken: string, file: File) => {
    const formData = new FormData();
    formData.append("resume", file);
    try {
      return await apiClient<{ resumeUrl: string }>(
        "/api/v1/recruiter/profile/upload-resume",
        {
          method: "POST",
          token: accessToken,
          body: formData,
        },
      );
    } catch (err: any) {
      const msg = String(err?.message || "").toLowerCase();
      if (err?.status === 404 && !msg.includes("profile not found")) {
        const fallbackForm = new FormData();
        fallbackForm.append("resume", file);
        return await apiClient<{ resumeUrl: string }>(
          "/api/v1/candidate/profile/upload-resume",
          {
            method: "POST",
            token: accessToken,
            body: fallbackForm,
          },
        );
      }
      throw err;
    }
  };

  const processResumeFile = async (file: File) => {
    if (!isSupportedResumeFile(file)) {
      toast.error("Please upload a PDF or DOCX resume (.pdf, .docx).");
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      toast.error("Resume exceeds 10 MB limit.");
      return;
    }

    try {
      setIsUploadingResume(true);
      toast.info(
        isNew
          ? "Analyzing resume to pre-fill your profile..."
          : "Extracting resume & running AI profile assessment...",
      );
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      // Defer candidate/recruiter S3 upload when isNew=true so creating the RecruiterProfile
      // first is not blocked by an early CandidateProfile conflict.
      if (!isNew) {
        const uploadData = await uploadScoutResumeFile(accessToken, file);
        setResumeUrl(uploadData.resumeUrl);
        setPendingResumeFile(null);
      } else {
        setPendingResumeFile(file);
      }

      // 2. Extract text client side and analyze with QuestEdge AI
      const text = await extractResumeText(file);
      const analysis = await analyzeRecruiterResume(accessToken, text);
      const parsedData = analysis?.parsedProfile || {};
      const nextScoutEval = analysis?.scoutEvaluation || null;

      if (nextScoutEval) {
        setScoutEval(nextScoutEval);
      }

      if (parsedData && Object.keys(parsedData).length > 0) {
        const skills: string[] = parsedData.skills || [];
        setCandidateSkills(skills);
        if (parsedData.currentDesignation) {
          setCurrentDesignation(parsedData.currentDesignation);
        }

        if (!isNew) {
          // Also sync candidate profile once recruiter profile exists
          await upsertCandidateProfile(accessToken, {
            name: parsedData.name || form.name || "User",
            phone: parsedData.phone || form.phone || undefined,
            currentDesignation: parsedData.currentDesignation || undefined,
            currentCompany: parsedData.currentCompany || undefined,
            currentLocation: parsedData.currentLocation || undefined,
            experienceYears:
              parsedData.experienceYears !== undefined && parsedData.experienceYears !== null
                ? Number(parsedData.experienceYears)
                : form.experienceYears ? Number(form.experienceYears) : undefined,
            skills: skills.map((s) => (typeof s === "string" ? s : (s as any)?.name || "")).filter(Boolean),
            education: Array.isArray(parsedData.education) ? parsedData.education : [],
            certifications: Array.isArray(parsedData.certifications) ? parsedData.certifications : [],
            projects: Array.isArray(parsedData.projects) ? parsedData.projects : [],
            resumeSummary: parsedData.summary || undefined,
            headline: parsedData.headline || form.headline || undefined,
          }).catch((err) => {
            console.warn("Failed to sync candidate profile from recruiter:", err);
          });
        }

        const suggestedSpecs = nextScoutEval?.suggestedNiches
          ? mapNichesToProfileOptions(nextScoutEval.suggestedNiches)
          : [];

        // Auto-fill recruiter form fields from the parsed resume (preferring extracted resume data)
        setForm((prev) => ({
          ...prev,
          name: parsedData.name || prev.name,
          phone: parsedData.phone || prev.phone,
          headline:
            parsedData.headline ||
            (parsedData.currentDesignation
              ? `${parsedData.currentDesignation}${parsedData.currentCompany ? ` at ${parsedData.currentCompany}` : ""}`
              : prev.headline),
          bio: parsedData.summary || parsedData.bio || prev.bio,
          experienceYears:
            parsedData.experienceYears !== undefined && parsedData.experienceYears !== null
              ? String(parsedData.experienceYears)
              : prev.experienceYears,
          linkedinUrl: parsedData.linkedin || prev.linkedinUrl,
          portfolioUrl: parsedData.portfolio || parsedData.github || prev.portfolioUrl,
          specializations:
            suggestedSpecs.length > 0
              ? Array.from(new Set([...prev.specializations, ...suggestedSpecs]))
              : prev.specializations,
        }));

        toast.success(
          isNew
            ? `Resume analyzed (${skills.length} skills found)! Click "Create Profile & Continue" below to save your account.`
            : `Resume uploaded & AI-evaluated! Auto-filled profile and found ${skills.length} skills.`,
        );
      } else {
        toast.success(
          isNew
            ? 'Resume ready! Click "Create Profile & Continue" below to save your account.'
            : "Resume uploaded successfully!",
        );
      }
    } catch (err: any) {
      console.error("Resume upload error:", err);
      toast.error(err.message || "Failed to upload resume. Please try again.");
    } finally {
      setIsUploadingResume(false);
    }
  };

  const handleResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await processResumeFile(file);
  };

  const handleResumeDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingResume(false);
    if (isUploadingResume) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processResumeFile(file);
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setCandidateSkills((prev) => prev.filter((s) => s !== skillToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Name is required");
      return;
    }
    const wasNew = isNew;
    const queuedResumeFile = pendingResumeFile;
    setSaving(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const payload = {
        name: form.name.trim(),
        phone: form.phone.trim() || undefined,
        headline: form.headline.trim() || undefined,
        bio: form.bio.trim() || undefined,
        linkedinUrl: form.linkedinUrl.trim() || undefined,
        portfolioUrl: form.portfolioUrl.trim() || undefined,
        specializations:
          form.specializations.length > 0 ? form.specializations : undefined,
        experienceYears: form.experienceYears
          ? parseInt(form.experienceYears, 10)
          : undefined,
        ...(scoutEval ? { aiResumeEval: scoutEval } : {}),
      };

      if (wasNew) {
        await createRecruiterProfile(accessToken, payload);
        setIsNew(false);
      } else {
        await updateRecruiterProfile(accessToken, payload);
      }

      // Sync candidate profile skills & details once RecruiterProfile exists
      if (candidateSkills.length > 0 || currentDesignation || queuedResumeFile) {
        await upsertCandidateProfile(accessToken, {
          name: form.name.trim(),
          phone: form.phone.trim() || undefined,
          headline: form.headline.trim() || undefined,
          currentDesignation: currentDesignation || undefined,
          skills: candidateSkills.map((s) => (typeof s === "string" ? s : (s as any)?.name || "")).filter(Boolean),
          experienceYears: form.experienceYears
            ? Number(form.experienceYears)
            : undefined,
        }).catch(() => {});
      }

      if (queuedResumeFile) {
        const uploadData = await uploadScoutResumeFile(accessToken, queuedResumeFile);
        setResumeUrl(uploadData.resumeUrl);
        setPendingResumeFile(null);
      }

      toast.success(
        wasNew ? "Profile created! Welcome aboard!" : "Profile updated!"
      );
      if (wasNew) window.location.href = "/recruiter/dashboard";
      else void refreshProfile();
    } catch (err: any) {
      console.error("Save profile error:", err);
      toast.error(err.message || "Failed to save profile. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader className="h-8 w-8 animate-spin text-teal-600 dark:text-teal-400" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 sm:px-6">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 flex items-center justify-center shadow">
            <User className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              {isNew ? "Set Up Your Talent Scout Profile" : "My Profile & Resume"}
              {isVerified && (
                <span className="flex items-center gap-1 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 text-xs px-2 py-0.5 rounded-full font-medium">
                  <Check className="h-3 w-3" /> Verified
                </span>
              )}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isNew
                ? "Complete your profile to start submitting referrals, earning rewards, and applying directly."
                : "Manage your talent scout info, specializations, and candidate resume for direct applications."}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* ── Resume & Skills Card (For Direct Apply) ────────────────── */}
        <div className="bg-gradient-to-br from-teal-50/60 dark:from-teal-950/30 to-white dark:to-slate-900 rounded-xl border border-teal-200/80 dark:border-teal-800 p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-teal-950 dark:text-teal-100 uppercase tracking-wide flex items-center gap-2">
                <FileText className="h-4 w-4 text-teal-700 dark:text-teal-300" />
                My Resume & Technical Skills
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Upload your resume to apply for mandates directly and get instant AI job matching.
              </p>
            </div>
            {resumeUrl ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    window.open(
                      `/resume-viewer?myResume=true&scope=recruiter&name=${encodeURIComponent(form.name || "Scout")}`,
                      "_blank",
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/40 px-2.5 py-1 rounded-full border border-teal-200 dark:border-teal-800 transition-colors"
                >
                  <ExternalLink className="h-3 w-3" /> Preview
                </button>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
                  <Check className="h-3.5 w-3.5" /> Resume Active
                </span>
              </div>
            ) : pendingResumeFile ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 px-2.5 py-1 rounded-full border border-teal-200 dark:border-teal-800">
                <FileText className="h-3.5 w-3.5" /> Ready to upload on Save
              </span>
            ) : null}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isUploadingResume) setIsDraggingResume(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingResume(false);
            }}
            onDrop={handleResumeDrop}
            className={`border-2 border-dashed rounded-xl p-5 text-center transition-colors ${
              isDraggingResume
                ? "border-teal-600 bg-teal-50/70 dark:bg-teal-950/40"
                : "border-teal-200 dark:border-teal-800 hover:border-teal-400 bg-white/80 dark:bg-slate-900/80"
            }`}
          >
            <input
              type="file"
              id="recruiter-resume-upload"
              accept={RESUME_FILE_ACCEPT}
              className="hidden"
              onChange={handleResumeUpload}
              disabled={isUploadingResume}
            />
            <label
              htmlFor="recruiter-resume-upload"
              className="cursor-pointer flex flex-col items-center justify-center gap-2"
            >
              {isUploadingResume ? (
                <>
                  <Loader className="h-7 w-7 text-teal-700 dark:text-teal-300 animate-spin" />
                  <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                    Extracting text & parsing with AI...
                  </p>
                </>
              ) : (
                <>
                  <div className="w-10 h-10 rounded-full bg-teal-100 dark:bg-teal-900/40 flex items-center justify-center text-teal-700 dark:text-teal-300">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {resumeUrl
                        ? "Click or drag & drop a new PDF or DOCX resume to update your parsed profile"
                        : "Click or drag & drop to upload your resume (PDF or DOCX)"}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                      AI will automatically extract your technical skills, experience, and designation.
                    </p>
                  </div>
                </>
              )}
            </label>
          </div>

          {/* AI Scout Resume Assessment */}
          {scoutEval && (
            <div className="rounded-xl border border-teal-200/80 dark:border-teal-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-300" />
                  AI Resume Assessment
                </span>
                <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                  {scoutEval.readinessScore}/100 · {scoutEval.domainFocus}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {scoutEval.summary}
              </p>
              {scoutEval.strengths?.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {scoutEval.strengths.map((s) => (
                    <span
                      key={s}
                      className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Parsed Technical Skills Chips */}
          {candidateSkills.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-teal-100/60 dark:border-teal-900/60">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-teal-700 dark:text-teal-300" /> Extracted Skills ({candidateSkills.length})
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">Used for mandate match scoring</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {candidateSkills.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800 font-medium"
                  >
                    {skill}
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(skill)}
                      className="text-teal-600 dark:text-teal-400 hover:text-teal-900 dark:hover:text-teal-200 transition-colors"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>

              {/* Searchable skill selector */}
              <div className="pt-1">
                <SkillComboboxInput
                  values={candidateSkills}
                  onChange={setCandidateSkills}
                  accent="sky"
                  showChips={false}
                  compact
                  placeholder="Search catalog or add another skill (e.g. Next.js, Docker)..."
                  ariaLabel="Add technical skill"
                />
              </div>
            </div>
          )}
        </div>

        {/* Basic Info */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
            Basic Information
          </h2>

          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder="Ayush Prakash"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) =>
                  setForm((f) => ({ ...f, phone: e.target.value }))
                }
                placeholder="+91 98765 43210"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Years of Experience
              </label>
              <input
                type="number"
                min="0"
                max="50"
                value={form.experienceYears}
                onChange={(e) =>
                  setForm((f) => ({ ...f, experienceYears: e.target.value }))
                }
                placeholder="5"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Professional Headline
              </label>
              <input
                type="text"
                value={form.headline}
                onChange={(e) =>
                  setForm((f) => ({ ...f, headline: e.target.value }))
                }
                placeholder="Senior Full Stack Engineer & Technical Talent Partner"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                About / Bio
              </label>
              <textarea
                value={form.bio}
                onChange={(e) =>
                  setForm((f) => ({ ...f, bio: e.target.value }))
                }
                placeholder="Tell companies about your background, recruitment style, and engineering experience..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent min-h-[100px]"
              />
            </div>
          </div>
        </div>

        {/* Online Presence */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-4">
            Online Presence
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <LinkIcon className="h-4 w-4 text-teal-700 dark:text-teal-300" /> LinkedIn URL
              </label>
              <input
                type="url"
                value={form.linkedinUrl}
                onChange={(e) =>
                  setForm((f) => ({ ...f, linkedinUrl: e.target.value }))
                }
                placeholder="https://linkedin.com/in/your-profile"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Briefcase className="h-4 w-4 text-teal-700 dark:text-teal-300" /> Portfolio / GitHub URL
              </label>
              <input
                type="url"
                value={form.portfolioUrl}
                onChange={(e) =>
                  setForm((f) => ({ ...f, portfolioUrl: e.target.value }))
                }
                placeholder="https://github.com/your-username"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:border-transparent"
              />
            </div>
          </div>
        </div>

        {/* Specializations */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wide mb-1">
            Specializations
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Select the domains you recruit or specialize in.
          </p>
          <div className="flex flex-wrap gap-2">
            {SPECIALIZATION_OPTIONS.map((s) => {
              const active = form.specializations.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleSpecialization(s)}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
                    active
                      ? "border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-semibold"
                      : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-teal-400 hover:bg-teal-50/50 dark:hover:bg-teal-950/40"
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {s}
                </button>
              );
            })}
          </div>
          {form.specializations.length > 0 && (
            <p className="mt-3 text-xs text-teal-700 dark:text-teal-300 font-medium">
              {form.specializations.length} selected
            </p>
          )}
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={saving}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors shadow-sm cursor-pointer"
        >
          {saving ? (
            <Loader className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          {saving
            ? "Saving..."
            : isNew
            ? "Create Profile & Continue"
            : "Save Changes"}
        </button>
      </form>
    </div>
  );
}
