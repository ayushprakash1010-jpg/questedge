"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { getRecruiterDashboard } from "@/lib/marketplace-api";
import { MandateCard } from "@/components/marketplace/MandateCard";
import { useRouter } from "next/navigation";
import {
  TrendingUp,
  Users,
  CheckCircle2,
  IndianRupee,
  ArrowRight,
  AlertCircle,
  ChevronRight,
  Clock,
  Lock,
  Search,
  RefreshCw,
  Compass,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { KpiCard } from "@/components/shared/kpi-card";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { BrandLoader } from "@/components/ui/brand-loader";
import { Button } from "@/components/ui/button";
import { ErrorCard } from "@/components/ui/error-state";
import { TrustProfileCard } from "@/components/recruiter/trust-profile-card";
import { rampColor, useChartTheme } from "@/lib/chart-theme";
import { getReferralStatusMeta } from "@/lib/referral-status";

type ChartTab = "funnel" | "velocity";

function formatCompactInr(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "₹0";
  const abs = Math.abs(value);
  if (abs >= 1e7) return `₹${+(value / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `₹${+(value / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `₹${+(value / 1e3).toFixed(value % 1000 === 0 ? 0 : 1)}K`;
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

/** "GOLD" → "Gold" for tier enums rendered in copy. */
function formatTier(tier?: string): string {
  const value = (tier || "BRONZE").toLowerCase();
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// ── Referral conversion step (ordinal Evergreen ramp) ─────────────

function FunnelBar({
  label,
  value,
  max,
  color,
  conversionRate,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  conversionRate?: number;
}) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-2.5 sm:gap-3.5">
      <span className="w-24 shrink-0 truncate text-[13px] font-medium text-slate-700 sm:w-28 dark:text-slate-300">
        {label}
      </span>
      <div className="h-3 flex-1 overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
        <div
          className="h-full rounded transition-all duration-700"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className="w-8 shrink-0 text-right font-mono text-[13px] font-semibold tabular-nums text-slate-900 sm:w-9 dark:text-slate-100">
        {value}
      </span>
      <div className="hidden w-[76px] shrink-0 justify-end sm:flex">
        {conversionRate !== undefined && (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            {conversionRate}% pass
          </span>
        )}
      </div>
    </div>
  );
}

export default function RecruiterDashboardPage() {
  const router = useRouter();
  const chart = useChartTheme();
  const [dashboard, setDashboard] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [chartTab, setChartTab] = useState<ChartTab>("funnel");

  const loadDashboard = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setRefreshing(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      if (accessToken) setToken(accessToken);
      const data = await getRecruiterDashboard(accessToken);
      setDashboard(data);
    } catch (err: any) {
      if (err?.status === 400 || err?.status === 404 || err?.message?.includes("profile not found")) {
        setNeedsProfile(true);
      }
      console.error(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return <BrandLoader fullscreen={false} message="Loading talent scouts dashboard..." />;
  }

  if (needsProfile) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4">
        <div className="w-16 h-16 rounded-full bg-teal-50 flex items-center justify-center dark:bg-teal-950/60">
          <AlertCircle className="h-8 w-8 text-teal-700 dark:text-teal-300" />
        </div>
        <div className="text-center">
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Welcome to QuestEdge!</h2>
          <p className="text-slate-500 mt-1 text-sm dark:text-slate-400">
            Set up your talent scout profile to start discovering jobs and earning rewards.
          </p>
        </div>
        <Button onClick={() => router.push("/recruiter/profile")}>
          Set up my profile
        </Button>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4">
        <ErrorCard
          title="Couldn't load your dashboard"
          message="This is usually temporary. Your referrals and earnings are safe."
          onRetry={() => loadDashboard(true)}
          isRetrying={refreshing}
        />
      </div>
    );
  }

  const { stats, recentReferrals, topMandates, profile, funnel, rewardBreakdown, timeToHire } = dashboard;
  const totalReferrals = stats.totalReferrals;
  const hiredCount = funnel?.hired ?? timeToHire?.hiredCount ?? 0;
  const pendingConsents = stats.pendingConsents ?? 0;

  const funnelSteps = [
    { label: "Referred", value: funnel?.referred ?? totalReferrals },
    {
      label: "Consented",
      value: funnel?.consented ?? Math.max(0, totalReferrals - (stats.pendingConsents || 0)),
      conversionRate: funnel?.rates?.referredToConsented,
    },
    {
      label: "Screened",
      value: funnel?.screened ?? stats.activePipeline ?? 0,
      conversionRate: funnel?.rates?.consentedToScreened,
    },
    {
      label: "Interviewed",
      value: funnel?.interviewed ?? 0,
      conversionRate: funnel?.rates?.screenedToInterviewed,
    },
    {
      label: "Placed / hired",
      value: hiredCount,
      conversionRate: funnel?.rates?.interviewedToHired,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      {/* Workspace header + Trust Index (Paper 07) */}
      <div className="flex flex-col gap-5 md:flex-row md:items-stretch md:justify-between">
        <div className="flex min-w-0 flex-col justify-between gap-5">
          <div className="space-y-1.5">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-teal-700 dark:text-teal-300">
              Talent Scouts portal
            </span>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 md:text-3xl dark:text-slate-50">
              Welcome back, {profile?.name || "Partner"}
            </h1>
            <p className="max-w-xl text-sm text-slate-600 dark:text-slate-400">
              {profile?.headline ||
                "Discover high-reward mandates, refer top candidates, and track placements."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => router.push("/recruiter/discover")}>
              <Compass className="h-4 w-4" />
              Discover mandates
            </Button>
            <Button variant="outline" disabled={refreshing} onClick={() => loadDashboard(true)}>
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              Refresh
            </Button>
          </div>
        </div>

        <TrustProfileCard
          token={token || undefined}
          compact
          variant="header"
          onRefresh={() => loadDashboard(true)}
        />
      </div>

      {/* Primary KPI row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          title="Total earned"
          value={formatCompactInr(Number(stats.totalEarnings || 0))}
          subValue={
            (stats.pendingEarnings ?? 0) > 0
              ? `${formatCompactInr(Number(stats.pendingEarnings))} pending approval`
              : "Paid & approved rewards"
          }
          icon={<IndianRupee />}
          tone="neutral"
          onClick={() => router.push("/recruiter/earnings")}
        />
        <KpiCard
          title="Active pipeline"
          value={stats.activePipeline ?? 0}
          subValue={
            pendingConsents > 0
              ? `${pendingConsents} awaiting consent`
              : `${stats.activeMandates ?? 0} active mandate${stats.activeMandates === 1 ? "" : "s"}`
          }
          icon={<Users />}
          tone={pendingConsents > 0 ? "attention" : "neutral"}
          onClick={() => router.push("/recruiter/referrals")}
        />
        <KpiCard
          title="Placement rate"
          value={`${stats.placementSuccessRate || 0}%`}
          subValue={
            timeToHire?.avgDays
              ? `Avg ${timeToHire.avgDays}d to hire · ${hiredCount} placed`
              : `${formatTier(stats.reputationTier)} tier`
          }
          icon={<TrendingUp />}
          tone="neutral"
        />
        <KpiCard
          title="Total referrals"
          value={totalReferrals}
          subValue={`${formatTier(stats.reputationTier)} tier · all time`}
          icon={<CheckCircle2 />}
          tone="neutral"
          onClick={() => router.push("/recruiter/referrals")}
        />
      </div>

      {/* Main 2-column workspace: conversion (left) + recent referrals (right) */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <Card className="flex flex-col lg:col-span-7">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
            <div className="space-y-0.5">
              <CardTitle className="font-display text-base font-bold">Referral conversion</CardTitle>
              <p className="text-[13px] text-slate-500 dark:text-slate-400">
                {totalReferrals} referral{totalReferrals === 1 ? "" : "s"} · all time
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100/80 p-1 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setChartTab("funnel")}
                aria-pressed={chartTab === "funnel"}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-all",
                  chartTab === "funnel"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                Funnel
              </button>
              <button
                type="button"
                onClick={() => setChartTab("velocity")}
                aria-pressed={chartTab === "velocity"}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-all",
                  chartTab === "velocity"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                Velocity · 6m
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between pt-1">
            {chartTab === "funnel" ? (
              totalReferrals === 0 ? (
                <div className="flex min-h-[210px] flex-col items-center justify-center py-6 text-center">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No funnel activity yet</p>
                  <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                    Refer candidates to active mandates to track consent and interview conversion.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-4"
                    onClick={() => router.push("/recruiter/discover")}
                  >
                    Discover jobs
                  </Button>
                </div>
              ) : (
                <div className="flex flex-1 flex-col justify-evenly gap-4 py-1">
                  {funnelSteps.map((step, i) => (
                    <FunnelBar
                      key={step.label}
                      label={step.label}
                      value={step.value}
                      max={totalReferrals}
                      color={rampColor(chart.funnelRamp, i, funnelSteps.length)}
                      conversionRate={step.conversionRate}
                    />
                  ))}
                  <p className="border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Pass rate = share of the previous stage that moved forward.
                  </p>
                </div>
              )
            ) : (
              <div className="h-56 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={dashboard.monthlyReferrals || []}
                    margin={{ top: 10, right: 10, left: -24, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="scoutVelocityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={chart.primary} stopOpacity={chart.areaFillOpacity} />
                        <stop offset="95%" stopColor={chart.primary} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: chart.axisTick }}
                      dy={8}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: chart.axisTick }}
                    />
                    <CartesianGrid vertical={false} stroke={chart.grid} strokeDasharray="3 3" />
                    <Tooltip
                      cursor={{ stroke: chart.baseline, strokeWidth: 1 }}
                      contentStyle={{
                        borderRadius: "8px",
                        border: `1px solid ${chart.tooltip.border}`,
                        background: chart.tooltip.background,
                        boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.08)",
                      }}
                      labelStyle={{ fontWeight: "bold", color: chart.tooltip.label }}
                      itemStyle={{ color: chart.tooltip.label }}
                    />
                    <Area
                      type="monotone"
                      dataKey="count"
                      name="Referrals"
                      stroke={chart.primary}
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#scoutVelocityFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent referrals */}
        <Card className="flex flex-col overflow-hidden lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="font-display text-base font-bold">Recent referrals</CardTitle>
            <Link
              href="/recruiter/referrals"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          {pendingConsents > 0 && (
            <Link
              href="/recruiter/referrals"
              className="flex items-center gap-2.5 border-y border-amber-200 bg-amber-50 px-5 py-2.5 text-[13px] text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/60"
            >
              <Clock className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>
                <span className="font-semibold">
                  {pendingConsents} awaiting candidate consent
                </span>{" "}
                · shared only after approval
              </span>
            </Link>
          )}
          <CardContent className="flex-1 pt-3">
            {recentReferrals.length === 0 ? (
              <div className="flex h-full min-h-[190px] flex-col items-center justify-center py-6 text-center">
                <Users className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">No referrals yet</p>
                <p className="mb-3 mt-1 max-w-[220px] text-xs text-slate-500 dark:text-slate-400">
                  Browse active mandates and submit your first referral to start earning.
                </p>
                <Button size="sm" onClick={() => router.push("/recruiter/discover")}>
                  Browse mandates
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {recentReferrals.slice(0, 5).map((ref: any) => {
                  const statusConfig = getReferralStatusMeta(ref.status || "");
                  return (
                    <Link
                      key={ref.id}
                      href="/recruiter/referrals"
                      className="flex items-center gap-3 rounded-lg border border-slate-100 p-2.5 transition-colors hover:bg-mint-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-50 text-xs font-bold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                        {ref.candidateProfile?.name?.[0] ?? "?"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                          {ref.candidateProfile?.name}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {ref.mandate?.title}
                          {ref.mandate?.organization?.name ? ` · ${ref.mandate.organization.name}` : ""}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                          statusConfig.color
                        )}
                      >
                        {statusConfig.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Referral bounty earnings — payout breakdown */}
      {rewardBreakdown && (
        <div className="space-y-3.5 rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-[15px] font-bold text-slate-900 dark:text-slate-100">
                Referral bounty earnings
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-forest-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-forest-900 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Lock className="h-3 w-3" />
                Paid after company-confirmed tenure
              </span>
            </div>
            <Link
              href="/recruiter/earnings"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              Earnings <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-0 md:divide-x md:divide-slate-100 dark:md:divide-slate-800">
            <div className="md:pr-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Potential pool</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                ₹{Number(rewardBreakdown.potential || 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="md:px-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Pending approval</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                ₹{Number(rewardBreakdown.pendingApproval || 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="md:px-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Approved rewards</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-forest-900 dark:text-emerald-300">
                ₹{Number(rewardBreakdown.approved || 0).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="md:pl-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Avg / placement</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                ₹{Number(rewardBreakdown.avgPerHire || 0).toLocaleString("en-IN")}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Joined mandates (topMandates = the scout's ACTIVE participations) */}
      <div>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Your active mandates
            </h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400">
              Mandates you&apos;ve joined — refer candidates to earn
            </p>
          </div>
          <Link
            href="/recruiter/discover"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Browse more <ChevronRight className="h-3 w-3" />
          </Link>
        </div>

        {topMandates.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {topMandates.map((m: any) => (
              <MandateCard
                key={m.id}
                {...m}
                isJoined={true}
                viewAs="recruiter"
                onClick={(id) => router.push(`/recruiter/mandates/${id}`)}
                // "Joined" opens the mandate here. On Discover the same button leaves it.
                onJoin={(id) => router.push(`/recruiter/mandates/${id}`)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <Search className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No joined mandates yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Discover open roles with high referral bounties and start submitting candidates.
                </p>
              </div>
            </div>
            <Button size="sm" onClick={() => router.push("/recruiter/discover")} className="shrink-0">
              Discover high-reward jobs
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
