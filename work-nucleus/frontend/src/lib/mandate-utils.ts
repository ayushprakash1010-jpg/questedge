export interface MandateDeadlineState {
  isDeadlinePassed: boolean;
  deadlineText: string | null;
  formattedDeadline: string | null;
}

export interface CandidateApplyState {
  disabled: boolean;
  label: string;
  title?: string;
  isDeadlinePassed: boolean;
  isClosed: boolean;
  isReferralOnly: boolean;
}

/** Evaluates whether a mandate application deadline has passed (treating UTC midnight dates as end-of-day). */
export function getMandateDeadlineState(
  applicationDeadline?: string | Date | null,
): MandateDeadlineState {
  if (!applicationDeadline) {
    return { isDeadlinePassed: false, deadlineText: null, formattedDeadline: null };
  }

  const deadlineDate = new Date(applicationDeadline);
  if (Number.isNaN(deadlineDate.getTime())) {
    return { isDeadlinePassed: false, deadlineText: null, formattedDeadline: null };
  }

  const isMidnight =
    deadlineDate.getUTCHours() === 0 && deadlineDate.getUTCMinutes() === 0;
  const effectiveDeadlineMs = isMidnight
    ? new Date(
        deadlineDate.getFullYear(),
        deadlineDate.getMonth(),
        deadlineDate.getDate(),
        23,
        59,
        59,
        999,
      ).getTime()
    : deadlineDate.getTime();

  const isDeadlinePassed = effectiveDeadlineMs < Date.now();
  const formattedDeadline = deadlineDate.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  });

  return {
    isDeadlinePassed,
    formattedDeadline,
    deadlineText: isDeadlinePassed
      ? `Deadline passed (${formattedDeadline})`
      : `Deadline: ${formattedDeadline}`,
  };
}

/** Computes consistent disabled state and label for candidate direct-apply actions across cards and modals. */
export function getCandidateApplyState(params: {
  status?: string;
  applicationDeadline?: string | Date | null;
  acceptsDirectApply?: boolean;
  isApplied?: boolean;
  appliedLabel?: string;
  defaultLabel?: string;
}): CandidateApplyState {
  const { isDeadlinePassed } = getMandateDeadlineState(params.applicationDeadline);
  const isClosed =
    isDeadlinePassed || (params.status !== undefined && params.status !== "ACTIVE");
  const isReferralOnly = params.acceptsDirectApply === false;

  if (params.isApplied) {
    return {
      disabled: true,
      label: params.appliedLabel ?? "Applied ✓",
      isDeadlinePassed,
      isClosed,
      isReferralOnly,
    };
  }

  if (isClosed) {
    return {
      disabled: true,
      label: "Closed",
      title: isDeadlinePassed
        ? "Application deadline has passed"
        : "This mandate is closed",
      isDeadlinePassed,
      isClosed,
      isReferralOnly,
    };
  }

  if (isReferralOnly) {
    return {
      disabled: true,
      label: "Referral Only",
      title: "This role accepts candidates via talent scout referrals only",
      isDeadlinePassed,
      isClosed,
      isReferralOnly,
    };
  }

  return {
    disabled: false,
    label: params.defaultLabel ?? "Apply Now",
    isDeadlinePassed,
    isClosed,
    isReferralOnly,
  };
}

/** Formats bare numeric experience values like "5" or "3-5" as "5 yrs" / "3–5 yrs". */
export function formatRequiredExperience(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\s*[-–—]\s*\d+)?\+?$/.test(trimmed)) {
    const normalized = trimmed.replace(/\s*[-–—]\s*/g, "–");
    return `${normalized} yrs`;
  }
  return trimmed;
}

function getSymbolForCurrency(currency?: string | null): string {
  switch ((currency || "INR").toUpperCase()) {
    case "USD":
      return "$";
    case "GBP":
      return "£";
    case "EUR":
      return "€";
    default:
      return "₹";
  }
}

function formatCompactMoney(amount: number, currency?: string | null): string {
  const symbol = getSymbolForCurrency(currency);
  const code = (currency || "INR").toUpperCase();

  if (code === "INR" && amount >= 100000) {
    const lakhs = amount / 100000;
    const formatted = Number.isInteger(lakhs) ? String(lakhs) : lakhs.toFixed(1);
    return `${symbol}${formatted}L`;
  }
  if (code !== "INR" && amount >= 1000) {
    const thousands = amount / 1000;
    const formatted = Number.isInteger(thousands)
      ? String(thousands)
      : thousands.toFixed(1);
    return `${symbol}${formatted}k`;
  }
  return `${symbol}${amount.toLocaleString("en-IN")}`;
}

export function formatCompensationRange(
  min?: number | string | null,
  max?: number | string | null,
  currency?: string | null,
): string | null {
  const minVal = min != null ? Number(min) : 0;
  const maxVal = max != null ? Number(max) : 0;
  if (minVal > 0 && maxVal > 0) {
    return `${formatCompactMoney(minVal, currency)}–${formatCompactMoney(maxVal, currency)}`;
  }
  if (minVal > 0) return `From ${formatCompactMoney(minVal, currency)}`;
  if (maxVal > 0) return `Up to ${formatCompactMoney(maxVal, currency)}`;
  return null;
}

/** Canonical domain filter tokens used on public job boards & mandate discovery filters (matched via case-insensitive substring). */
export const PUBLIC_DOMAIN_FILTERS = [
  "Engineering",
  "Product",
  "Design",
  "Sales",
  "Marketing",
  "Operations",
  "Finance",
  "HR",
  "Data",
  "Legal",
] as const;

/** Preset department options shown when creating/editing mandates (aligned so substring filters match automatically). */
export const DEPARTMENT_OPTIONS = [
  "Engineering",
  "Data & AI",
  "Product",
  "Design",
  "Sales",
  "Marketing",
  "Finance & Accounting",
  "Legal & Compliance",
  "Corporate Secretarial",
  "Human Resources (HR)",
  "Operations",
  "Customer Success",
  "Administration",
] as const;

/** Filter presets for internal mandate discovery (short canonical tokens so both "Finance" and "Finance & Accounting" match). */
export const MANDATE_FILTER_DEPARTMENTS = [
  ...PUBLIC_DOMAIN_FILTERS,
  "Corporate Secretarial",
  "Customer Success",
  "Administration",
] as const;

/** Returns whether a company user role can manage or delete unpublished DRAFT mandates. */
export function canManageCompanyMandates(
  profile?: { userType?: string | null; role?: string | null } | null,
): boolean {
  if (!profile) return true;
  const isCompanyType =
    profile.userType === "COMPANY_ADMIN" || profile.userType === "COMPANY_USER";
  const isAllowedRole =
    !profile.role || ["ADMIN", "HR", "HIRING_MANAGER"].includes(profile.role);
  return isCompanyType && isAllowedRole;
}
