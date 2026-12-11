"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useUser } from "@auth0/nextjs-auth0/client";
import { motion, AnimatePresence } from "framer-motion";
import { QuestEdgeLogo } from "@/components/QuestEdgeLogo";
import { BrandLoader } from "@/components/ui/brand-loader";
import { useProfile } from "@/hooks/use-profile";
import { SkillComboboxInput } from "@/components/ui/skill-combobox-input";
import { apiClient } from "@/lib/api";
import {
  upsertCandidateProfile,
  type ScoutResumeEvaluation,
} from "@/lib/marketplace-api";
import {
  extractResumeText,
  isSupportedResumeFile,
  MAX_RESUME_BYTES,
  RESUME_FILE_ACCEPT,
} from "@/lib/pdf-extract";
import {
  Building2,
  Target,
  UserCircle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  Sparkles,
  Phone,
  Layers,
  X,
  Compass,
  Globe,
  MapPin,
  Users,
  UploadCloud,
  FileText,
  Loader2,
  ShieldCheck,
  Link2,
} from "lucide-react";
import {
  COMPANY_SIZE_OPTIONS,
  ORGANIZATION_INDUSTRY_OPTIONS,
  getSafeExternalUrl,
} from "@/lib/organization-utils";

const RECRUITER_SPECIALIZATIONS = [
  "Software Engineering",
  "Product Management",
  "AI & Data Science",
  "Cloud & DevOps",
  "FinTech & Web3",
  "Design (UX/UI)",
  "Executive Search",
  "Sales & Growth",
];

const CANDIDATE_POPULAR_SKILLS = [
  "TypeScript",
  "React",
  "Next.js",
  "Node.js",
  "Python",
  "AWS",
  "PostgreSQL",
  "Docker",
  "System Design",
  "Machine Learning",
];

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

function resolveDashboardForProfile(userType?: string): string {
  if (userType === "RECRUITER") return "/recruiter/dashboard";
  if (userType === "CANDIDATE") return "/candidate/dashboard";
  return "/dashboard";
}

