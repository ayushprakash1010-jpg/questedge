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
