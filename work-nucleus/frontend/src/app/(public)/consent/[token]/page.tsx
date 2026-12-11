"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { respondToConsent } from "@/lib/marketplace-api";
import { getClientApiUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { BrandLoader } from "@/components/ui/brand-loader";
import { OrganizationOverviewCard } from "@/components/shared/organization-overview-card";
import type { PublicOrganizationProfile } from "@/lib/organization-utils";
import {
  Building2,
  MapPin,
  Briefcase,
  Shield,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  BadgeCheck,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────

interface ConsentData {
  id: string;
  status: string;
  expiresAt: string;
  referral: {
    recruiterNote?: string;
    recruiter: {
      name: string;
      headline?: string;
      isVerified: boolean;
    };
    mandate: {
      title: string;
      department?: string;
      location?: string;
      workModel?: string;
      referralRewardAmount?: number;
      referralRewardType?: string;
      currency?: string;
      organization: PublicOrganizationProfile & { name: string };
    };
  };
}

// ── Consent page ──────────────────────────────────────────────────

export default function ConsentPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();

  const [consent, setConsent] = useState<ConsentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState(false);
  const [result, setResult] = useState<{ accepted: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        // Public endpoint — no auth needed
        const res = await fetch(`${getClientApiUrl()}/api/v1/candidate/consents/${encodeURIComponent(token)}/preview`);
        if (res.ok) {
          const data = await res.json();
          setConsent(data);
        } else if (res.status === 404) {
          setError("This consent link is invalid or has already been used.");
        } else if (res.status === 410) {
          setError("This consent link has expired. Please ask the talent scout to send a new one.");
        } else {
          setError("Something went wrong. Please try again.");
        }
      } catch {
        setError("Unable to load consent details right now. Please check your connection and try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const handleRespond = async (accepted: boolean) => {
    setResponding(true);
    try {
      const res = await respondToConsent(token, accepted);
      setResult({ accepted, message: res.message });
    } catch (err: any) {
      setError(err.message || "Failed to submit response.");
    } finally {
      setResponding(false);
    }
  };

  if (loading) {
    return <BrandLoader message="Verifying referral request..." />;
  }

  if (error && !consent) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 to-emerald-50/50 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-md w-full p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-red-50 dark:bg-red-950/40 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="h-7 w-7 text-red-400" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">Link Unavailable</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{error}</p>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 to-emerald-50/50 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-md w-full p-8 text-center">
          <div className={cn(
            "w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4",
            result.accepted ? "bg-emerald-50 dark:bg-emerald-950/40" : "bg-slate-100 dark:bg-slate-800"
          )}>
            {result.accepted ? (
              <CheckCircle2 className="h-9 w-9 text-emerald-500" />
            ) : (
              <XCircle className="h-9 w-9 text-slate-400 dark:text-slate-500" />
            )}
          </div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">
            {result.accepted ? "You're In!" : "Response Recorded"}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{result.message}</p>
          {result.accepted && (
            <button
              onClick={() => router.push("/candidate/dashboard")}
              className="mt-6 w-full bg-emerald-700 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-emerald-800 transition-colors"
            >
              View Your Dashboard →
            </button>
          )}
        </div>
      </div>
    );
  }

  const { referral } = consent!;
  const { mandate, recruiter } = referral;
  const expiresDate = consent?.expiresAt ? new Date(consent.expiresAt) : null;
  const daysLeft = expiresDate
    ? Math.max(0, Math.ceil((expiresDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-emerald-50/20 to-teal-50/20 flex items-center justify-center p-4">
      <div className="max-w-lg w-full space-y-4">
        {/* Expires warning */}
        {daysLeft !== null && daysLeft <= 3 && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-sm text-amber-700 dark:text-amber-400 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            This invitation expires in {daysLeft} day{daysLeft !== 1 ? "s" : ""}
          </div>
        )}

        {/* Main card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
          {/* Top banner */}
          <div className="bg-gradient-to-r from-[#0E3F2B] to-[#047857] px-6 py-5 text-white">
            <div className="flex items-center gap-2 mb-3">
              <div className="h-8 w-8 rounded-lg bg-white/20 flex items-center justify-center">
                <Building2 className="h-4 w-4 text-white" />
              </div>
              <span className="font-semibold text-sm">{mandate.organization.name}</span>
            </div>
            <h1 className="text-xl font-bold leading-tight">{mandate.title}</h1>
            <div className="flex items-center gap-3 mt-2 text-emerald-100/90 text-xs">
              {mandate.department && <span>{mandate.department}</span>}
              {mandate.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3 w-3" />{mandate.location}
                </span>
              )}
              {mandate.workModel && (
                <span className="flex items-center gap-1">
                  <Briefcase className="h-3 w-3" />{mandate.workModel}
                </span>
              )}
            </div>
          </div>

          <div className="p-6 space-y-5">
            {/* Recruiter card */}
            <div className="bg-slate-50 dark:bg-slate-950 rounded-xl p-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-gradient-to-br from-teal-600 to-emerald-700 flex items-center justify-center text-white text-sm font-bold shrink-0">
                  {recruiter.name[0]}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{recruiter.name}</span>
                    {recruiter.isVerified && (
                      <BadgeCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    )}
                  </div>
                  {recruiter.headline && (
                    <p className="text-xs text-slate-400 dark:text-slate-500 truncate">{recruiter.headline}</p>
                  )}
                </div>
                <span className="text-xs text-slate-400 dark:text-slate-500 shrink-0">referred you</span>
              </div>
              {referral.recruiterNote && (
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 italic leading-relaxed border-l-2 border-emerald-200 dark:border-emerald-800 pl-3">
                  "{referral.recruiterNote}"
                </p>
              )}
            </div>

            {/* What you're consenting to */}
            <OrganizationOverviewCard
              organization={mandate.organization}
              variant="compact"
            />

            {/* Consent points */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">What you are consenting to</span>
              </div>
              <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
                {[
                  `Your profile and resume will be shared with ${mandate.organization.name}`,
                  "The talent scout will be credited if you are hired through this referral",
                  "You can withdraw this consent at any time before an offer is made",
                  "Your personal data will be handled per our Privacy Policy",
                ].map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 mt-0.5 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {consent && consent.status !== "PENDING" ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-4 py-4 text-center space-y-1.5">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {consent.status === "ACCEPTED"
                    ? "You have already accepted this referral."
                    : consent.status === "DECLINED"
                      ? "You have already declined this referral."
                      : "This referral consent link has expired."}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {consent.status === "EXPIRED"
                    ? "Ask the talent scout to resend a fresh referral link, or apply directly on the job board."
                    : "No further action is required."}
                </p>
              </div>
            ) : (
              <>
                {/* CTA buttons */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    onClick={() => handleRespond(false)}
                    disabled={responding}
                    className="py-3 rounded-xl border-2 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                  >
                    {responding ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : "Decline"}
                  </button>
                  <button
                    onClick={() => handleRespond(true)}
                    disabled={responding}
                    className="py-3 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 shadow-md hover:shadow-lg transition-all disabled:opacity-50"
                  >
                    {responding ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : "I Accept — Let's Go!"}
                  </button>
                </div>

                <p className="text-xs text-slate-400 dark:text-slate-500 text-center">
                  By clicking &quot;I Accept&quot;, you agree to our{" "}
                  <a href="/privacy-policy" className="underline text-emerald-700 dark:text-emerald-400">Privacy Policy</a> and{" "}
                  <a href="/terms-of-service" className="underline text-emerald-700 dark:text-emerald-400">Terms of Service</a>
                </p>
              </>
            )}
          </div>
        </div>

        {/* Branding */}
        <p className="text-center text-xs text-slate-400 dark:text-slate-500">
          Powered by <span className="font-semibold text-emerald-700 dark:text-emerald-400">QuestEdge</span>
        </p>
      </div>
    </div>
  );
}
