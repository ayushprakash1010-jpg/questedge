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
  Search,
  RefreshCw,
  Compass,
  Sparkles,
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
import { TrustProfileCard } from "@/components/recruiter/trust-profile-card";

type ChartTab = "funnel" | "velocity";

function formatCompactInr(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "₹0";
  const abs = Math.abs(value);
  if (abs >= 1e7) return `₹${+(value / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `₹${+(value / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `₹${+(value / 1e3).toFixed(value % 1000 === 0 ? 0 : 1)}K`;
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

// ── Referral status step ──────────────────────────────────────────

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
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600 font-medium">{label}</span>
        <div className="flex items-center gap-2">
          {conversionRate !== undefined && (
            <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
              {conversionRate}% pass
            </span>
          )}
          <span className="font-bold text-slate-900 tabular-nums">{value}</span>
        </div>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

// ── Status badge ──────────────────────────────────────────────────

import { getReferralStatusMeta } from "@/lib/referral-status";

export default function RecruiterDashboardPage() {
  const router = useRouter();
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
        <div className="w-16 h-16 rounded-full bg-sky-50 flex items-center justify-center">
          <AlertCircle className="h-8 w-8 text-sky-500" />
        </div>
        <div className="text-center">
          <h2 className="text-xl font-bold text-slate-900">Welcome to QuestEdge!</h2>
          <p className="text-slate-500 mt-1 text-sm">Set up your talent scout profile to start discovering jobs and earning rewards.</p>
        </div>
        <Button onClick={() => router.push("/recruiter/profile")}>
          Set Up My Profile
        </Button>
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-3">
        <AlertCircle className="h-10 w-10 text-slate-300" />
        <p className="text-slate-500">Unable to load dashboard.</p>
      </div>
    );
  }

  const { stats, recentReferrals, topMandates, profile, funnel, rewardBreakdown, timeToHire } = dashboard;
  const totalReferrals = stats.totalReferrals;
  const hiredCount = funnel?.hired ?? timeToHire?.hiredCount ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      {/* Dark Sky/Cyan Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-slate-900 px-6 pt-7 pb-12 md:pt-8 md:pb-14 shadow-md">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-sky-500/20 via-slate-900 to-slate-900" />
        <div className="absolute -left-20 -top-20 h-[260px] w-[260px] rounded-full bg-sky-500/15 blur-[80px]" />
        <div className="absolute right-0 bottom-0 h-[180px] w-[180px] rounded-full bg-cyan-500/10 blur-[60px]" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/30">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <span className="text-sky-400 text-xs font-bold uppercase tracking-wider">
                Talent Scouts Portal
              </span>
            </div>

            <div>
              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white">
                Welcome back,{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-sky-400 to-cyan-300">
                  {profile?.name || "Partner"}
                </span>{" "}
                👋
              </h1>
              <p className="mt-1 text-slate-400 text-sm max-w-xl">
                {profile?.headline ||
                  "Discover high-reward mandates, refer top candidates, and track placements."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => router.push("/recruiter/discover")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" />
                Discover Mandates
              </button>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => loadDashboard(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                Refresh
              </button>
            </div>
          </div>

          {/* Glassmorphic Trust Index Card */}
          <TrustProfileCard
            token={token || undefined}
            compact
            variant="glass"
            onRefresh={() => loadDashboard(true)}
          />
        </div>
      </div>

      {/* Primary KPI row */}
      <div className="relative z-10 -mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4 px-2 sm:px-4">
        <KpiCard
          title="Total Earned"
          value={formatCompactInr(Number(stats.totalEarnings || 0))}
          subValue={
            (stats.pendingEarnings ?? 0) > 0
              ? `${formatCompactInr(Number(stats.pendingEarnings))} pending pipeline`
              : "Paid & approved rewards"
          }
          icon={<IndianRupee />}
          accent="emerald"
          onClick={() => router.push("/recruiter/earnings")}
        />
        <KpiCard
          title="Active Pipeline"
          value={stats.activePipeline ?? 0}
          subValue={
            (stats.pendingConsents ?? 0) > 0
              ? `${stats.pendingConsents} awaiting consent`
              : `${stats.activeMandates ?? 0} active mandate${stats.activeMandates === 1 ? "" : "s"}`
          }
          icon={<Users />}
          accent="cyan"
          onClick={() => router.push("/recruiter/referrals")}
        />
        <KpiCard
          title="Placement Rate"
          value={`${stats.placementSuccessRate || 0}%`}
          subValue={
            timeToHire?.avgDays
              ? `Avg ${timeToHire.avgDays}d to hire · ${hiredCount} placed`
              : `${stats.reputationTier || "BRONZE"} tier`
          }
          icon={<TrendingUp />}
          accent="purple"
        />
        <KpiCard
          title="Total Referrals"
          value={totalReferrals}
          subValue={`${stats.reputationTier || "BRONZE"} tier · All time`}
          icon={<CheckCircle2 />}
          accent="amber"
          onClick={() => router.push("/recruiter/referrals")}
        />
      </div>

      {/* Main 2-Column Workspace: Tabbed Analytics (left) + Recent Referrals (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Card className="lg:col-span-7 flex flex-col">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100/80 p-1">
              <button
                type="button"
                onClick={() => setChartTab("funnel")}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-all",
                  chartTab === "funnel"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                Conversion Funnel
              </button>
              <button
                type="button"
                onClick={() => setChartTab("velocity")}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-all",
                  chartTab === "velocity"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                Velocity (6m)
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between pt-1">
            {chartTab === "funnel" ? (
              totalReferrals === 0 ? (
                <div className="flex min-h-[210px] flex-col items-center justify-center text-center py-6">
                  <p className="text-sm font-semibold text-slate-800">No funnel activity yet</p>
                  <p className="mt-1 max-w-xs text-xs text-slate-500">
                    Refer candidates to active mandates to track consent and interview conversion.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-4 text-sky-600 border-sky-200 hover:bg-sky-50"
                    onClick={() => router.push("/recruiter/discover")}
                  >
                    Discover Jobs
                  </Button>
                </div>
              ) : (
                <div className="space-y-3.5 py-1">
                  <FunnelBar
                    label="1. Referred"
                    value={funnel?.referred ?? totalReferrals}
                    max={totalReferrals}
                    color="bg-cyan-500"
                  />
                  <FunnelBar
                    label="2. Consented"
                    value={funnel?.consented ?? Math.max(0, totalReferrals - (stats.pendingConsents || 0))}
                    max={totalReferrals}
                    color="bg-sky-500"
                    conversionRate={funnel?.rates?.referredToConsented}
                  />
                  <FunnelBar
                    label="3. Screened"
                    value={funnel?.screened ?? stats.activePipeline ?? 0}
                    max={totalReferrals}
                    color="bg-indigo-500"
                    conversionRate={funnel?.rates?.consentedToScreened}
                  />
                  <FunnelBar
                    label="4. Interviewed"
                    value={funnel?.interviewed ?? 0}
                    max={totalReferrals}
                    color="bg-purple-500"
                    conversionRate={funnel?.rates?.screenedToInterviewed}
                  />
                  <FunnelBar
                    label="5. Placed / Hired"
                    value={hiredCount}
                    max={totalReferrals}
                    color="bg-emerald-500"
                    conversionRate={funnel?.rates?.interviewedToHired}
                  />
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
                      <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      dy={8}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: "#64748b" }}
                    />
                    <CartesianGrid vertical={false} stroke="#f1f5f9" strokeDasharray="3 3" />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "8px",
                        border: "1px solid #e2e8f0",
                        boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.08)",
                      }}
                      labelStyle={{ fontWeight: "bold", color: "#0f172a" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="count"
                      name="Referrals"
                      stroke="#0ea5e9"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorCount)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent referrals */}
        <Card className="lg:col-span-5 flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">Recent Referrals</CardTitle>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push("/recruiter/referrals")}
              className="h-8 text-xs text-sky-600"
            >
              View all <ArrowRight className="ml-1 h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="flex-1">
            {recentReferrals.length === 0 ? (
              <div className="flex h-full min-h-[190px] flex-col items-center justify-center py-6 text-center">
                <Users className="h-8 w-8 text-slate-300 mb-2" />
                <p className="text-sm font-medium text-slate-800">No referrals yet</p>
                <p className="text-xs text-slate-500 mt-1 mb-3 max-w-[220px]">
                  Browse active mandates and submit your first referral to start earning.
                </p>
                <Button size="sm" onClick={() => router.push("/recruiter/discover")}>
                  Browse Mandates
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5 pt-1">
                {recentReferrals.slice(0, 5).map((ref: any) => {
                  const statusConfig = getReferralStatusMeta(ref.status || "");
                  return (
                    <Link
                      key={ref.id}
                      href="/recruiter/referrals"
                      className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-100 hover:bg-slate-50 transition-colors"
                    >
                      <div className="h-8 w-8 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600 text-xs font-bold shrink-0">
                        {ref.candidateProfile?.name?.[0] ?? "?"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-800 truncate">
                          {ref.candidateProfile?.name}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {ref.mandate?.title}
                          {ref.mandate?.organization?.name ? ` · ${ref.mandate.organization.name}` : ""}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "text-[11px] font-medium border rounded-full px-2.5 py-0.5 shrink-0",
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

      {/* Slim Single-Row Payout Breakdown Bar */}
      {rewardBreakdown && (
        <div className="grid grid-cols-2 md:grid-cols-5 items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-xs">
          <div>
            <p className="text-[11px] text-slate-500 font-medium">Potential Pool</p>
            <p className="text-sm font-semibold text-slate-800 mt-0.5 tabular-nums">
              ₹{Number(rewardBreakdown.potential || 0).toLocaleString("en-IN")}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 font-medium">Pending Approval</p>
            <p className="text-sm font-semibold text-amber-600 mt-0.5 tabular-nums">
              ₹{Number(rewardBreakdown.pendingApproval || 0).toLocaleString("en-IN")}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 font-medium">Approved Rewards</p>
            <p className="text-sm font-semibold text-indigo-600 mt-0.5 tabular-nums">
              ₹{Number(rewardBreakdown.approved || 0).toLocaleString("en-IN")}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 font-medium">Avg / Placement</p>
            <p className="text-sm font-semibold text-emerald-600 mt-0.5 tabular-nums">
              ₹{Number(rewardBreakdown.avgPerHire || 0).toLocaleString("en-IN")}
            </p>
          </div>
          <div className="col-span-2 md:col-span-1 flex md:justify-end">
            <Link
              href="/recruiter/earnings"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-sky-600"
            >
              Earnings <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* Active Mandates */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-800">My Active Mandates</h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/recruiter/discover")}
            className="h-8 text-xs text-sky-600"
          >
            Browse more <ChevronRight className="ml-1 h-3 w-3" />
          </Button>
        </div>

        {topMandates.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {topMandates.map((m: any) => (
              <MandateCard
                key={m.id}
                {...m}
                isJoined={true}
                viewAs="recruiter"
                onClick={(id) => router.push(`/recruiter/mandates/${id}`)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                <Search className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">No joined mandates yet</p>
                <p className="text-xs text-slate-500">
                  Discover open roles with high referral bounties and start submitting candidates.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => router.push("/recruiter/discover")}
              className="shrink-0 bg-sky-600 hover:bg-sky-700 text-white"
            >
              Discover High-Reward Jobs
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
