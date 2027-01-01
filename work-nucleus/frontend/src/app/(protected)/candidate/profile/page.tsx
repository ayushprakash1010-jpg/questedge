"use client";

import { Fragment, useEffect, useState } from "react";
import { getCandidateProfile, upsertCandidateProfile, parseResumeText, exportCandidateData, eraseCandidateData, deleteCandidateResume } from "@/lib/marketplace-api";
import { getClientApiUrl, getDemoRole } from "@/lib/api";
import { useProfile } from "@/hooks/use-profile";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SkillComboboxInput } from "@/components/ui/skill-combobox-input";
import {
  extractResumeText,
  isSupportedResumeFile,
  MAX_RESUME_BYTES,
  RESUME_FILE_ACCEPT,
} from "@/lib/pdf-extract";
import {
  Loader2, Save, CheckCircle2, User, Briefcase, GraduationCap,
  MapPin, ChevronRight, ChevronLeft, Plus, X, ArrowRight, Sparkles,
  DollarSign, Clock, Target, UploadCloud, FileText, Download, Trash2, ShieldCheck,
  ExternalLink, Lightbulb
} from "lucide-react";

// ── Step config ───────────────────────────────────────────────────

const STEPS = [
  { id: 1, label: "Personal Info", icon: User },
  { id: 2, label: "Professional", icon: Briefcase },
  { id: 3, label: "Skills & Education", icon: GraduationCap },
  { id: 4, label: "Preferences", icon: Target },
];

type CandidateCertification = { name: string; credentialUrl: string };
type CandidateProject = {
  id: string;
  name: string;
  description: string;
  technologies: string[];
  projectUrl: string;
};

