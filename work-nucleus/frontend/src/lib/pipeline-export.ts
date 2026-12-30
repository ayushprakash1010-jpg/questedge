export type PipelineOutcomeBucket =
  | "MADE_IT"
  | "IN_PROGRESS"
  | "ON_HOLD"
  | "REJECTED";

export type PipelineOutcomeFilter = "ALL" | PipelineOutcomeBucket;

export interface PipelineExportApp {
  id: string;
  status?: string | null;
  appliedAt?: string | null;
  completedAt?: string | null;
  aiMatchScore?: number | null;
  rejectionReason?: string | null;
  selectionNotes?: string | null;
  isReferral?: boolean;
  channelSource?: string | null;
  channelLabel?: string | null;
  linkedinUrl?: string | null;
  offer?: { id: string; status: string } | null;
  decision?: { id: string; decision: string } | null;
  _count?: { feedbacks?: number };
  currentStage?: {
    id: string;
    name: string;
    stageOrder?: number;
  } | null;
  candidateProfile: {
    name: string;
    email: string;
    headline?: string | null;
    currentCompany?: string | null;
    experienceYears?: string | number | null;
  };
  referral?: {
    recruiter?: { name?: string | null } | null;
    status?: string | null;
  } | null;
}

const BUCKET_GROUP_LABELS: Record<PipelineOutcomeBucket, string> = {
  MADE_IT: "Made It",
  IN_PROGRESS: "In Progress",
  ON_HOLD: "On Hold",
  REJECTED: "Not Selected",
};

function formatOfferStatus(raw: string): string {
  return raw
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDateCell(val?: string | null): string {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function classifyPipelineOutcome(
  app: Pick<PipelineExportApp, "status" | "offer" | "decision" | "referral">,
): { bucket: PipelineOutcomeBucket; label: string; groupLabel: string } {
  const status = String(app.status || "ACTIVE").toUpperCase();
  const decision = String(app.decision?.decision || "").toUpperCase();
  const offerStatus = String(app.offer?.status || "").toUpperCase();
  const referralStatus = String(app.referral?.status || "").toUpperCase();

  if (
    status === "REJECTED" ||
    decision === "REJECTED" ||
    referralStatus === "REJECTED"
  ) {
    return {
      bucket: "REJECTED",
      label: "Rejected",
      groupLabel: BUCKET_GROUP_LABELS.REJECTED,
    };
  }

  if (offerStatus === "DECLINED") {
    return {
      bucket: "REJECTED",
      label: "Offer Declined",
      groupLabel: BUCKET_GROUP_LABELS.REJECTED,
    };
  }
  if (offerStatus === "REVOKED") {
    return {
      bucket: "REJECTED",
      label: "Offer Revoked",
      groupLabel: BUCKET_GROUP_LABELS.REJECTED,
    };
  }
  if (offerStatus === "EXPIRED") {
    return {
      bucket: "REJECTED",
      label: "Offer Expired",
      groupLabel: BUCKET_GROUP_LABELS.REJECTED,
    };
  }
  if (status === "WITHDRAWN" || referralStatus === "WITHDRAWN") {
    return {
      bucket: "REJECTED",
      label: "Withdrawn",
      groupLabel: BUCKET_GROUP_LABELS.REJECTED,
    };
  }

  if (offerStatus === "ACCEPTED" || referralStatus === "HIRED") {
    return {
      bucket: "MADE_IT",
      label: "Hired / Offer Accepted",
      groupLabel: BUCKET_GROUP_LABELS.MADE_IT,
    };
  }

  if (
    status === "SELECTED" ||
    decision === "SELECTED" ||
    referralStatus === "SELECTED"
  ) {
    return {
      bucket: "MADE_IT",
      label: offerStatus
        ? `Selected (Offer ${formatOfferStatus(offerStatus)})`
        : "Selected",
      groupLabel: BUCKET_GROUP_LABELS.MADE_IT,
    };
  }

  if (status === "ON_HOLD") {
    return {
      bucket: "ON_HOLD",
      label: "On Hold",
      groupLabel: BUCKET_GROUP_LABELS.ON_HOLD,
    };
  }

  return {
    bucket: "IN_PROGRESS",
    label: "In Progress",
    groupLabel: BUCKET_GROUP_LABELS.IN_PROGRESS,
  };
}

export function buildPipelineExportFilename(
  mandateTitle: string | null | undefined,
  outcome: PipelineOutcomeFilter | undefined,
  ext: "csv" | "pdf",
): string {
  const slug =
    String(mandateTitle || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "mandate";
  const scopeSuffix =
    outcome && outcome !== "ALL"
      ? `-${outcome.toLowerCase().replace(/_/g, "-")}`
      : "";
  const dateStr = new Date().toISOString().slice(0, 10);
  return `${slug}${scopeSuffix}-pipeline-${dateStr}.${ext}`;
}

/** A quoted CSV cell. A leading `'` stops spreadsheets from running text as a formula. */
export function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? "");
  const safe = typeof raw !== "number" && /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildPipelineCsv(
  applications: PipelineExportApp[],
  resolveStageName: (app: PipelineExportApp) => string,
): string {
  const headers = [
    "Candidate Name",
    "Email",
    "Headline",
    "Current Company",
    "Experience (yrs)",
    "Pipeline Stage",
    "Outcome Group",
    "Outcome Status",
    "Offer Status",
    "AI Match (%)",
    "Feedback Count",
    "Source",
    "Channel",
    "LinkedIn URL",
    "Talent Scout",
    "Decision / Rejection Notes",
    "Applied Date",
    "Decided Date",
  ];

  const rows = applications.map((app) => {
    const outcome = classifyPipelineOutcome(app);
    const isRef = Boolean(app.referral || app.isReferral);
    const notes =
      outcome.bucket === "REJECTED"
        ? app.rejectionReason || app.selectionNotes || ""
        : app.selectionNotes || app.rejectionReason || "";

    return [
      app.candidateProfile?.name || "",
      app.candidateProfile?.email || "",
      app.candidateProfile?.headline || "",
      app.candidateProfile?.currentCompany || "",
      app.candidateProfile?.experienceYears ?? "",
      resolveStageName(app),
      outcome.groupLabel,
      outcome.label,
      app.offer?.status || "",
      app.aiMatchScore != null ? Math.round(Number(app.aiMatchScore)) : "",
      app._count?.feedbacks ?? 0,
      isRef ? "Talent Scout Referral" : "Direct Application",
      isRef ? "Talent Scout" : app.channelLabel || app.channelSource || "",
      app.linkedinUrl || "",
      app.referral?.recruiter?.name || "",
      notes,
      formatDateCell(app.appliedAt),
      formatDateCell(app.completedAt),
    ];
  });

  return [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ].join("\r\n");
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadPipelineCsv(
  applications: PipelineExportApp[],
  options: {
    mandateTitle?: string;
    outcome?: PipelineOutcomeFilter;
    resolveStageName: (app: PipelineExportApp) => string;
  },
): string {
  const csv = buildPipelineCsv(applications, options.resolveStageName);
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const filename = buildPipelineExportFilename(
    options.mandateTitle,
    options.outcome,
    "csv",
  );
  triggerBlobDownload(blob, filename);
  return filename;
}
