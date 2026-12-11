"use client";

/** Horizontal step progress indicator for candidate referrals in active/terminal states. */
export function ReferralProgressBar({ status }: { status: string }) {
  const isDeclinedOrWithdrawn =
    status === "CANDIDATE_DECLINED" || status === "WITHDRAWN";

  if (isDeclinedOrWithdrawn) {
    return (
      <div className="w-full mt-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
          {status === "CANDIDATE_DECLINED"
            ? "Referral declined — no further steps active."
            : "Referral withdrawn — no longer active in pipeline."}
        </div>
      </div>
    );
  }

  const steps = [
    { label: "Accepted", states: ["CANDIDATE_ACCEPTED", "ACTIVATED"] },
    { label: "Under Review", states: ["UNDER_REVIEW", "SHORTLISTED"] },
    { label: "Interview", states: ["INTERVIEW"] },
    { label: "Selected", states: ["SELECTED", "HIRED"] },
  ];

  let currentIndex = 0;
  if (steps[3].states.includes(status) || status === "REJECTED") currentIndex = 3;
  else if (steps[2].states.includes(status)) currentIndex = 2;
  else if (steps[1].states.includes(status)) currentIndex = 1;

  const isRejected = status === "REJECTED";

  return (
    <div className="w-full mt-4">
      <div className="flex items-center justify-between relative">
        <div className="absolute left-0 top-1/2 -translate-y-1/2 h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full" />
        <div
          className={`absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full transition-all ${
            isRejected ? "bg-slate-300 dark:bg-slate-600" : "bg-emerald-600"
          }`}
          style={{ width: `${(currentIndex / (steps.length - 1)) * 100}%` }}
        />

        {steps.map((step, idx) => {
          const isCompleted = idx <= currentIndex;
          const isCurrent = idx === currentIndex;
          const isTerminalComplete = isCurrent && !isRejected && idx === steps.length - 1;

          let circleColor =
            "bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600";
          if (isCompleted) {
            circleColor =
              isRejected && isCurrent
                ? "bg-rose-600 border-rose-600"
                : "bg-emerald-600 border-emerald-600";
          }
          if (isCurrent && !isRejected && !isTerminalComplete) {
            circleColor =
              "bg-white dark:bg-slate-900 border-emerald-600 ring-2 ring-emerald-100 dark:ring-emerald-950/60";
          }

          return (
            <div
              key={step.label}
              className="relative z-10 flex flex-col items-center gap-1.5"
            >
              <div
                className={`w-4 h-4 rounded-full border-2 ${circleColor} transition-colors`}
              />
              <span
                className={`text-[11px] font-medium ${
                  isCurrent
                    ? isRejected
                      ? "text-rose-700 dark:text-rose-400 font-semibold"
                      : "text-emerald-700 dark:text-emerald-300 font-bold"
                    : isCompleted
                    ? "text-slate-700 dark:text-slate-300"
                    : "text-slate-400 dark:text-slate-500"
                }`}
              >
                {isRejected && isCurrent ? "Rejected" : step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