function getSafeReturnTo(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed) ||
    /%0[0-9a-f]|%1[0-9a-f]|%5c/i.test(trimmed)
  ) {
    return null;
  }
  try {
    const originBase =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://questedge.local";
    const parsed = new URL(trimmed, originBase);
    if (parsed.origin !== originBase || parsed.pathname.startsWith("//")) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function mapNichesToRecruiterOptions(suggested: string[]): string[] {
  const aliasMap: Record<string, string> = {
    "data science & analytics": "AI & Data Science",
    "sales & business development": "Sales & Growth",
    "hr & talent": "Executive Search",
  };
  const valid = new Map<string, string>(
    RECRUITER_SPECIALIZATIONS.map((item) => [item.toLowerCase(), item]),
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

function mergeSkillLists(existing: string[], incoming: unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const popularMap = new Map<string, string>(
    CANDIDATE_POPULAR_SKILLS.map((s) => [s.toLowerCase(), s]),
  );
  for (const list of [existing, incoming]) {
    for (const raw of list) {
      const name = typeof raw === "string" ? raw.trim() : (raw as any)?.name?.trim?.() || "";
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(popularMap.get(key) || name);
    }
  }
  return result.slice(0, 30);
}

function OnboardingContent() {
  const { user } = useUser();
  const { profile, isLoading: profileLoading } = useProfile();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [step, setStep] = useState<
    "role" | "company-setup" | "recruiter-setup" | "candidate-setup" | "success"
  >("role");
  const [selectedRole, setSelectedRole] = useState<
    "company" | "recruiter" | "candidate" | null
  >(null);

  // Common user state
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Company Form State
  const [orgName, setOrgName] = useState("");
  const [industry, setIndustry] = useState("");
  const [companyWebsite, setCompanyWebsite] = useState("");
  const [companyLocation, setCompanyLocation] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [companyDescription, setCompanyDescription] = useState("");

  // Recruiter Form State
  const [recruiterHeadline, setRecruiterHeadline] = useState("");
  const [recruiterPhone, setRecruiterPhone] = useState("");
  const [recruiterExp, setRecruiterExp] = useState("");
  const [recruiterSpecs, setRecruiterSpecs] = useState<string[]>([]);
  const [recruiterLinkedin, setRecruiterLinkedin] = useState("");
  const [recruiterPortfolio, setRecruiterPortfolio] = useState("");
  const [recruiterBio, setRecruiterBio] = useState("");
  const [recruiterResumeFile, setRecruiterResumeFile] = useState<File | null>(null);
  const [recruiterResumeParsing, setRecruiterResumeParsing] = useState(false);
  const [recruiterResumeNotice, setRecruiterResumeNotice] = useState("");
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const [scoutEval, setScoutEval] = useState<ScoutResumeEvaluation | null>(null);
  const [recruiterCandidateSyncMeta, setRecruiterCandidateSyncMeta] = useState<{
    currentDesignation?: string;
    currentCompany?: string;
    currentLocation?: string;
    skills?: string[];
    education?: any[];
    certifications?: any[];
    projects?: any[];
    resumeSummary?: string;
    profileLinks?: Record<string, string>;
  } | null>(null);

  // Candidate Form State
  const [candidateDesignation, setCandidateDesignation] = useState("");
  const [candidateExp, setCandidateExp] = useState("");
  const [candidateLocation, setCandidateLocation] = useState("");
  const [candidateWorkModel, setCandidateWorkModel] = useState("REMOTE");
  const [candidateSkills, setCandidateSkills] = useState<string[]>([]);
  const [candidateResumeFile, setCandidateResumeFile] = useState<File | null>(null);
  const [candidateResumeParsing, setCandidateResumeParsing] = useState(false);
  const [candidateResumeNotice, setCandidateResumeNotice] = useState("");
  const [candidateParsedMeta, setCandidateParsedMeta] = useState<{
    phone?: string;
    headline?: string;
    currentCompany?: string;
    education?: any[];
    certifications?: any[];
    projects?: any[];
    profileLinks?: Record<string, string>;
    resumeSummary?: string;
  } | null>(null);

  const rawReturnTo = searchParams.get("returnTo");
  const safeReturnTo = getSafeReturnTo(rawReturnTo);

  const hasAutoAdvancedRef = useRef(false);
  const hasPrefilledNameRef = useRef(false);

  useEffect(() => {
    if (hasPrefilledNameRef.current || !user?.name) return;
    hasPrefilledNameRef.current = true;
    const rawName = user.name.trim();
    // Skip prefilling if Auth0 defaulted name to an email address (e.g. company@domain.com)
    if (rawName && !rawName.includes("@")) {
      setName((prev) => (prev ? prev : rawName));
    }
  }, [user]);

  // Redirect already-provisioned non-demo users directly to their portal instead of
  // letting them submit onboarding and hit a 409 Conflict.
  useEffect(() => {
    if (IS_MOCK || profileLoading) return;
    if (profile?.isProvisioned && !profile?.isDemoAccount) {
      router.replace(resolveDashboardForProfile(profile.userType));
    }
  }, [profile, profileLoading, router]);

  // Pre-select role card when a role is provided via URL param,
  // but keep step as "role" so every user lands on the Role Selection screen (Image 2)
  // and can choose or confirm their role before continuing setup.
  useEffect(() => {
    if (hasAutoAdvancedRef.current) return;
    const preselectedRole = searchParams.get("role");
    if (preselectedRole === "company" || preselectedRole === "recruiter" || preselectedRole === "candidate") {
      hasAutoAdvancedRef.current = true;
      setSelectedRole(preselectedRole);
    }
  }, [searchParams]);

  const handleRoleContinue = () => {
    if (!selectedRole) return;
    setError("");
    if (selectedRole === "company") {
      setStep("company-setup");
    } else if (selectedRole === "recruiter") {
      setStep("recruiter-setup");
    } else if (selectedRole === "candidate") {
      setStep("candidate-setup");
    }
  };

  const toggleRecruiterSpec = (spec: string) => {
    setRecruiterSpecs((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  const toggleCandidateSkill = (skill: string) => {
    setCandidateSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  };

  async function handleCandidateResumeSelected(file: File | undefined) {
    if (!file) return;
    if (!isSupportedResumeFile(file)) {
      setCandidateResumeNotice("Please select a PDF or DOCX resume (.pdf, .docx). You can also continue manually below.");
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      setCandidateResumeNotice("File exceeds 10 MB limit. Please upload a smaller PDF or DOCX file or fill details manually.");
      return;
    }

    setCandidateResumeFile(file);
    setCandidateResumeParsing(true);
    setCandidateResumeNotice("");
    setError("");

    try {
      const text = await extractResumeText(file);
      if (!text || text.trim().length < 20) {
        setCandidateResumeNotice("Resume saved for upload, but text looked scanned/empty — please confirm your details below.");
        return;
      }

      const res = await fetch("/api/onboarding/parse-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "candidate", text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCandidateResumeNotice(
          data?.error || "Resume attached — could not auto-fill automatically, so please review fields below.",
        );
        return;
      }

      const parsed = data?.parsedProfile || {};
      if (parsed.name) setName(parsed.name);
      if (parsed.currentDesignation) setCandidateDesignation(parsed.currentDesignation);
      if (
        parsed.experienceYears !== undefined &&
        parsed.experienceYears !== null &&
        Number.isFinite(Number(parsed.experienceYears))
      ) {
        setCandidateExp(String(parsed.experienceYears));
      }
      if (parsed.currentLocation) setCandidateLocation(parsed.currentLocation);
      if (Array.isArray(parsed.skills) && parsed.skills.length > 0) {
        setCandidateSkills((prev) => mergeSkillLists(prev, parsed.skills));
      }

      const profileLinks: Record<string, string> = {};
      if (parsed.linkedin) profileLinks.linkedin = parsed.linkedin;
      if (parsed.github) profileLinks.github = parsed.github;
      if (parsed.portfolio) profileLinks.portfolio = parsed.portfolio;

      setCandidateParsedMeta({
        phone: parsed.phone || undefined,
        headline: parsed.headline || undefined,
        currentCompany: parsed.currentCompany || undefined,
        education: Array.isArray(parsed.education) ? parsed.education : undefined,
        certifications: Array.isArray(parsed.certifications) ? parsed.certifications : undefined,
        projects: Array.isArray(parsed.projects) ? parsed.projects : undefined,
        profileLinks: Object.keys(profileLinks).length > 0 ? profileLinks : undefined,
        resumeSummary: parsed.summary || undefined,
      });
      setCandidateResumeNotice("Resume parsed — review your auto-filled profile below.");
    } catch {
      setCandidateResumeNotice("Resume attached for upload. Please verify your details below.");
    } finally {
      setCandidateResumeParsing(false);
    }
  }

  async function handleRecruiterResumeSelected(file: File | undefined) {
    if (!file) return;
    if (!isSupportedResumeFile(file)) {
      setRecruiterResumeNotice("Please select a PDF or DOCX resume (.pdf, .docx). You can also fill your details manually below.");
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      setRecruiterResumeNotice("File exceeds 10 MB limit. Please upload a smaller PDF or DOCX file or fill details manually.");
      return;
    }

    setRecruiterResumeFile(file);
    setRecruiterResumeParsing(true);
    setRecruiterResumeNotice("");
    setError("");

    try {
      const text = await extractResumeText(file);
      if (!text || text.trim().length < 20) {
        setRecruiterResumeNotice("Resume attached for upload, but text looked scanned/empty — please confirm your details below.");
        return;
      }

      const res = await fetch("/api/onboarding/parse-resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "recruiter", text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRecruiterResumeNotice(
          data?.error || "Resume attached — could not run AI auto-fill, please fill details below.",
        );
        return;
      }

      const parsed = data?.parsedProfile || {};
      const evaluation: ScoutResumeEvaluation | null = data?.scoutEvaluation || null;

      if (parsed.name) setName(parsed.name);
      if (parsed.phone) setRecruiterPhone(parsed.phone);
      if (
        parsed.experienceYears !== undefined &&
        parsed.experienceYears !== null &&
        Number.isFinite(Number(parsed.experienceYears))
      ) {
        setRecruiterExp(String(parsed.experienceYears));
      }
      if (parsed.headline) {
        setRecruiterHeadline(parsed.headline);
      } else if (parsed.currentDesignation) {
        setRecruiterHeadline(
          `${parsed.currentDesignation}${parsed.currentCompany ? ` at ${parsed.currentCompany}` : ""}`,
        );
      }
      if (parsed.summary) setRecruiterBio(parsed.summary);
      if (parsed.linkedin) setRecruiterLinkedin(parsed.linkedin);
      if (parsed.portfolio || parsed.github) {
        setRecruiterPortfolio(parsed.portfolio || parsed.github);
      }

      if (evaluation) {
        setScoutEval(evaluation);
        const mappedNiches = mapNichesToRecruiterOptions(evaluation.suggestedNiches || []);
        if (mappedNiches.length > 0) {
          setRecruiterSpecs((prev) => Array.from(new Set([...prev, ...mappedNiches])));
        }
      }

      const skills: string[] = Array.isArray(parsed.skills)
        ? parsed.skills
            .map((s: any) => (typeof s === "string" ? s.trim() : s?.name?.trim?.() || ""))
            .filter(Boolean)
        : [];
      const links: Record<string, string> = {};
      if (parsed.linkedin) links.linkedin = parsed.linkedin;
      if (parsed.github) links.github = parsed.github;
      if (parsed.portfolio) links.portfolio = parsed.portfolio;

      setRecruiterCandidateSyncMeta({
        currentDesignation: parsed.currentDesignation || undefined,
        currentCompany: parsed.currentCompany || undefined,
        currentLocation: parsed.currentLocation || undefined,
        skills,
        education: Array.isArray(parsed.education) ? parsed.education : undefined,
        certifications: Array.isArray(parsed.certifications) ? parsed.certifications : undefined,
        projects: Array.isArray(parsed.projects) ? parsed.projects : undefined,
        resumeSummary: parsed.summary || undefined,
        profileLinks: Object.keys(links).length > 0 ? links : undefined,
      });

      setRecruiterResumeNotice("Resume analyzed by AI — profile and recruiting niches updated below.");
    } catch {
      setRecruiterResumeNotice("Resume attached for upload. Please verify your details below.");
    } finally {
      setRecruiterResumeParsing(false);
    }
  }

  async function handleProvisionSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Please enter your full name.");
      return;
    }
    if (selectedRole === "company") {
      if (!orgName.trim()) {
        setError("Please enter your organization name.");
        return;
      }
      if (companyWebsite.trim() && !getSafeExternalUrl(companyWebsite)) {
        setError("Please enter a valid company website URL (e.g. https://acme.com).");
        return;
      }
    }

    setLoading(true);
    setError("");

    try {
      let payload: any = { role: selectedRole, name: trimmedName };
      let targetDashboard = "/dashboard";

      if (selectedRole === "company") {
        payload = {
          ...payload,
          orgName: orgName.trim(),
          industry: industry.trim() || undefined,
          website: companyWebsite.trim() || undefined,
          location: companyLocation.trim() || undefined,
          companySize: companySize || undefined,
          description: companyDescription.trim() || undefined,
        };
        targetDashboard =
          safeReturnTo &&
          !safeReturnTo.startsWith("/recruiter") &&
          !safeReturnTo.startsWith("/candidate")
            ? safeReturnTo
            : "/dashboard";
      } else if (selectedRole === "recruiter") {
        payload = {
          ...payload,
          headline: recruiterHeadline || undefined,
          phone: recruiterPhone || undefined,
          experienceYears: recruiterExp ? parseInt(recruiterExp, 10) : undefined,
          specializations: recruiterSpecs,
          linkedinUrl: recruiterLinkedin.trim() || undefined,
          portfolioUrl: recruiterPortfolio.trim() || undefined,
          bio: recruiterBio.trim() || undefined,
          ...(scoutEval ? { aiResumeEval: scoutEval } : {}),
        };
        targetDashboard = safeReturnTo?.startsWith("/recruiter")
          ? safeReturnTo
          : "/recruiter/dashboard";
      } else if (selectedRole === "candidate") {
        payload = {
          ...payload,
          phone: candidateParsedMeta?.phone || undefined,
          headline:
            candidateParsedMeta?.headline ||
            (candidateDesignation
              ? `${candidateDesignation}${candidateExp ? ` with ${candidateExp} yrs exp` : ""}`
              : undefined),
          currentCompany: candidateParsedMeta?.currentCompany || undefined,
          currentDesignation: candidateDesignation || undefined,
          experienceYears: candidateExp ? parseFloat(candidateExp) : undefined,
          currentLocation: candidateLocation.trim() || undefined,
          workModel: candidateWorkModel,
          skills: candidateSkills,
          ...(candidateParsedMeta?.education ? { education: candidateParsedMeta.education } : {}),
          ...(candidateParsedMeta?.certifications
            ? { certifications: candidateParsedMeta.certifications }
            : {}),
          ...(candidateParsedMeta?.projects ? { projects: candidateParsedMeta.projects } : {}),
          ...(candidateParsedMeta?.profileLinks
            ? { profileLinks: candidateParsedMeta.profileLinks }
            : {}),
          ...(candidateParsedMeta?.resumeSummary?.trim()
            ? { resumeSummary: candidateParsedMeta.resumeSummary.trim() }
            : {}),
        };
        targetDashboard = safeReturnTo?.startsWith("/candidate")
          ? safeReturnTo
          : "/candidate/dashboard";
      }

      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const msg =
          (typeof data?.error?.message === "string" && data.error.message) ||
          (typeof data?.message === "string" && data.message) ||
          (typeof data?.error === "string" && data.error) ||
          "Provisioning failed. Please try again.";
        throw new Error(msg);
      }

      // Upload queued PDF ONLY AFTER the primary role profile is provisioned cleanly.
      // Upload directly to backend API (bypasses Vercel's 4.5 MB serverless body limit).
      const uploadOnboardingResumeFile = async (
        file: File,
        target: "candidate" | "recruiter",
        accessToken?: string,
      ) => {
        const buildForm = () => {
          const fd = new FormData();
          fd.append("resume", file);
          return fd;
        };
        if (accessToken) {
          const primaryEndpoint =
            target === "recruiter"
              ? "/api/v1/recruiter/profile/upload-resume"
              : "/api/v1/candidate/profile/upload-resume";
          try {
            await apiClient(primaryEndpoint, {
              method: "POST",
              token: accessToken,
              body: buildForm(),
            });
            return;
          } catch (uploadErr: any) {
            const msg = String(uploadErr?.message || "").toLowerCase();
            if (
              target === "recruiter" &&
              uploadErr?.status === 404 &&
              !msg.includes("profile not found")
            ) {
              await apiClient("/api/v1/candidate/profile/upload-resume", {
                method: "POST",
                token: accessToken,
                body: buildForm(),
              });
              return;
            }
            throw uploadErr;
          }
        }
        if (file.size <= 4 * 1024 * 1024) {
          const proxyRes = await fetch(
            `/api/onboarding/upload-resume?target=${target}`,
            { method: "POST", body: buildForm() },
          );
          if (!proxyRes.ok) throw new Error("Upload failed");
          return;
        }
        throw new Error("Missing auth token for direct upload");
      };

      let hasUploadWarning = false;
      setUploadWarning(null);
      if (selectedRole === "candidate" && candidateResumeFile) {
        try {
          const tokenRes = await fetch("/api/auth/token").catch(() => null);
          const tokenData = tokenRes ? await tokenRes.json().catch(() => ({})) : {};
          await uploadOnboardingResumeFile(
            candidateResumeFile,
            "candidate",
            tokenData?.accessToken,
          );
        } catch {
          hasUploadWarning = true;
          setUploadWarning(
            "Profile created! Your resume could not be uploaded right now — please upload it from your Profile page.",
          );
        }
      } else if (selectedRole === "recruiter" && recruiterResumeFile) {
        try {
          const tokenRes = await fetch("/api/auth/token").catch(() => null);
          const tokenData = tokenRes ? await tokenRes.json().catch(() => ({})) : {};
          if (recruiterCandidateSyncMeta && tokenData?.accessToken) {
            await upsertCandidateProfile(tokenData.accessToken, {
              name: trimmedName,
              phone: recruiterPhone.trim() || undefined,
              headline: recruiterHeadline.trim() || undefined,
              currentDesignation: recruiterCandidateSyncMeta.currentDesignation,
              currentCompany: recruiterCandidateSyncMeta.currentCompany,
              currentLocation: recruiterCandidateSyncMeta.currentLocation,
              experienceYears: recruiterExp ? Number(recruiterExp) : undefined,
              skills: recruiterCandidateSyncMeta.skills || [],
              education: recruiterCandidateSyncMeta.education || [],
              certifications: recruiterCandidateSyncMeta.certifications || [],
              projects: recruiterCandidateSyncMeta.projects || [],
              profileLinks: recruiterCandidateSyncMeta.profileLinks || {},
              resumeSummary: recruiterCandidateSyncMeta.resumeSummary,
            }).catch(() => undefined);
          }
          await uploadOnboardingResumeFile(
            recruiterResumeFile,
            "recruiter",
            tokenData?.accessToken,
          );
        } catch {
          hasUploadWarning = true;
          setUploadWarning(
            "Profile created! Your resume could not be uploaded right now — please upload it from your Profile page.",
          );
        }
      }

      setStep("success");
      // Seamless claim refresh: Hard reload to the target role dashboard
      setTimeout(() => {
        window.location.href = targetDashboard;
      }, hasUploadWarning ? 2200 : 700);
    } catch (err: any) {
      setError(err.message || "Something went wrong.");
      setLoading(false);
    }
  }

  if (!IS_MOCK && profileLoading) {
    return <BrandLoader message="Preparing your workspace..." />;
  }

  if (!IS_MOCK && profile?.isProvisioned && !profile?.isDemoAccount) {
    return <BrandLoader message="Opening your workspace..." />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* Background Decor */}
      <div className="absolute top-0 left-0 w-full h-96 bg-gradient-to-b from-[#0E3F2B]/15 via-emerald-900/5 to-transparent -z-10" />
      <div className="absolute top-[-20%] left-[-10%] w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl -z-10" />
      <div className="absolute top-[-20%] right-[-10%] w-96 h-96 bg-teal-500/15 rounded-full blur-3xl -z-10" />

      <div className="sm:mx-auto sm:w-full sm:max-w-3xl">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-8 relative z-10"
        >
          <div className="flex justify-center mb-4">
            <QuestEdgeLogo size="lg" priority />
          </div>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            Welcome to QuestEdge
          </h2>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            {step === "role"
              ? "Let's get your account set up. How will you be using the platform?"
              : "Complete your initial workspace setup in 30 seconds."}
          </p>
        </motion.div>

        <div className="bg-white dark:bg-slate-900 py-10 px-6 shadow-2xl rounded-3xl border border-slate-100 dark:border-slate-800 sm:px-10 overflow-hidden relative">
          <AnimatePresence mode="wait">
            {/* ─── STEP 1: ROLE SELECTION ─── */}
            {step === "role" && (
              <motion.div
                key="role-selection"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
              >
                <div className="grid gap-4 sm:grid-cols-3">
                  {/* Company */}
                  <div
                    onClick={() => setSelectedRole("company")}
                    className={`relative cursor-pointer rounded-2xl border-2 p-5 transition-all ${
                      selectedRole === "company"
                        ? "border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 shadow-md ring-2 ring-emerald-700/20"
                        : "border-slate-200 dark:border-slate-800 hover:border-emerald-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    {selectedRole === "company" && (
                      <div className="absolute top-4 right-4 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                    )}
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300 mb-4">
                      <Building2 className="h-6 w-6" />
                    </div>
                    <h3 className="font-bold text-slate-900 dark:text-slate-100">Company</h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Post mandates, set bounty rewards, review screened candidates, and hire top talent.
                    </p>
                  </div>

                  {/* Recruiter */}
                  <div
                    onClick={() => setSelectedRole("recruiter")}
                    className={`relative cursor-pointer rounded-2xl border-2 p-5 transition-all ${
                      selectedRole === "recruiter"
                        ? "border-teal-600 bg-teal-50 dark:bg-teal-950/40 shadow-md ring-2 ring-teal-600/20"
                        : "border-slate-200 dark:border-slate-800 hover:border-teal-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    {selectedRole === "recruiter" && (
                      <div className="absolute top-4 right-4 text-teal-700 dark:text-teal-300">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                    )}
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 mb-4">
                      <Target className="h-6 w-6" />
                    </div>
                    <h3 className="font-bold text-slate-900 dark:text-slate-100">Talent Scouts</h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Refer candidates from your network to open mandates and earn guaranteed payout bounties.
                    </p>
                  </div>

                  {/* Candidate */}
                  <div
                    onClick={() => setSelectedRole("candidate")}
                    className={`relative cursor-pointer rounded-2xl border-2 p-5 transition-all ${
                      selectedRole === "candidate"
                        ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 shadow-md ring-2 ring-emerald-600/20"
                        : "border-slate-200 dark:border-slate-800 hover:border-emerald-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    {selectedRole === "candidate" && (
                      <div className="absolute top-4 right-4 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                    )}
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 mb-4">
                      <UserCircle className="h-6 w-6" />
                    </div>
                    <h3 className="font-bold text-slate-900 dark:text-slate-100">Candidate</h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Build your profile, consent to curated referrals, track offers, and discover top roles.
                    </p>
                  </div>
                </div>

                <div className="mt-8 flex justify-end">
                  <button
                    onClick={handleRoleContinue}
                    disabled={!selectedRole}
                    className="group flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition-all hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
                  >
                    Continue Setup
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </button>
                </div>
              </motion.div>
            )}

            {/* ─── STEP 2A: COMPANY SETUP ─── */}
            {step === "company-setup" && (
              <motion.div
                key="company-setup"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-6 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setStep("role")}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Company Workspace Setup</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">Configure your company identity to start posting mandates.</p>
                  </div>
                </div>

                <form onSubmit={handleProvisionSubmit} className="space-y-5 max-w-lg mx-auto">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Your Full Name</label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <UserCircle className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="e.g. Priya Sharma"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Organization Name</label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Building2 className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        required
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="e.g. Acme Technologies"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Industry <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                    </label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Briefcase className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <select
                        value={industry}
                        onChange={(e) => setIndustry(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                      >
                        <option value="">Select industry</option>
                        {ORGANIZATION_INDUSTRY_OPTIONS.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Company Website <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                    </label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Globe className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        value={companyWebsite}
                        maxLength={300}
                        onChange={(e) => setCompanyWebsite(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="e.g. https://acme.com"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Company Size <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                      </label>
                      <div className="mt-1 relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <Users className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                        </div>
                        <select
                          value={companySize}
                          onChange={(e) => setCompanySize(e.target.value)}
                          className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        >
                          <option value="">Select size</option>
                          {COMPANY_SIZE_OPTIONS.map((size) => (
                            <option key={size} value={size}>
                              {size}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Headquarters <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                      </label>
                      <div className="mt-1 relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <MapPin className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                        </div>
                        <input
                          value={companyLocation}
                          maxLength={160}
                          onChange={(e) => setCompanyLocation(e.target.value)}
                          className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                          placeholder="e.g. Bengaluru, India"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      About Organization <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                    </label>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={companyDescription}
                      onChange={(e) => setCompanyDescription(e.target.value)}
                      className="mt-1 block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 resize-none"
                      placeholder="Briefly describe your company, product, and culture for candidates & talent scouts..."
                    />
                  </div>

                  {error && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 p-3 border border-red-100 dark:border-red-900/60 text-sm text-red-600 dark:text-red-400">
                      {error}
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white transition-all hover:bg-emerald-800 disabled:opacity-50 shadow-md shadow-emerald-700/20"
                    >
                      {loading ? (
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      ) : (
                        "Create Company Workspace"
                      )}
                    </button>
                    <p className="text-center text-xs text-slate-500 dark:text-slate-400 mt-4">
                      By continuing, you agree to our Terms of Service and Multi-tenant Privacy Policy.
                    </p>
                  </div>
                </form>
              </motion.div>
            )}

            {/* ─── STEP 2B: RECRUITER SETUP ─── */}
            {step === "recruiter-setup" && (
              <motion.div
                key="recruiter-setup"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-6 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setStep("role")}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Talent Scout Profile Setup</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">Configure your talent scout handle to claim bounties and refer candidates.</p>
                  </div>
                </div>

                <form onSubmit={handleProvisionSubmit} className="space-y-5 max-w-lg mx-auto">
                  {/* Optional Resume-First Dropzone for Talent Scouts */}
                  <div className="rounded-2xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300">
                          {recruiterResumeParsing ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Sparkles className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              Upload Resume / CV
                            </span>
                            <span className="rounded-full bg-white/90 dark:bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                              Optional · AI Auto-Fill
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            AI extracts your background, evaluates domain fit, suggests recruiting niches, and unlocks 1-click self-apply. Or fill details manually below.
                          </p>
                        </div>
                      </div>
                      {recruiterResumeFile && (
                        <button
                          type="button"
                          onClick={() => {
                            setRecruiterResumeFile(null);
                            setScoutEval(null);
                            setRecruiterCandidateSyncMeta(null);
                            setRecruiterResumeNotice("");
                          }}
                          className="text-xs font-medium text-slate-500 hover:text-rose-600 shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        id="onboarding-recruiter-resume"
                        type="file"
                        accept={RESUME_FILE_ACCEPT}
                        disabled={recruiterResumeParsing}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          void handleRecruiterResumeSelected(file);
                        }}
                        className="sr-only"
                      />
                      <label
                        htmlFor="onboarding-recruiter-resume"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (recruiterResumeParsing) return;
                          void handleRecruiterResumeSelected(e.dataTransfer.files?.[0]);
                        }}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-teal-300 dark:border-teal-700 bg-white/90 dark:bg-slate-900/90 px-4 py-3 text-xs hover:border-teal-500 transition-colors"
                      >
                        <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 truncate">
                          {recruiterResumeFile ? (
                            <>
                              <FileText className="h-4 w-4 text-teal-700 dark:text-teal-300 shrink-0" />
                              <span className="truncate">{recruiterResumeFile.name}</span>
                            </>
                          ) : (
                            <>
                              <UploadCloud className="h-4 w-4 text-teal-700 dark:text-teal-300 shrink-0" />
                              <span>Drop PDF or DOCX resume here or click to upload</span>
                            </>
                          )}
                        </span>
                        <span className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white shrink-0">
                          {recruiterResumeParsing
                            ? "Analyzing..."
                            : recruiterResumeFile
                              ? "Replace File"
                              : "Choose PDF / DOCX"}
                        </span>
                      </label>
                    </div>

                    {recruiterResumeNotice && (
                      <p className="text-xs font-medium text-teal-800 dark:text-teal-300">
                        {recruiterResumeNotice}
                      </p>
                    )}

                    {scoutEval && (
                      <div className="rounded-xl border border-teal-200/80 dark:border-teal-800 bg-white dark:bg-slate-900 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-300" />
                            AI Scout Resume Assessment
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
                            {scoutEval.strengths.slice(0, 3).map((item) => (
                              <span
                                key={item}
                                className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Full Name</label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <UserCircle className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="e.g. Alex Morgan"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Professional Headline
                    </label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Sparkles className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        value={recruiterHeadline}
                        onChange={(e) => setRecruiterHeadline(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="e.g. Tech Talent Partner | 7+ yrs in SaaS & AI"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Experience (Years)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="50"
                        value={recruiterExp}
                        onChange={(e) => setRecruiterExp(e.target.value)}
                        className="mt-1 block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="e.g. 5"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Phone <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                      </label>
                      <div className="mt-1 relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <Phone className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                        </div>
                        <input
                          type="tel"
                          value={recruiterPhone}
                          onChange={(e) => setRecruiterPhone(e.target.value)}
                          className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                          placeholder="+1 555-0199"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      LinkedIn Profile <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                    </label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Link2 className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        type="url"
                        value={recruiterLinkedin}
                        onChange={(e) => setRecruiterLinkedin(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                        placeholder="https://linkedin.com/in/your-profile"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
                      Primary Recruiting Niches
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {RECRUITER_SPECIALIZATIONS.map((spec) => {
                        const active = recruiterSpecs.includes(spec);
                        return (
                          <button
                            type="button"
                            key={spec}
                            onClick={() => toggleRecruiterSpec(spec)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                              active
                                ? "bg-teal-700 text-white shadow-sm ring-1 ring-teal-700"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            {spec}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 p-3 border border-red-100 dark:border-red-900/60 text-sm text-red-600 dark:text-red-400">
                      {error}
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white transition-all hover:bg-emerald-800 disabled:opacity-50 shadow-md shadow-emerald-700/20"
                    >
                      {loading ? (
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      ) : (
                        "Activate Talent Scouts Workspace"
                      )}
                    </button>
                  </div>
                </form>
              </motion.div>
            )}

            {/* ─── STEP 2C: CANDIDATE SETUP ─── */}
            {step === "candidate-setup" && (
              <motion.div
                key="candidate-setup"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-6 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setStep("role")}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Candidate Quick-Start</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">Set your preferences so top talent scouts can match you to mandates.</p>
                  </div>
                </div>

                <form onSubmit={handleProvisionSubmit} className="space-y-5 max-w-lg mx-auto">
                  {/* Optional Resume-First Dropzone for Candidates */}
                  <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                          {candidateResumeParsing ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Sparkles className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              Upload Your Resume (PDF or DOCX)
                            </span>
                            <span className="rounded-full bg-white/90 dark:bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              Recommended · Optional
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            AI extracts your skills, projects, and education to auto-fill your profile and power deeper job match scoring — or skip and fill below.
                          </p>
                        </div>
                      </div>
                      {candidateResumeFile && (
                        <button
                          type="button"
                          onClick={() => {
                            setCandidateResumeFile(null);
                            setCandidateParsedMeta(null);
                            setCandidateResumeNotice("");
                          }}
                          className="text-xs font-medium text-slate-500 hover:text-rose-600 shrink-0"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        id="onboarding-candidate-resume"
                        type="file"
                        accept={RESUME_FILE_ACCEPT}
                        disabled={candidateResumeParsing}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          void handleCandidateResumeSelected(file);
                        }}
                        className="sr-only"
                      />
                      <label
                        htmlFor="onboarding-candidate-resume"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (candidateResumeParsing) return;
                          void handleCandidateResumeSelected(e.dataTransfer.files?.[0]);
                        }}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-emerald-300 dark:border-emerald-700 bg-white/90 dark:bg-slate-900/90 px-4 py-3 text-xs hover:border-emerald-500 transition-colors"
                      >
                        <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 truncate">
                          {candidateResumeFile ? (
                            <>
                              <FileText className="h-4 w-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                              <span className="truncate">{candidateResumeFile.name}</span>
                            </>
                          ) : (
                            <>
                              <UploadCloud className="h-4 w-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                              <span>Drop PDF or DOCX resume here or click to upload</span>
                            </>
                          )}
                        </span>
                        <span className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white shrink-0">
                          {candidateResumeParsing
                            ? "Parsing..."
                            : candidateResumeFile
                              ? "Replace File"
                              : "Choose PDF / DOCX"}
                        </span>
                      </label>
                    </div>

                    {candidateResumeNotice && (
                      <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                        {candidateResumeNotice}
                      </p>
                    )}

                    {candidateParsedMeta && (
                      <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                        <div className="flex flex-wrap gap-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                          {candidateParsedMeta.currentCompany && (
                            <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5">
                              Company: {candidateParsedMeta.currentCompany}
                            </span>
                          )}
                          {(candidateParsedMeta.projects?.length ?? 0) > 0 && (
                            <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5">
                              {candidateParsedMeta.projects!.length} project(s) extracted
                            </span>
                          )}
                          {(candidateParsedMeta.education?.length ?? 0) > 0 && (
                            <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5">
                              {candidateParsedMeta.education!.length} education entry(ies)
                            </span>
                          )}
                          {(candidateParsedMeta.certifications?.length ?? 0) > 0 && (
                            <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5">
                              {candidateParsedMeta.certifications!.length} certification(s)
                            </span>
                          )}
                        </div>
                        {candidateParsedMeta.resumeSummary && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                            {candidateParsedMeta.resumeSummary}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Full Name</label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <UserCircle className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        placeholder="e.g. Rohan Gupta"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Current Role / Title
                      </label>
                      <input
                        value={candidateDesignation}
                        onChange={(e) => setCandidateDesignation(e.target.value)}
                        className="mt-1 block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        placeholder="e.g. Lead Frontend Eng"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                        Experience (Years)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="50"
                        value={candidateExp}
                        onChange={(e) => setCandidateExp(e.target.value)}
                        className="mt-1 block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        placeholder="e.g. 6.5"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                      Current City / Location <span className="font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                    </label>
                    <div className="mt-1 relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <MapPin className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      </div>
                      <input
                        value={candidateLocation}
                        onChange={(e) => setCandidateLocation(e.target.value)}
                        className="block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        placeholder="e.g. Bengaluru, India"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Work Preference
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: "REMOTE", label: "Remote" },
                        { id: "HYBRID", label: "Hybrid" },
                        { id: "ONSITE", label: "On-site" },
                      ].map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          onClick={() => setCandidateWorkModel(item.id)}
                          className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                            candidateWorkModel === item.id
                              ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 shadow-sm"
                              : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Top Skills
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {CANDIDATE_POPULAR_SKILLS.map((sk) => {
                        const active = candidateSkills.includes(sk);
                        return (
                          <button
                            type="button"
                            key={sk}
                            onClick={() => toggleCandidateSkill(sk)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                              active
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            {sk}
                          </button>
                        );
                      })}
                      {candidateSkills
                        .filter((sk) => !CANDIDATE_POPULAR_SKILLS.some((p) => p.toLowerCase() === sk.toLowerCase()))
                        .map((sk) => (
                          <button
                            type="button"
                            key={sk}
                            onClick={() => toggleCandidateSkill(sk)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-600 text-white transition-all"
                          >
                            {sk}
                            <X className="h-3 w-3" />
                          </button>
                        ))}
                    </div>
                    <SkillComboboxInput
                      values={candidateSkills}
                      onChange={setCandidateSkills}
                      accent="emerald"
                      showChips={false}
                      compact
                      placeholder="Search skills or type another skill..."
                      ariaLabel="Search or add top skills"
                    />
                  </div>

                  {error && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 p-3 border border-red-100 dark:border-red-900/60 text-sm text-red-600 dark:text-red-400">
                      {error}
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition-all hover:bg-emerald-700 disabled:opacity-50 shadow-md shadow-emerald-600/20"
                    >
                      {loading ? (
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      ) : (
                        "Launch Candidate Portal"
                      )}
                    </button>
                  </div>
                </form>
              </motion.div>
            )}

            {/* ─── STEP 3: PROVISIONING SUCCESS & CLAIM REFRESH ─── */}
            {step === "success" && (
              <motion.div
                key="success"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="py-12 text-center"
              >
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 mb-4 animate-bounce">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h3 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Workspace Ready!</h3>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  Provisioning your profile and refreshing session claims...
                </p>
                {uploadWarning && (
                  <p className="mx-auto mt-3 max-w-md rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
                    {uploadWarning}
                  </p>
                )}
                <div className="mt-6 flex justify-center">
                  <div className="h-2 w-32 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-emerald-600 via-teal-600 to-forest-900 animate-pulse w-full" />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<BrandLoader message="Setting up your experience..." />}>
      <OnboardingContent />
    </Suspense>
  );
}
