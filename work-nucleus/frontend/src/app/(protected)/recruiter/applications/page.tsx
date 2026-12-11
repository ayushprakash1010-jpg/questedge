"use client";

import { useEffect, useState, useCallback } from "react";
import { getMyApplications } from "@/lib/marketplace-api";
import {
  Loader2,
  ArrowLeft,
  Briefcase,
  Building2,
  MapPin,
  Clock,
  CheckCircle2,
  Sparkles,
  Globe,
  Compass,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { CardGridSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";

function ApplicationProgressBar({ status }: { status: string }) {
  const steps = [
    { label: "Submitted", states: ["ACTIVE"] },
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
            isRejected ? "bg-slate-300 dark:bg-slate-600" : "bg-teal-600"
          }`}
          style={{ width: `${(currentIndex / (steps.length - 1)) * 100}%` }}
        />

        {steps.map((step, idx) => {
          const isCompleted = idx <= currentIndex;
          const isCurrent = idx === currentIndex;
          const isTerminalComplete = isCurrent && !isRejected && idx === steps.length - 1;

          let circleColor = "bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-700";
          if (isCompleted)
            circleColor =
              isRejected && isCurrent
                ? "bg-rose-600 border-rose-600"
                : "bg-teal-600 border-teal-600";
          if (isCurrent && !isRejected && !isTerminalComplete)
            circleColor = "bg-white dark:bg-slate-900 border-teal-600 ring-2 ring-teal-100 dark:ring-teal-950/60";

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
                      : "text-teal-700 dark:text-teal-300 font-bold"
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

export default function RecruiterApplicationsPage() {
  const router = useRouter();
  const [data, setData] = useState<{ applications: any[]; referrals: any[] }>({
    applications: [],
    referrals: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchApplications = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const res = await getMyApplications(accessToken);
      setData(res || { applications: [], referrals: [] });
    } catch (err: any) {
      console.error(err);
      setError(err.message || "Failed to load your applications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  const apps = data.applications || [];

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="border-b border-slate-200/80 dark:border-slate-800 pb-5">
        <Link
          href="/recruiter/referrals"
          className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-300 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Referrals
        </Link>
        <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
          TALENT SCOUTS APPLICATIONS
        </div>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          My Direct Applications
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Track the status and progress of mandate positions you have applied for directly.
        </p>
      </div>

      {error && <ErrorBanner message={error} onRetry={fetchApplications} />}

      {loading ? (
        <CardGridSkeleton count={3} />
      ) : apps.length === 0 ? (
        <MarketplaceEmptyState
          preset="applications"
          title="No Direct Applications Yet"
          description="You haven't applied to any mandate positions yet. Browse open mandates on the platform or explore market opportunities."
          primaryAction={{
            label: "Discover Mandates",
            onClick: () => router.push("/recruiter/discover"),
          }}
          secondaryAction={{
            label: "Explore Market",
            onClick: () => router.push("/recruiter/external-jobs"),
          }}
        />
      ) : (
        <div className="space-y-4">
          {apps.map((app) => (
            <div
              key={app.id}
              className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs hover:border-slate-300 transition-all space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 text-base">
                      {app.mandate?.title || "Role Application"}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300 border border-forest-200 dark:border-emerald-800">
                      Direct Application
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    {app.mandate?.organization?.name && (
                      <span className="flex items-center gap-1">
                        <Building2 className="h-3.5 w-3.5" />
                        {app.mandate.organization.name}
                      </span>
                    )}
                    {app.mandate?.location && (
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {app.mandate.location}
                      </span>
                    )}
                    {app.appliedAt && (
                      <span className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        Applied {formatDistanceToNow(new Date(app.appliedAt), { addSuffix: true })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {app.mandate?.id && (
                    <Link
                      href={`/recruiter/mandates/${app.mandate.id}`}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-300 hover:text-teal-900 dark:hover:text-teal-200 transition-colors"
                    >
                      View Mandate &rarr;
                    </Link>
                  )}
                </div>
              </div>

              {app.coverLetter && (
                <div className="bg-slate-50 dark:bg-slate-950 rounded-lg p-3 text-xs text-slate-600 dark:text-slate-400 border border-slate-100 dark:border-slate-800">
                  <p className="font-medium text-slate-700 dark:text-slate-300 mb-0.5">Your Note / Cover Letter:</p>
                  <p className="line-clamp-2">{app.coverLetter}</p>
                </div>
              )}

              <ApplicationProgressBar status={app.status || "ACTIVE"} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
