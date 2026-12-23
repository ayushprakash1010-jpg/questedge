import * as React from "react";
import { ChevronDown, ChevronUp, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCandidateName } from "@/components/hiring-plans/resume-ranking/RankedCandidateCard";

export interface ResumeRowData {
  id: string;
  name: string;
  text: string;
  fileName?: string;
  fileType?: "pdf" | "docx" | "txt";
  currentRole?: string;
  currentCompany?: string;
  experienceYears?: number;
  education?: string;
  skills?: string[];
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
}

const VISIBLE_SKILLS = 5;

/** One added resume, with the details that were picked up from it. */
export function ResumeRow({
  resume: r,
  expanded,
  onToggle,
  onRemove,
}: {
  resume: ResumeRowData;
  expanded: boolean;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const name = formatCandidateName(r.name);
  const position = [r.currentRole, r.currentCompany].filter(Boolean).join(" @ ");
  const background = [
    r.experienceYears !== undefined
      ? `${r.experienceYears} ${Number(r.experienceYears) === 1 ? "yr" : "yrs"} experience`
      : null,
    r.education,
  ]
    .filter(Boolean)
    .join(" · ");
  const skills = r.skills || [];
  const visibleSkills = expanded ? skills : skills.slice(0, VISIBLE_SKILLS);
  const textId = `resume-text-${r.id}`;

  return (
    <li className="px-5 py-4 sm:px-6">
      <div className="flex items-start gap-3">
        <span
          title={r.fileName}
          className="mt-0.5 flex h-8 w-11 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          {r.fileType || "txt"}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {name}
            </p>
            <div className="-my-1.5 -mr-2 flex shrink-0 items-center">
              <Button
                type="button"
                variant="ghost"
                onClick={onToggle}
                aria-expanded={expanded}
                aria-controls={textId}
                className="h-8 gap-1 px-2 text-[13px]"
              >
                {expanded ? "Hide Text" : "View Text"}
                {expanded ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onRemove}
                aria-label={`Remove ${name}`}
                title="Remove candidate"
                className="text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {position ? (
            <p className="truncate text-[13px] text-slate-600 dark:text-slate-300" title={position}>
              {position}
            </p>
          ) : null}
          {background ? (
            <p className="mt-1 truncate text-[13px] text-slate-500 dark:text-slate-400" title={background}>
              {background}
            </p>
          ) : null}

          {skills.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {visibleSkills.map((skill, index) => (
                <span
                  key={`${skill}-${index}`}
                  className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {skill}
                </span>
              ))}
              {skills.length > visibleSkills.length ? (
                <span className="px-1 text-xs text-slate-500 dark:text-slate-400">
                  +{skills.length - visibleSkills.length} more
                </span>
              ) : null}
            </div>
          ) : null}

          {r.email || r.phone || r.linkedin || r.github ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              {r.email ? <span className="break-all">{r.email}</span> : null}
              {r.phone ? <span>{r.phone}</span> : null}
              {r.linkedin ? <ProfileLink href={r.linkedin}>LinkedIn</ProfileLink> : null}
              {r.github ? <ProfileLink href={r.github}>GitHub</ProfileLink> : null}
            </div>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div id={textId} className="mt-3">
          <p className="mb-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="break-all">{r.fileName || "Pasted text"}</span>
            <span className="tabular-nums">{r.text.length.toLocaleString()} characters</span>
          </p>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            {r.text}
          </pre>
        </div>
      ) : null}
    </li>
  );
}

function ProfileLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-400"
    >
      {children}
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}