function createProjectId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `project-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function normalizeCertifications(value: unknown): CandidateCertification[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item): CandidateCertification | null => {
      if (typeof item === "string") {
        const name = item.trim();
        return name ? { name, credentialUrl: "" } : null;
      }
      if (!item || typeof item !== "object") return null;

      const record = item as Record<string, unknown>;
      const name = String(record.name ?? record.title ?? record.certification ?? "").trim();
      const credentialUrl = String(record.credentialUrl ?? record.url ?? record.credentialLink ?? "").trim();
      return name ? { name, credentialUrl } : null;
    })
    .filter((item): item is CandidateCertification => item !== null);
}

function normalizeProjects(value: unknown): CandidateProject[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item, index): CandidateProject | null => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const id = typeof record.id === "string" && record.id ? record.id : createProjectId();
      const name = String(record.name ?? record.title ?? "").trim();
      const description = String(record.description ?? record.summary ?? "").trim();
      const technologies = Array.isArray(record.technologies)
        ? record.technologies.filter((technology): technology is string => typeof technology === "string")
        : typeof record.technologies === "string"
          ? record.technologies.split(",").map((technology) => technology.trim()).filter(Boolean)
          : [];
      const projectUrl = String(record.projectUrl ?? record.url ?? record.link ?? "").trim();
      return name || description || technologies.length || projectUrl
        ? { id, name, description, technologies, projectUrl }
        : null;
    })
    .filter((item): item is CandidateProject => item !== null);
}

function mergeResumeProjects(
  existing: CandidateProject[],
  extracted: CandidateProject[],
): CandidateProject[] {
  if (extracted.length === 0) return existing;

  const merged = [...existing];
  const existingKeys = new Set(
    existing
      .map((project) => (project.name || project.description).trim().toLocaleLowerCase())
      .filter(Boolean),
  );

  for (const project of extracted) {
    const key = (project.name || project.description).trim().toLocaleLowerCase();
    if (!key || existingKeys.has(key) || merged.length >= 10) continue;
    merged.push({ ...project, id: createProjectId() });
    existingKeys.add(key);
  }

  return merged;
}

function CertificationsInput({
  values,
  onChange,
}: {
  values: CandidateCertification[];
  onChange: (values: CandidateCertification[]) => void;
}) {
  const [name, setName] = useState("");
  const [credentialUrl, setCredentialUrl] = useState("");

  const add = () => {
    const trimmedName = name.trim();
    const trimmedUrl = credentialUrl.trim();
    if (!trimmedName) return;

    const alreadyAdded = values.some(
      (item) => item.name.toLowerCase() === trimmedName.toLowerCase() && item.credentialUrl === trimmedUrl,
    );
    if (!alreadyAdded) onChange([...values, { name: trimmedName, credentialUrl: trimmedUrl }]);
    setName("");
    setCredentialUrl("");
  };

  return (
    <div className="space-y-2">
      <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">Certifications</label>
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          maxLength={150}
          placeholder="e.g. AWS Certified Developer"
          aria-label="Certification name"
          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-900"
        />
        <input
          value={credentialUrl}
          onChange={(e) => setCredentialUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          maxLength={2048}
          placeholder="Credential URL (optional)"
          aria-label="Credential URL"
          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-900"
        />
        <button
          type="button"
          onClick={add}
          disabled={!name.trim()}
          aria-label="Add certification"
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:border-emerald-300 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {values.length > 0 && (
        <div className="space-y-2 pt-1">
          {values.map((item, index) => (
            <div key={`${item.name}-${index}`} className="flex items-start justify-between gap-3 rounded-lg border border-emerald-100 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/40 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{item.name}</p>
                {item.credentialUrl && (
                  <p className="break-all text-xs text-emerald-700/80 dark:text-emerald-400/80">{item.credentialUrl}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onChange(values.filter((_, i) => i !== index))}
                aria-label={`Remove ${item.name}`}
                className="shrink-0 text-emerald-700 dark:text-emerald-400 hover:text-red-500 dark:hover:text-red-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectsEditor({
  values,
  onChange,
}: {
  values: CandidateProject[];
  onChange: (values: CandidateProject[]) => void;
}) {
  const updateProject = (index: number, changes: Partial<CandidateProject>) => {
    onChange(values.map((project, i) => i === index ? { ...project, ...changes } : project));
  };

  return (
    <section className="space-y-3" aria-labelledby="projects-heading">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="projects-heading" className="text-sm font-semibold text-slate-700 dark:text-slate-300">Projects</h3>
          <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Showcase work that demonstrates your skills.</p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...values, { id: createProjectId(), name: "", description: "", technologies: [], projectUrl: "" }])}
          disabled={values.length >= 10}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-600 dark:text-slate-400 transition-colors hover:border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-700 dark:hover:text-emerald-300 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Add Project
        </button>
      </div>

      {values.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-3 text-sm text-slate-400 dark:text-slate-500">
          No projects added yet. Projects are optional.
        </p>
      ) : (
        <div className="space-y-4">
          {values.map((project, index) => (
            <div key={project.id} className="space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Project {index + 1}</h4>
                <button
                  type="button"
                  onClick={() => onChange(values.filter((_, i) => i !== index))}
                  aria-label={`Remove project ${index + 1}`}
                  className="text-slate-400 dark:text-slate-500 transition-colors hover:text-red-500 dark:hover:text-red-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <Field label="Project Name">
                <Input
                  value={project.name}
                  onChange={(e) => updateProject(index, { name: e.target.value })}
                  maxLength={150}
                  placeholder="e.g. Smart Job Matching Platform"
                />
              </Field>
              <Field label="Short Description">
                <textarea
                  value={project.description}
                  onChange={(e) => updateProject(index, { description: e.target.value })}
                  maxLength={1000}
                  rows={3}
                  placeholder="What did you build and what problem does it solve?"
                  className="w-full resize-y rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-900 placeholder:text-slate-400"
                />
              </Field>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">Technologies Used</label>
                <SkillComboboxInput
                  values={project.technologies}
                  onChange={(technologies) => updateProject(index, { technologies })}
                  accent="emerald"
                  placeholder="Search or add technology (e.g. React, PostgreSQL, AWS)..."
                  ariaLabel="Technologies Used"
                />
              </div>
              <Field label="Project Link (optional)">
                <Input
                  value={project.projectUrl}
                  onChange={(e) => updateProject(index, { projectUrl: e.target.value })}
                  maxLength={2048}
                  placeholder="https://github.com/you/project"
                />
              </Field>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ── Helpers ───────────────────────────────────────────────────────

function TagInput({
  label, values, onChange, placeholder,
}: {
  label: string; values: string[]; onChange: (v: string[]) => void; placeholder?: string;
}) {
  const [input, setInput] = useState("");
  const add = () => {
    const trimmed = input.trim();
    if (trimmed && !values.includes(trimmed)) onChange([...values, trimmed]);
    setInput("");
  };
  return (
    <div className="space-y-2">
      <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">{label}</label>
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          placeholder={placeholder ?? `Add and press Enter`}
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-900"
        />
        <button
          type="button"
          onClick={add}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:border-emerald-300 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {values.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-full text-xs font-medium">
              {v}
              <button type="button" onClick={() => onChange(values.filter((x) => x !== v))}>
                <X className="h-3 w-3 hover:text-red-500 dark:hover:text-red-400" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">{label}</label>
      {children}
      {hint && <p className="text-xs text-slate-400 dark:text-slate-500">{hint}</p>}
    </div>
  );
}

function Input({
  value, onChange, placeholder, type = "text", className = "", maxLength,
}: {
  value: string | number; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string; type?: string; className?: string; maxLength?: number;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      maxLength={maxLength}
      className={`w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-900 placeholder:text-slate-400 ${className}`}
    />
  );
}

function Select({ value, onChange, children, className = "" }: {
  value: string; onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  children: React.ReactNode; className?: string;
}) {
  return (
    <select
      value={value}
      onChange={onChange}
      className={`w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 ${className}`}
    >
      {children}
    </select>
  );
}

// ── Main Component ────────────────────────────────────────────────

const emptyProfile = {
  name: "", phone: "", headline: "", currentCompany: "",
  currentDesignation: "", experienceYears: "", skills: [] as string[], education: [] as string[],
  certifications: [] as CandidateCertification[],
  projects: [] as CandidateProject[],
  currentLocation: "", preferredLocations: [] as string[],
  currentCtc: "", expectedCtc: "", noticePeriodDays: "",
  preferredRoles: [] as string[], preferredIndustries: [] as string[],
  workModel: "",
  profileLinks: {
    linkedin: "",
    github: "",
    portfolio: "",
    workAuthorization: "",
    relocationWillingness: "",
  },
  resumeSummary: "",
};

export default function CandidateProfilePage() {
  const { refreshProfile } = useProfile();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [profile, setProfile] = useState(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const [isParsing, setIsParsing] = useState(false);
  const [showAllSkills, setShowAllSkills] = useState(false);
  const [resumeUrl, setResumeUrl] = useState<string | null>(null);
  const [isUploadingResume, setIsUploadingResume] = useState(false);
  const [resumeUploadStatus, setResumeUploadStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [isExporting, setIsExporting] = useState(false);
  const [isErasing, setIsErasing] = useState(false);
  const [isOpeningResume, setIsOpeningResume] = useState(false);

  const handleViewMyResume = () => {
    const nameParam = encodeURIComponent(profile.name || "My");
    window.open(`/resume-viewer?myResume=true&name=${nameParam}`, "_blank");
  };

  const handleExportData = async () => {
    try {
      setIsExporting(true);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const data = await exportCandidateData(accessToken);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `questedge-candidate-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Personal data exported successfully.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to export data");
    } finally {
      setIsExporting(false);
    }
  };

  const [confirmEraseOpen, setConfirmEraseOpen] = useState(false);
  const [confirmDeleteResumeOpen, setConfirmDeleteResumeOpen] = useState(false);
  const [isDeletingResume, setIsDeletingResume] = useState(false);

  const handleDeleteResume = async () => {
    try {
      setIsDeletingResume(true);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await deleteCandidateResume(accessToken);
      setResumeUrl(null);
      setResumeUploadStatus("idle");
      toast.success("Resume removed from your profile.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete resume");
    } finally {
      setIsDeletingResume(false);
      setConfirmDeleteResumeOpen(false);
    }
  };

  const handleEraseData = async () => {
    try {
      setIsErasing(true);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await eraseCandidateData(accessToken);
      toast.success("Personal data has been securely scrubbed.");
      setConfirmEraseOpen(false);
      window.location.href = "/auth/logout";
    } catch (err: any) {
      toast.error(err?.message || "Failed to erase data");
    } finally {
      setIsErasing(false);
    }
  };

  const handleUnifiedResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

    let uploadSucceeded = false;
    try {
      setIsParsing(true);
      setIsUploadingResume(true);
      setResumeUploadStatus('idle');

      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const API_URL = getClientApiUrl();
      const demoRole = getDemoRole();

      // 1. Upload to S3/DB first
      const formData = new FormData();
      formData.append('resume', file);
      const uploadRes = await fetch(`${API_URL}/api/v1/candidate/profile/upload-resume`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(demoRole ? { "X-Demo-Role": demoRole } : {}),
        },
        body: formData,
      });

      if (!uploadRes.ok) throw new Error(await uploadRes.text());
      const uploadData = await uploadRes.json();
      setResumeUrl(uploadData.resumeUrl);
      setResumeUploadStatus('success');
      uploadSucceeded = true;

      // 2. Extract text client-side and parse with AI
      const text = await extractResumeText(file);
      const parsedData = text && text.trim().length >= 20 ? await parseResumeText(accessToken, text) : null;

      if (parsedData) {
        setProfile((p) => ({
          ...p,
          name: parsedData.name || p.name,
          phone: parsedData.phone || p.phone,
          currentCompany: parsedData.currentCompany || p.currentCompany,
          currentDesignation: parsedData.currentDesignation || p.currentDesignation,
          experienceYears:
            parsedData.experienceYears !== undefined && parsedData.experienceYears !== null
              ? String(parsedData.experienceYears)
              : p.experienceYears,
          skills: parsedData.skills && parsedData.skills.length > 0 ? parsedData.skills : p.skills,
          education: parsedData.education && parsedData.education.length > 0 ? parsedData.education : p.education,
          certifications:
            parsedData.certifications && parsedData.certifications.length > 0
              ? normalizeCertifications(parsedData.certifications)
              : p.certifications,
          projects: mergeResumeProjects(p.projects, normalizeProjects(parsedData.projects)),
          currentLocation: parsedData.currentLocation || p.currentLocation,
          headline:
            parsedData.headline ||
            (parsedData.currentDesignation
              ? `${parsedData.currentDesignation} ${
                  parsedData.experienceYears ? `with ${parsedData.experienceYears} years experience` : ''
                }`.trim()
              : p.headline),
          profileLinks: {
            linkedin: parsedData.linkedin || p.profileLinks?.linkedin || '',
            github: parsedData.github || p.profileLinks?.github || '',
            portfolio: parsedData.portfolio || p.profileLinks?.portfolio || '',
            workAuthorization: p.profileLinks?.workAuthorization || '',
            relocationWillingness: p.profileLinks?.relocationWillingness || '',
          },
          resumeSummary: parsedData.summary || p.resumeSummary || '',
        }));
        toast.success("Resume parsed successfully! Profile auto-filled.");
      } else {
        toast.success("Resume saved! You can review or fill details manually below.");
      }

      setTimeout(() => setResumeUploadStatus('idle'), 4000);
    } catch (err) {
      console.error('Unified resume upload/parse failed', err);
      if (uploadSucceeded) {
        toast.warning('Resume saved, but AI auto-fill could not read this file. You can fill details manually below.');
      } else {
        setResumeUploadStatus('error');
        toast.error('Upload failed or could not extract data. You can still fill it manually.');
      }
      setTimeout(() => setResumeUploadStatus('idle'), 4000);
    } finally {
      setIsParsing(false);
      setIsUploadingResume(false);
      e.target.value = '';
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();
        const data = await getCandidateProfile(accessToken);
        if (data?.name) {
          setIsNew(false);
          setResumeUrl(data.resumeUrl || null);
          setProfile({
            name: data.name || "",
            phone: data.phone || "",
            headline: data.headline || "",
            currentCompany: data.currentCompany || "",
            currentDesignation: data.currentDesignation || "",
            experienceYears: data.experienceYears?.toString() || "",
            skills: data.skills || [],
            education: data.education || [],
            certifications: normalizeCertifications(data.certifications),
            projects: normalizeProjects(data.projects),
            currentLocation: data.currentLocation || "",
            preferredLocations: data.preferredLocations || [],
            currentCtc: data.currentCtc?.toString() || "",
            expectedCtc: data.expectedCtc?.toString() || "",
            noticePeriodDays: data.noticePeriodDays?.toString() || "",
            preferredRoles: data.preferredRoles || [],
            preferredIndustries: data.preferredIndustries || [],
            workModel: data.workModel || "",
            profileLinks: {
              linkedin: data.profileLinks?.linkedin || "",
              github: data.profileLinks?.github || "",
              portfolio: data.profileLinks?.portfolio || "",
              workAuthorization: data.profileLinks?.workAuthorization || "",
              relocationWillingness: data.profileLinks?.relocationWillingness || "",
            },
            resumeSummary: data.resumeSummary || "",
          });
        }
      } catch {
        // New user — stay on empty profile
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const set = (key: string, val: any) => setProfile((p) => ({ ...p, [key]: val }));

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      
      const meRes = await fetch("/api/auth/me");
      const meData = await meRes.json().catch(() => ({}));

      const payload = {
        ...profile,
        resumeSummary: profile.resumeSummary?.trim() || undefined,
        fallbackEmail: meData?.email,
        experienceYears: profile.experienceYears ? parseFloat(profile.experienceYears) : undefined,
        currentCtc: profile.currentCtc ? parseInt(profile.currentCtc) : undefined,
        expectedCtc: profile.expectedCtc ? parseInt(profile.expectedCtc) : undefined,
        noticePeriodDays: profile.noticePeriodDays ? parseInt(profile.noticePeriodDays) : undefined,
        profileLinks: profile.profileLinks,
      };
      await upsertCandidateProfile(accessToken, payload);
      void refreshProfile();
      setSaved(true);
      toast.success("Profile saved successfully!");
      setTimeout(() => {
        setSaved(false);
        if (isNew) {
           window.location.href = "/candidate/dashboard";
        } else {
           router.push("/candidate/dashboard");
        }
      }, 1200);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Failed to save profile. Please check the fields and try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[70vh]">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  const canGoNext = step < 4;
  const canGoPrev = step > 1;

  const completenessChecks = [
    {
      label: profile.name.trim() && profile.currentLocation.trim()
        ? "Personal identity & location added"
        : "Add name & current location",
      done: Boolean(profile.name.trim() && profile.currentLocation.trim()),
      targetStep: 1,
    },
    {
      label: profile.currentDesignation.trim() && profile.experienceYears !== ""
        ? "Role background & experience filled"
        : "Add role & experience in Step 2",
      done: Boolean(profile.currentDesignation.trim() && String(profile.experienceYears).trim() !== ""),
      targetStep: 2,
    },
    {
      label: profile.skills.length >= 3
        ? `${profile.skills.length} skills tagged for matching`
        : "Add at least 3 skills in Step 3",
      done: profile.skills.length >= 3,
      targetStep: 3,
    },
    {
      label: resumeUrl
        ? "Resume uploaded for AI consent pitches"
        : "Upload resume (PDF/DOCX) in Step 1",
      done: Boolean(resumeUrl),
      targetStep: 1,
    },
  ];
  const completenessPct = completenessChecks.filter((c) => c.done).length * 25;

  return (
    <div className="min-h-screen bg-slate-50/70 dark:bg-slate-900/40">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 shadow-xs shrink-0">
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {isNew ? "Build Your Profile" : "Update Your Profile"}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isNew
                  ? "Complete your profile to get matched with top referral opportunities."
                  : "Keep your profile fresh to increase your chances of getting referred."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {!isNew && (
              <button
                type="button"
                onClick={() => router.push("/candidate/dashboard")}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 px-2.5 py-1.5 rounded-lg transition-colors"
              >
                Back to dashboard
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !profile.name}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white shadow-xs disabled:opacity-50 transition-colors"
            >
              {saving ? (
                <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...</>
              ) : (
                <><Save className="h-3.5 w-3.5" /> Save Profile</>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="min-w-0">
            {/* Step progress */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 mb-6 shadow-xs flex items-center overflow-x-auto">
              {STEPS.map((s, i) => {
                const Icon = s.icon;
                const isActive = s.id === step;
                const isDone = s.id < step;
                return (
                  <Fragment key={s.id}>
                    <button
                      type="button"
                      onClick={() => isDone && setStep(s.id)}
                      className={`shrink-0 flex items-center gap-2 px-2.5 md:px-3 py-2 rounded-lg border transition-all text-xs md:text-sm font-medium whitespace-nowrap ${
                        isActive
                          ? "bg-emerald-700 border-emerald-700 text-white shadow-xs"
                          : isDone
                          ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60 cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                          : "bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800 cursor-default"
                      }`}
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                      ) : (
                        <Icon className="h-4 w-4 shrink-0" />
                      )}
                      <span className="hidden sm:inline">{s.label}</span>
                    </button>
                    {i < STEPS.length - 1 && (
                      <div
                        className={`flex-1 min-w-[14px] h-0.5 mx-1.5 sm:mx-2.5 transition-colors ${
                          isDone ? "bg-emerald-500" : "bg-slate-200 dark:bg-slate-700"
                        }`}
                      />
                    )}
                  </Fragment>
                );
              })}
            </div>

            {/* Step card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-6 sm:p-8">

          {/* Step 1: Personal Info */}
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Personal Information</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Let's start with the basics.</p>
              </div>

              {/* Unified Upload & AI Parser Widget */}
              <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-5 flex flex-col sm:flex-row items-center gap-5 relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-r from-emerald-100/50 to-teal-50/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="h-12 w-12 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  {isParsing || isUploadingResume ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : resumeUploadStatus === 'success' ? (
                    <CheckCircle2 className="h-6 w-6" />
                  ) : (
                    <Sparkles className="h-6 w-6" />
                  )}
                </div>
                <div className="flex-1 text-center sm:text-left z-10">
                  <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    {resumeUploadStatus === 'success' ? 'Resume Uploaded & Parsed!' : 'Resume Upload & Auto-Fill'}
                  </h3>
                  <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {resumeUrl ? (
                      <div className="flex items-center gap-2 mt-1 justify-center sm:justify-start flex-wrap">
                        <span className="flex items-center gap-1 text-emerald-800 dark:text-emerald-300 font-medium">
                          <FileText className="h-3.5 w-3.5" /> Resume saved securely.
                        </span>
                        <button
                          type="button"
                          onClick={handleViewMyResume}
                          disabled={isOpeningResume}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-200/70 dark:bg-emerald-900/50 hover:bg-emerald-200 dark:hover:bg-emerald-900/60 px-2.5 py-1 rounded-md transition-colors shadow-xs"
                        >
                          {isOpeningResume ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <ExternalLink className="h-3 w-3" />
                          )}
                          Preview Resume
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteResumeOpen(true)}
                          disabled={isDeletingResume}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 bg-rose-100/80 hover:bg-rose-200/70 px-2.5 py-1 rounded-md transition-colors shadow-xs disabled:opacity-50"
                        >
                          {isDeletingResume ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          Delete
                        </button>
                      </div>
                    ) : (
                      <p>Upload your PDF or DOCX resume. We will save it for talent scouts and let AI instantly populate your profile.</p>
                    )}
                  </div>
                </div>
                <div className="z-10 w-full sm:w-auto shrink-0 relative">
                  <input
                    type="file"
                    accept={RESUME_FILE_ACCEPT}
                    onChange={handleUnifiedResumeUpload}
                    disabled={isParsing || isUploadingResume}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className={`px-4 py-2 rounded-lg font-medium text-sm text-center transition-colors ${
                    isParsing || isUploadingResume
                      ? 'bg-emerald-200 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                      : resumeUrl
                      ? 'bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 shadow-sm hover:bg-emerald-50 dark:hover:bg-emerald-950/60'
                      : 'bg-emerald-700 text-white group-hover:bg-emerald-800 shadow-sm'
                  }`}>
                    {isParsing || isUploadingResume
                      ? 'Processing...'
                      : resumeUrl
                      ? 'Replace Resume'
                      : 'Upload PDF / DOCX'}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Field label="Full Name *">
                  <Input value={profile.name} onChange={(e) => set("name", e.target.value)} placeholder="Rahul Verma" />
                </Field>
                <Field label="Phone Number" hint="Used only for talent scout outreach">
                  <Input value={profile.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98765 43210" />
                </Field>
              </div>
              <Field label="Professional Headline">
                <Input value={profile.headline} onChange={(e) => set("headline", e.target.value)} placeholder="Senior Full-Stack Developer | 6 Years | React + Node.js" />
              </Field>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <Field label="LinkedIn">
                  <Input value={profile.profileLinks.linkedin} onChange={(e) => set("profileLinks", { ...profile.profileLinks, linkedin: e.target.value })} placeholder="linkedin.com/in/username" />
                </Field>
                <Field label="GitHub">
                  <Input value={profile.profileLinks.github} onChange={(e) => set("profileLinks", { ...profile.profileLinks, github: e.target.value })} placeholder="github.com/username" />
                </Field>
                <Field label="Portfolio / Website">
                  <Input value={profile.profileLinks.portfolio} onChange={(e) => set("profileLinks", { ...profile.profileLinks, portfolio: e.target.value })} placeholder="myportfolio.com" />
                </Field>
              </div>
            </div>
          )}

          {/* Step 2: Professional */}
          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Professional Background</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Tell us about your current role and experience.</p>
              </div>


              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Field label="Current Company">
                  <Input value={profile.currentCompany} onChange={(e) => set("currentCompany", e.target.value)} placeholder="Google, Flipkart, etc." />
                </Field>
                <Field label="Current Designation">
                  <Input value={profile.currentDesignation} onChange={(e) => set("currentDesignation", e.target.value)} placeholder="Senior Software Engineer" />
                </Field>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <Field label="Total Experience (Years)">
                  <Input type="number" value={profile.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} placeholder="5.5" />
                </Field>
                <Field label="Notice Period (Days)">
                  <Input type="number" value={profile.noticePeriodDays} onChange={(e) => set("noticePeriodDays", e.target.value)} placeholder="30" />
                </Field>
                <Field label="Work Mode Preference">
                  <Select value={profile.workModel} onChange={(e) => set("workModel", e.target.value)}>
                    <option value="">Select...</option>
                    <option value="Remote">Remote</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="On-site">On-site</option>
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Field label="Current CTC (₹ per annum)" hint="Enter in rupees (e.g. 1800000 for 18 LPA)">
                  <Input type="number" value={profile.currentCtc} onChange={(e) => set("currentCtc", e.target.value)} placeholder="1800000" />
                </Field>
                <Field label="Expected CTC (₹ per annum)">
                  <Input type="number" value={profile.expectedCtc} onChange={(e) => set("expectedCtc", e.target.value)} placeholder="2200000" />
                </Field>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Field label="Work Authorization" hint="Helps avoid false screening flags on visa-restricted roles">
                  <Select
                    value={profile.profileLinks?.workAuthorization || ""}
                    onChange={(e) =>
                      set("profileLinks", {
                        ...profile.profileLinks,
                        workAuthorization: e.target.value,
                      })
                    }
                  >
                    <option value="">Not specified</option>
                    <option value="Authorized to work (Citizen / PR)">Authorized to work (Citizen / PR)</option>
                    <option value="Work Visa / Permit Holder">Work Visa / Permit Holder</option>
                    <option value="Requires Visa Sponsorship">Requires Visa Sponsorship</option>
                  </Select>
                </Field>
                <Field label="Relocation Preference">
                  <Select
                    value={profile.profileLinks?.relocationWillingness || ""}
                    onChange={(e) =>
                      set("profileLinks", {
                        ...profile.profileLinks,
                        relocationWillingness: e.target.value,
                      })
                    }
                  >
                    <option value="">Not specified</option>
                    <option value="Open to Relocate">Open to Relocate</option>
                    <option value="Local Only (Not Willing to Relocate)">Local Only (Not Willing to Relocate)</option>
                    <option value="Remote Only">Remote Only</option>
                  </Select>
                </Field>
              </div>
            </div>
          )}

          {/* Step 3: Skills & Education */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Skills & Education</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Add your technical and professional skills.</p>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">Your Skills</label>
                <SkillComboboxInput
                  values={profile.skills}
                  onChange={(v) => set("skills", v)}
                  accent="emerald"
                  placeholder="Search catalog or add a skill (e.g. React, Node.js, Python)..."
                  ariaLabel="Your Skills"
                />
              </div>
              <div className="bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/60 rounded-xl p-4">
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mb-2 flex items-center gap-1.5"><Lightbulb className="h-3.5 w-3.5 shrink-0" />Tip: Be specific with skills</p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400">Use exact skill names like "React 18", "PostgreSQL", "System Design" to match more job requirements.</p>
              </div>
              <TagInput
                label="Education"
                values={profile.education}
                onChange={(v) => set("education", v)}
                placeholder="e.g. B.Tech Computer Science - VIT (2026)"
              />
              <CertificationsInput
                values={profile.certifications}
                onChange={(v) => set("certifications", v)}
              />
              <ProjectsEditor
                values={profile.projects}
                onChange={(v) => set("projects", v)}
              />
              <TagInput
                label="Preferred Roles"
                values={profile.preferredRoles}
                onChange={(v) => set("preferredRoles", v)}
                placeholder="e.g. Backend Engineer, Tech Lead..."
              />
              <TagInput
                label="Preferred Industries"
                values={profile.preferredIndustries}
                onChange={(v) => set("preferredIndustries", v)}
                placeholder="e.g. FinTech, SaaS, EdTech..."
              />
            </div>
          )}

          {/* Step 4: Preferences */}
          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Location & Preferences</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Tell us where you are and where you'd like to work.</p>
              </div>
              <Field label="Current Location">
                <Input value={profile.currentLocation} onChange={(e) => set("currentLocation", e.target.value)} placeholder="Bengaluru, India" />
              </Field>
              <TagInput
                label="Preferred Work Locations"
                values={profile.preferredLocations}
                onChange={(v) => set("preferredLocations", v)}
                placeholder="e.g. Bengaluru, Remote, Mumbai..."
              />

              {/* Summary preview */}
              <div className="bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 mt-4">
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Profile Summary</h3>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                    <User className="h-4 w-4 text-emerald-500" />
                    <span>{profile.name || <span className="text-slate-400 dark:text-slate-500 italic">No name</span>}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                    <Briefcase className="h-4 w-4 text-emerald-500" />
                    <span>{profile.currentDesignation || <span className="text-slate-400 dark:text-slate-500 italic">No designation</span>}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                    <Clock className="h-4 w-4 text-emerald-500" />
                    <span>{profile.experienceYears ? `${profile.experienceYears} years exp.` : <span className="text-slate-400 dark:text-slate-500 italic">No exp. set</span>}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                    <MapPin className="h-4 w-4 text-emerald-500" />
                    <span>{profile.currentLocation || <span className="text-slate-400 dark:text-slate-500 italic">No location</span>}</span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 col-span-2">
                    <DollarSign className="h-4 w-4 text-emerald-500" />
                    <span>
                      {profile.expectedCtc
                        ? `Expected: ₹${(parseInt(profile.expectedCtc) / 100000).toFixed(1)}L PA`
                        : <span className="text-slate-400 dark:text-slate-500 italic">No CTC set</span>}
                    </span>
                  </div>
                  {profile.education.length > 0 && (
                    <div className="flex items-start gap-2 text-slate-600 dark:text-slate-400 col-span-2 mt-1">
                      <GraduationCap className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                      <div className="flex flex-col gap-1">
                        {profile.education.slice(0, 2).map((edu, i) => (
                          <span key={i} className="text-xs">{edu}</span>
                        ))}
                        {profile.education.length > 2 && <span className="text-xs text-slate-400 dark:text-slate-500">+{profile.education.length - 2} more</span>}
                      </div>
                    </div>
                  )}
                  {profile.certifications.length > 0 && (
                    <div className="flex items-start gap-2 text-slate-600 dark:text-slate-400 col-span-2 mt-1">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                      <div className="flex flex-col gap-1">
                        {profile.certifications.slice(0, 2).map((certification, i) => (
                          <span key={`${certification.name}-${i}`} className="text-xs">
                            {certification.name}
                          </span>
                        ))}
                        {profile.certifications.length > 2 && (
                          <span className="text-xs text-slate-400 dark:text-slate-500">+{profile.certifications.length - 2} more</span>
                        )}
                      </div>
                    </div>
                  )}
                  {profile.projects.length > 0 && (
                    <div className="flex items-start gap-2 text-slate-600 dark:text-slate-400 col-span-2 mt-1">
                      <FileText className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                      <div className="flex flex-col gap-1">
                        {profile.projects.slice(0, 2).map((project, i) => (
                          <span key={project.id} className="text-xs">
                            {project.name || "Untitled project"}
                            {project.technologies.length > 0 && ` · ${project.technologies.slice(0, 3).join(", ")}`}
                          </span>
                        ))}
                        {profile.projects.length > 2 && (
                          <span className="text-xs text-slate-400 dark:text-slate-500">+{profile.projects.length - 2} more</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                {profile.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(showAllSkills ? profile.skills : profile.skills.slice(0, 8)).map((s) => (
                      <span key={s} className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 text-xs px-2 py-0.5 rounded-full">{s}</span>
                    ))}
                    {!showAllSkills && profile.skills.length > 8 && (
                      <button 
                        type="button" 
                        onClick={() => setShowAllSkills(true)}
                        className="text-xs text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors focus:outline-none"
                      >
                        +{profile.skills.length - 8} more
                      </button>
                    )}
                    {showAllSkills && profile.skills.length > 8 && (
                      <button 
                        type="button" 
                        onClick={() => setShowAllSkills(false)}
                        className="text-xs text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors focus:outline-none"
                      >
                        Show less
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <div className="flex items-center justify-between mt-6">
          <button
            type="button"
            onClick={() => setStep((s) => s - 1)}
            disabled={!canGoPrev}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            Back
          </button>

          {canGoNext ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium shadow-md shadow-emerald-200 dark:shadow-none transition-colors"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !profile.name}
              className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium shadow-md shadow-emerald-200 dark:shadow-none disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {saving ? (
                <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>
              ) : saved ? (
                <><CheckCircle2 className="h-4 w-4" /> Saved! Redirecting...</>
              ) : (
                <><Save className="h-4 w-4" /> Save & View Dashboard</>
              )}
            </button>
          )}
        </div>

        {/* Skip link for returning users */}
        {!isNew && (
          <div className="text-center mt-4">
            <button
              onClick={() => router.push("/candidate/dashboard")}
              className="text-sm text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1 mx-auto"
            >
              Go to dashboard without saving <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        )}
          </div>

          {/* Right Rail: Profile Completeness & Data-Subject Rights */}
          <aside className="space-y-4 lg:sticky lg:top-20">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Profile completeness
                </h3>
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {completenessPct}%
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                  style={{ width: `${completenessPct}%` }}
                />
              </div>

              <ul className="space-y-2.5 pt-1">
                {completenessChecks.map((check) => (
                  <li key={check.label}>
                    <button
                      type="button"
                      onClick={() => setStep(check.targetStep)}
                      className="flex items-start gap-2 text-left text-xs w-full group"
                    >
                      {check.done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <span className="mt-1 h-3.5 w-3.5 rounded-full border-2 border-amber-500 dark:border-amber-400 shrink-0 ml-0.5" />
                      )}
                      <span
                        className={
                          check.done
                            ? "text-slate-600 dark:text-slate-300 leading-snug"
                            : "text-amber-800 dark:text-amber-300 font-medium leading-snug group-hover:underline"
                        }
                      >
                        {check.label}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* P2-12 / P3: GDPR & DPDP Privacy Management */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Privacy &amp; data-subject rights
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Companies cannot browse or download your profile without an explicit consent approval under GDPR and DPDP 2023.
              </p>
              {!isNew && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleExportData}
                    disabled={isExporting}
                    className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition-colors"
                  >
                    {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />}
                    Export my data (JSON)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEraseOpen(true)}
                    disabled={isErasing}
                    className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 text-xs font-semibold transition-colors"
                  >
                    {isErasing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    Request permanent erasure
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDeleteResumeOpen}
        onClose={() => setConfirmDeleteResumeOpen(false)}
        onConfirm={handleDeleteResume}
        variant="danger"
        title="Delete your saved resume?"
        description="It will be removed from your profile. You can upload a new one at any time."
        confirmLabel="Delete Resume"
        loading={isDeletingResume}
      />
      <ConfirmDialog
        open={confirmEraseOpen}
        onClose={() => setConfirmEraseOpen(false)}
        onConfirm={handleEraseData}
        variant="danger"
        title="Erase personal data?"
        description="This removes your name, contact details, résumés, salary details, cover letters and the documents you uploaded, from your profile and from every company you applied to. If you accepted an offer, that employer keeps the offer letter as their record. This can't be undone."
        confirmLabel="Erase Data"
        loading={isErasing}
      />
    </div>
  );
}
