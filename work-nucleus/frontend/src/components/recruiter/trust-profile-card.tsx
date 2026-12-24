"use client";

import { useCallback, useState, useEffect } from "react";
import {
  getMyTrustProfile,
  submitVerificationRequest,
  TrustProfile,
} from "@/lib/marketplace-api";
import {
  ShieldCheck,
  Shield,
  Award,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Loader2,
  X,
  FileCheck,
  Percent,
  Calendar,
  Briefcase,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { toast } from "@/components/ui/toaster";
import { useFocusTrap } from "@/hooks/use-focus-trap";

const TIER_CONFIG: Record<
  string,
  { label: string; bg: string; text: string; border: string; glow: string }
> = {
  // Paper 05b trust tiers: Platinum moves off violet (purple is AI-only) to
  // Deep Forest; Gold uses dark-on-light so its label clears AA contrast.
  PLATINUM: {
    label: "Trust tier: Platinum",
    bg: "bg-forest-900 dark:bg-emerald-900",
    text: "text-white",
    border: "border-emerald-700",
    glow: "shadow-emerald-200",
  },
  GOLD: {
    label: "Trust tier: Gold",
    bg: "bg-amber-200 dark:bg-amber-500/20",
    text: "text-amber-900 dark:text-amber-200",
    border: "border-amber-300",
    glow: "shadow-amber-200",
  },
  SILVER: {
    label: "Trust tier: Silver",
    bg: "bg-slate-500 dark:bg-slate-600",
    text: "text-white",
    border: "border-slate-300",
    glow: "shadow-slate-200",
  },
  BRONZE: {
    label: "Trust tier: Bronze",
    bg: "bg-amber-800",
    text: "text-white",
    border: "border-amber-700",
    glow: "shadow-amber-100",
  },
  UNVERIFIED: {
    label: "Trust tier: Unverified",
    bg: "bg-slate-200 dark:bg-slate-700",
    text: "text-slate-700 dark:text-slate-200",
    border: "border-slate-300",
    glow: "shadow-none",
  },
};

export function TrustProfileCard({
  onRefresh,
  token: tokenProp,
  compact = false,
  variant = "light",
}: {
  onRefresh?: () => void;
  token?: string;
  compact?: boolean;
  /** `header` = light workspace card for the Talent Scout dashboard (Paper 07). */
  variant?: "light" | "glass" | "header";
}) {
  const [profile, setProfile] = useState<TrustProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(!compact);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [statement, setStatement] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");

  // Both must keep the same identity between renders. The trap starts over when its onClose
  // changes, which pulls focus out of the form on every keystroke.
  const closeModal = useCallback(() => setModalOpen(false), []);
  const closeBreakdown = useCallback(() => setExpanded(false), []);
  // The other variants open the breakdown in place, not in a window.
  const breakdownWindowOpen = expanded && (variant === "glass" || variant === "header");

  const modalRef = useFocusTrap({ isOpen: modalOpen, onClose: closeModal });
  const breakdownRef = useFocusTrap({ isOpen: breakdownWindowOpen, onClose: closeBreakdown });

  const fetchProfile = async (explicitToken?: string) => {
    try {
      setLoading(true);
      let authToken = explicitToken || tokenProp;
      if (!authToken) {
        const tokenRes = await fetch("/api/auth/token");
        if (tokenRes.ok) {
          const data = await tokenRes.json();
          authToken = data.accessToken;
        }
      }
      if (!authToken) {
        setLoading(false);
        return;
      }
      const res = await getMyTrustProfile(authToken);
      setProfile(res);
    } catch (err: any) {
      console.warn("Could not load trust profile:", err?.message || err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile(tokenProp);
  }, [tokenProp]);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (statement.trim().length < 20) {
      toast.error("Please provide at least 20 characters explaining your credentials.");
      return;
    }

    try {
      setSubmitting(true);
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();

      await submitVerificationRequest(accessToken, {
        statement: statement.trim(),
        linkedinUrl: linkedinUrl.trim() || undefined,
        companyName: companyName.trim() || undefined,
        evidenceUrls: evidenceUrl.trim() ? [evidenceUrl.trim()] : undefined,
      });

      toast.success("Verification request submitted for admin review.");
      setModalOpen(false);
      await fetchProfile();
      if (onRefresh) onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to submit verification request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    if (variant === "header") {
      return (
        <div className="h-[156px] w-full shrink-0 animate-pulse rounded-xl border border-slate-200/80 bg-white p-5 md:w-[400px] dark:border-slate-800 dark:bg-slate-900">
          <div className="h-4 w-28 rounded bg-slate-100 dark:bg-slate-800" />
          <div className="mt-4 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800" />
          <div className="mt-4 h-3.5 w-48 rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      );
    }
    if (variant === "glass") {
      return (
        <div className="h-[132px] w-full sm:w-[260px] rounded-xl bg-slate-900/85 ring-1 ring-white/10 p-4 animate-pulse" />
      );
    }
    return compact ? (
      <div className="h-12 w-full rounded-xl border border-slate-200/80 bg-white px-4 flex items-center gap-3 animate-pulse dark:border-slate-800 dark:bg-slate-900">
        <div className="h-6 w-6 rounded-lg bg-slate-100 dark:bg-slate-800" />
        <div className="h-3.5 w-48 rounded bg-slate-100 dark:bg-slate-800" />
      </div>
    ) : (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex items-center justify-center py-12 dark:border-slate-800 dark:bg-slate-900">
        <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-emerald-400" />
      </div>
    );
  }

  if (!profile) return null;

  const tier = TIER_CONFIG[profile.trustTier] || TIER_CONFIG.UNVERIFIED;

  const breakdownGrid = (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 relative">
      {/* 1. Placements */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 dark:bg-slate-800/60 dark:border-slate-700">
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1 dark:text-slate-400">
          <span className="font-medium flex items-center gap-1">
            <Briefcase className="w-3 h-3 text-emerald-700 dark:text-emerald-400" /> Placements
          </span>
          <span className="font-bold text-slate-800 tabular-nums dark:text-slate-100">
            {profile.trustBreakdown?.placements?.score ?? 0}%
          </span>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden dark:bg-slate-700">
          <div
            className="bg-emerald-600 h-full rounded-full transition-all duration-500 dark:bg-emerald-500"
            style={{
              width: `${profile.trustBreakdown?.placements?.score ?? 0}%`,
            }}
          />
        </div>
        <span className="text-[10px] text-slate-500 mt-1 block dark:text-slate-400">
          40% weight ({profile.hiredCount} {profile.hiredCount === 1 ? "hire" : "hires"})
        </span>
      </div>

      {/* 2. Tenure */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 dark:bg-slate-800/60 dark:border-slate-700">
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1 dark:text-slate-400">
          <span className="font-medium flex items-center gap-1">
            <Calendar className="w-3 h-3 text-forest-900 dark:text-emerald-300" /> Tenure
          </span>
          <span className="font-bold text-slate-800 tabular-nums dark:text-slate-100">
            {profile.trustBreakdown?.tenure?.score ?? 0}%
          </span>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden dark:bg-slate-700">
          <div
            className="bg-forest-900 h-full rounded-full transition-all duration-500 dark:bg-emerald-300"
            style={{
              width: `${profile.trustBreakdown?.tenure?.score ?? 0}%`,
            }}
          />
        </div>
        <span className="text-[10px] text-slate-500 mt-1 block dark:text-slate-400">
          20% weight ({profile.trustBreakdown?.tenure?.months ?? 0} mos)
        </span>
      </div>

      {/* 3. Consent Rate */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 dark:bg-slate-800/60 dark:border-slate-700">
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1 dark:text-slate-400">
          <span className="font-medium flex items-center gap-1">
            <Percent className="w-3 h-3 text-teal-700 dark:text-teal-300" /> Consent
          </span>
          <span className="font-bold text-slate-800 tabular-nums dark:text-slate-100">
            {profile.trustBreakdown?.consentRate?.rate ?? 0}%
          </span>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden dark:bg-slate-700">
          <div
            className="bg-teal-600 h-full rounded-full transition-all duration-500 dark:bg-teal-400"
            style={{
              width: `${profile.trustBreakdown?.consentRate?.score ?? 0}%`,
            }}
          />
        </div>
        <span className="text-[10px] text-slate-500 mt-1 block dark:text-slate-400">
          15% weight (Candidate opt-in)
        </span>
      </div>

      {/* 4. Verified Status */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 dark:bg-slate-800/60 dark:border-slate-700">
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1 dark:text-slate-400">
          <span className="font-medium flex items-center gap-1">
            <Shield className="w-3 h-3 text-amber-700 dark:text-amber-400" /> Identity
          </span>
          <span className="font-bold text-slate-800 tabular-nums dark:text-slate-100">
            {profile.isVerified ? "100%" : "0%"}
          </span>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden dark:bg-slate-700">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              profile.isVerified ? "bg-amber-500 w-full" : "w-0"
            }`}
          />
        </div>
        <span className="text-[10px] text-slate-500 mt-1 block dark:text-slate-400">
          15% weight ({profile.isVerified ? "Verified" : "Pending"})
        </span>
      </div>

      {/* 5. Completeness */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 col-span-2 md:col-span-1 dark:bg-slate-800/60 dark:border-slate-700">
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1 dark:text-slate-400">
          <span className="font-medium flex items-center gap-1">
            <FileCheck className="w-3 h-3 text-slate-600 dark:text-slate-300" /> Profile
          </span>
          <span className="font-bold text-slate-800 tabular-nums dark:text-slate-100">
            {profile.trustBreakdown?.profileCompleteness?.pct ?? 0}%
          </span>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden dark:bg-slate-700">
          <div
            className="bg-slate-600 h-full rounded-full transition-all duration-500 dark:bg-slate-400"
            style={{
              width: `${
                profile.trustBreakdown?.profileCompleteness?.score ?? 0
              }%`,
            }}
          />
        </div>
        <span className="text-[10px] text-slate-500 mt-1 block dark:text-slate-400">
          10% weight (Bio, Links, Skills)
        </span>
      </div>
    </div>
  );

  const profilePct = profile.trustBreakdown?.profileCompleteness?.pct ?? 0;

  return (
    <>
      {variant === "header" ? (
        <div className="w-full shrink-0 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs md:w-[400px] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-300" />
              Trust Index
            </span>
            <span className="flex items-baseline gap-0.5">
              <span className="font-display text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                {profile.trustScore}
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">/100</span>
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Trust Index"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={profile.trustScore}
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-700 dark:bg-emerald-500"
              style={{ width: `${Math.max(4, profile.trustScore)}%` }}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tier.bg} ${tier.text}`}>
                {tier.label}
              </span>
              {profile.isVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Verified
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  Identity pending
                </span>
              )}
              {profile.aiResumeEval && (
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                  AI CV {profile.aiResumeEval.readinessScore}/100
                </span>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400">Profile {profilePct}%</span>
            </div>
            <div className="flex items-center gap-3">
              {!profile.isVerified && (
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                >
                  Apply for badge
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
              >
                Breakdown <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Scored on five factors. Your placement tier is separate and only counts placements.
          </p>
        </div>
      ) : variant === "glass" ? (
        <div className="w-full md:w-auto">
          <div className="relative group">
            <div className="absolute -inset-0.5 rounded-xl bg-gradient-to-r from-emerald-500/30 to-teal-500/30 blur opacity-40 group-hover:opacity-70 transition duration-500" />
            <div className="relative rounded-xl bg-slate-900/85 backdrop-blur-md ring-1 ring-white/10 p-4 min-w-[250px]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Trust Index
                </span>
                <span className="text-sm font-bold text-emerald-300 tabular-nums">
                  {profile.trustScore}/100
                </span>
              </div>
              <div className="w-full h-2 bg-slate-700/80 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-700"
                  style={{ width: `${Math.max(4, profile.trustScore)}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-400 truncate max-w-[240px]">
                {tier.label} · {profile.isVerified ? "Verified" : "Identity Pending"} · Profile{" "}
                {profile.trustBreakdown?.profileCompleteness?.pct ?? 0}%
              </p>
              <div className="mt-2.5 flex items-center justify-between gap-3">
                {!profile.isVerified ? (
                  <button
                    type="button"
                    onClick={() => setModalOpen(true)}
                    className="text-xs text-emerald-400 hover:text-emerald-300 transition-colors inline-flex items-center gap-1 font-medium cursor-pointer"
                  >
                    Apply for Badge
                    <ChevronRight className="h-3 w-3" />
                  </button>
                ) : (
                  <span className="text-xs text-emerald-400 font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Verified
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  className="text-[11px] text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Breakdown
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : compact ? (
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs space-y-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Trust Index <span className="tabular-nums font-bold">{profile.trustScore}/100</span>
              </span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${tier.bg} ${tier.text}`}
              >
                {tier.label}
              </span>
              <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400">
                · Identity {profile.isVerified ? "Verified" : "Pending"} · Profile{" "}
                {profile.trustBreakdown?.profileCompleteness?.pct ?? 0}%
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {expanded ? "Hide score" : "Breakdown"}
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              {!profile.isVerified && (
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition-colors inline-flex items-center gap-1 dark:hover:bg-emerald-600"
                >
                  Apply for Badge
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {expanded && (
            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              {breakdownGrid}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6 relative overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          {/* Glow accent */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-teal-50 rounded-full blur-3xl -mr-20 -mt-20 opacity-60 pointer-events-none dark:bg-teal-950/40" />

          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-teal-50 rounded-xl border border-teal-100 text-teal-700 dark:bg-teal-950/60 dark:border-teal-900 dark:text-teal-300">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-lg text-slate-900 dark:text-slate-100">
                    Trust Profile & Quality Tier
                  </h3>
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full shadow-sm ${tier.bg} ${tier.text}`}
                  >
                    {tier.label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 dark:text-slate-400">
                  Dynamic 5-factor reputation composite weighted across placements, tenure & consent
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right">
                <span className="text-3xl font-extrabold text-slate-900 tabular-nums dark:text-slate-50">
                  {profile.trustScore}
                </span>
                <span className="text-xs text-slate-500 font-semibold dark:text-slate-400"> / 100</span>
                <span className="block text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                  Trust Index
                </span>
              </div>

              {!profile.isVerified && (
                <button
                  onClick={() => setModalOpen(true)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs transition-all flex items-center gap-1.5 dark:hover:bg-emerald-600"
                >
                  Apply for Badge
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {breakdownGrid}
        </div>
      )}

      {/* Trust Score Breakdown Modal for glass and header variants */}
      {breakdownWindowOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-label="Trust Index breakdown"
        >
          <div
            ref={breakdownRef}
            className="relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden dark:bg-slate-900 dark:border-slate-800"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-teal-50/60 dark:border-slate-800 dark:bg-teal-950/30">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Trust Index Breakdown ({profile.trustScore}/100)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tier.label} · Dynamic 5-factor reputation composite
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeBreakdown}
                aria-label="Close"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {breakdownGrid}
              {!profile.isVerified && (
                <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      setModalOpen(true);
                    }}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center gap-1 dark:hover:bg-emerald-600"
                  >
                    Apply for Badge <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Verification Application Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
        >
          <div
            ref={modalRef}
            className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden dark:bg-slate-900 dark:border-slate-800"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-teal-50/60 dark:border-slate-800 dark:bg-teal-950/30">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Apply for Talent Scout Verification
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Earn verified badges & higher placement credibility
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleApply} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Verification Statement *
                </label>
                <textarea
                  required
                  rows={4}
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                  placeholder="Outline your recruiting experience, industry specialization, notable placements, and track record (minimum 20 characters)..."
                  className="w-full text-xs rounded-lg border border-slate-300 p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  LinkedIn Profile URL
                </label>
                <input
                  type="url"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://linkedin.com/in/your-profile"
                  className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Agency / Employer Name
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Apex Talent Partners or Independent"
                  className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Portfolio or Proof URL (Optional)
                </label>
                <input
                  type="url"
                  value={evidenceUrl}
                  onChange={(e) => setEvidenceUrl(e.target.value)}
                  placeholder="https://portfolio.example.com"
                  className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || statement.trim().length < 20}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm disabled:opacity-50 flex items-center gap-2 dark:hover:bg-emerald-600"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    "Submit Application"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
