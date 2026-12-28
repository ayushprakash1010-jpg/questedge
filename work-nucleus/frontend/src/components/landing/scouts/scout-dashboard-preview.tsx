"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  IndianRupee,
  Lock,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { CHART_THEME, rampColor } from "@/lib/chart-theme";
import { formatCompactInr, formatInr } from "@/lib/currency";
import styles from "@/components/landing/landing-marketing.module.css";

export interface ScoutPreviewJob {
  title: string;
  company: string;
  reward: number;
  contacts: readonly { name: string }[];
}

export interface ScoutPreviewRecord {
  name: string;
  jobIndex: number;
  status: number; // 0 Invite sent, 1 Accepted, 2 Interview, 3 Joined, 4 Approved, 5 Paid, 6 Declined
}

interface ScoutDashboardPreviewProps {
  jobs: readonly ScoutPreviewJob[];
  records: ScoutPreviewRecord[];
  states: readonly string[];
  timelineLabels: readonly string[];
  statusNotes: readonly string[];
  roleFilter: string;
  onRoleFilterChange: (role: string) => void;
  chosenName: string;
  onChooseName: (name: string) => void;
  onViewAsCandidate: (record: ScoutPreviewRecord, contactIdx: 0 | 1) => void;
  onReset: () => void;
}

const VELOCITY_TREND = [
  { month: "Jul", count: 1 },
  { month: "Aug", count: 2 },
  { month: "Sep", count: 1 },
  { month: "Oct", count: 3 },
  { month: "Nov", count: 2 },
  { month: "Dec", count: 2 },
] as const;

const TRUST_FACTORS = [
  { label: "Placements", score: 80, weight: "40%" },
  { label: "Tenure", score: 90, weight: "20%" },
  { label: "Consent rate", score: 80, weight: "15%" },
  { label: "Identity", score: 100, weight: "15%" },
  { label: "Profile", score: 90, weight: "10%" },
] as const;

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

function getScoutStatusBadge(status: number) {
  if (status === 0) return "border-amber-200 bg-amber-50 text-amber-800";
  if (status === 1) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === 2) return "border-teal-200 bg-teal-50 text-teal-800";
  if (status === 3) return "border-slate-200 bg-slate-100 text-slate-700";
  if (status === 4) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === 5) return "border-emerald-300 bg-emerald-100 text-emerald-800";
  return "border-rose-200 bg-rose-50 text-rose-700";
}

function getPlacementTier(placedCount: number) {
  if (placedCount >= 6) return "Gold";
  if (placedCount >= 3) return "Silver";
  if (placedCount >= 1) return "Bronze";
  return "Starter";
}

function VelocityAreaSvg() {
  const width = 520;
  const height = 185;
  const pad = { top: 22, right: 24, bottom: 28, left: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = 4;
  const points = VELOCITY_TREND.map((d, idx) => ({
    x: pad.left + (idx / (VELOCITY_TREND.length - 1)) * plotW,
    y: pad.top + plotH - (d.count / maxVal) * plotH,
    label: d.month,
    val: d.count,
  }));

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-[175px] w-full"
      role="img"
      aria-label="6-month referral velocity chart"
    >
      <defs>
        <linearGradient id="scoutPreviewArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor={CHART_THEME.light.primary} stopOpacity={0.2} />
          <stop offset="95%" stopColor={CHART_THEME.light.primary} stopOpacity={0} />
        </linearGradient>
      </defs>
      {[0, 2, 4].map((tick) => {
        const y = pad.top + plotH - (tick / maxVal) * plotH;
        return (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y}
              y2={y}
              stroke={CHART_THEME.light.grid}
              strokeDasharray="3 3"
            />
            <text
              x={pad.left - 8}
              y={y + 4}
              textAnchor="end"
              fontSize="11"
              fill={CHART_THEME.light.axisTick}
            >
              {tick}
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill="url(#scoutPreviewArea)" />
      <path
        d={linePath}
        fill="none"
        stroke={CHART_THEME.light.primary}
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {points.map((p) => (
        <g key={p.label}>
          <circle cx={p.x} cy={p.y} r="4" fill={CHART_THEME.light.primary} />
          <text
            x={p.x}
            y={p.y - 10}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill={CHART_THEME.light.labelInk}
          >
            {p.val}
          </text>
          <text
            x={p.x}
            y={height - 8}
            textAnchor="middle"
            fontSize="11"
            fill={CHART_THEME.light.axisTick}
          >
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function ScoutDashboardPreview({
  jobs,
  records,
  states,
  timelineLabels,
  statusNotes,
  roleFilter,
  onRoleFilterChange,
  chosenName,
  onChooseName,
  onViewAsCandidate,
  onReset,
}: ScoutDashboardPreviewProps) {
  const [chartTab, setChartTab] = useState<"funnel" | "velocity">("funnel");
  const [funnelFilter, setFunnelFilter] = useState<number | null>(null);
  const [trustOpen, setTrustOpen] = useState(false);

  const roleFiltered = useMemo(
    () =>
      records.filter((r) => !roleFilter || jobs[r.jobIndex].title === roleFilter),
    [records, roleFilter, jobs],
  );

  const awaitingConsent = roleFiltered.filter((r) => r.status === 0).length;
  const activePipeline = roleFiltered.filter((r) => r.status <= 2).length;
  const consented = roleFiltered.filter((r) => r.status >= 1 && r.status <= 5).length;
  const interviewed = roleFiltered.filter((r) => r.status >= 2 && r.status <= 5).length;
  const placed = roleFiltered.filter((r) => r.status >= 3 && r.status <= 5).length;
  const eligibleBase = roleFiltered.filter((r) => r.status !== 6).length;
  const placementRate =
    eligibleBase > 0 ? Math.round((placed / eligibleBase) * 100) : 0;

  const bountySummary = useMemo(() => {
    const sumBy = (pred: (r: ScoutPreviewRecord) => boolean) =>
      roleFiltered
        .filter(pred)
        .reduce((sum, r) => sum + jobs[r.jobIndex].reward, 0);
    const potential = sumBy((r) => r.status <= 2);
    const pendingApproval = sumBy((r) => r.status === 3);
    const approved = sumBy((r) => r.status === 4);
    const paid = sumBy((r) => r.status === 5);
    const avgPerHire =
      placed > 0 ? Math.round((pendingApproval + approved + paid) / placed) : 0;
    return { potential, pendingApproval, approved, paid, avgPerHire };
  }, [roleFiltered, jobs, placed]);

  const funnelSteps = useMemo(() => {
    const submitted = roleFiltered.length;
    const conv = (curr: number, prev: number) =>
      prev > 0 ? `${Math.round((curr / prev) * 100)}%` : "—";
    return [
      { id: 0, label: "Submitted", value: submitted, conversionRate: undefined },
      { id: 1, label: "Consented", value: consented, conversionRate: conv(consented, submitted) },
      { id: 2, label: "Interviewed", value: interviewed, conversionRate: conv(interviewed, consented) },
      { id: 3, label: "Placed", value: placed, conversionRate: conv(placed, interviewed) },
    ];
  }, [roleFiltered.length, consented, interviewed, placed]);

  const visibleReferrals = useMemo(() => {
    if (funnelFilter === null) return roleFiltered;
    if (funnelFilter === 0) return roleFiltered;
    if (funnelFilter === 1) return roleFiltered.filter((r) => r.status >= 1 && r.status <= 5);
    if (funnelFilter === 2) return roleFiltered.filter((r) => r.status >= 2 && r.status <= 5);
    return roleFiltered.filter((r) => r.status >= 3 && r.status <= 5);
  }, [roleFiltered, funnelFilter]);

  const activeRecord =
    visibleReferrals.find((r) => r.name === chosenName) ?? visibleReferrals[0];
  const activeJob = activeRecord ? jobs[activeRecord.jobIndex] : undefined;
  const activeContactIdx =
    activeRecord && activeJob
      ? activeJob.contacts.findIndex((c) => c.name === activeRecord.name)
      : -1;
  const timelineItems = activeRecord
    ? activeRecord.status === 6
      ? ["Private invite sent", "Invitation declined"]
      : timelineLabels.slice(0, activeRecord.status + 1)
    : [];

  return (
    <div className="mt-9 overflow-hidden rounded-[17px] border border-[#d6e3dd] bg-white text-[14px] shadow-[0_20px_50px_-24px_rgba(15,56,38,0.22)]">
      {/* Sample Frame Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dce8e3] bg-[#f8fafc] px-4 py-1.5 sm:px-5">
        <span className="flex items-center gap-2 text-[12px] font-semibold text-slate-700">
          <span className="h-2 w-2 rounded-full bg-teal-500" aria-hidden="true" />
          Interactive sample · Ayush’s dashboard
        </span>
        <div className="flex w-full items-center justify-between gap-2.5 sm:w-auto sm:justify-end">
          <select
            id="scout-demo-role-filter"
            name="scoutDemoRole"
            aria-label="Filter referrals by role"
            value={roleFilter}
            onChange={(e) => {
              onRoleFilterChange(e.target.value);
              setFunnelFilter(null);
            }}
            className="cursor-pointer rounded-md border border-[#c9d8d1] bg-white px-2.5 py-0.5 text-[12px] font-medium text-slate-800"
          >
            <option value="">All roles</option>
            {jobs.map((j) => (
              <option key={j.title} value={j.title}>
                {j.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setFunnelFilter(null);
              onReset();
            }}
            className="text-[12px] font-semibold text-[#047857] hover:underline hover:underline-offset-4"
          >
            Reset demo
          </button>
        </div>
      </div>

      {/* App Workspace Canvas — mirrors /recruiter/dashboard */}
      <div className="space-y-3 bg-[#f8fafc]/75 p-3.5 sm:space-y-1.5 sm:px-5 sm:py-2">
        {/* Workspace Header + Trust Index Card */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-0.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-teal-700">
              Talent Scouts portal
            </span>
            <div className="grid grid-cols-1 gap-y-0.5 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-x-3">
              <h3
                className="order-1 text-[20px] font-extrabold leading-tight tracking-[-0.025em] text-slate-900 sm:text-[21px]"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Welcome back, Ayush
              </h3>
              <Link
                href="/auth/login?returnTo=/recruiter/discover"
                className="order-3 mt-1.5 inline-flex h-7 w-fit items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-800 sm:order-2 sm:mt-0"
              >
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                Discover mandates
              </Link>
              <p className="order-2 max-w-lg text-[12px] text-slate-600 sm:order-3 sm:col-span-2">
                Discover high-reward mandates, refer top candidates, and track placements.
              </p>
            </div>
          </div>

          {/* Trust Index Header Card — mirrors TrustProfileCard variant="header" */}
          <div className="w-full shrink-0 rounded-xl border border-slate-200/80 bg-white px-3 py-2 shadow-xs md:w-[300px]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                Trust Index
              </span>
              <span
                className="text-[13px] font-bold text-emerald-700"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                86/100
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-[86%] rounded-full bg-emerald-600" />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 font-semibold leading-none text-amber-900">
                  Trust tier: Gold
                </span>
                <span className="text-slate-500">Profile 90%</span>
              </div>
              <button
                type="button"
                aria-expanded={trustOpen}
                onClick={() => setTrustOpen((prev) => !prev)}
                className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Breakdown
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${trustOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
            </div>
            {trustOpen && (
              <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                {TRUST_FACTORS.map((f) => (
                  <div key={f.label} className="grid grid-cols-[1fr_auto] items-center gap-2 text-[11px]">
                    <span className="text-slate-600">
                      {f.label} <span className="text-slate-400">({f.weight})</span>
                    </span>
                    <span className="font-mono font-semibold text-slate-800">{f.score}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[
            {
              title: "Total earned",
              value: formatCompactInr(bountySummary.approved + bountySummary.paid),
              sub:
                bountySummary.pendingApproval > 0
                  ? `${formatCompactInr(bountySummary.pendingApproval)} pending`
                  : "Paid & approved",
              icon: IndianRupee,
              attention: false,
            },
            {
              title: "Active pipeline",
              value: activePipeline,
              sub:
                awaitingConsent > 0
                  ? `${awaitingConsent} awaiting consent`
                  : roleFilter
                    ? "1 active mandate"
                    : `${jobs.length} active mandates`,
              icon: Users,
              attention: awaitingConsent > 0,
            },
            {
              title: "Placement rate",
              value: `${placementRate}%`,
              sub: placed > 0 ? `${placed} placed · avg 26d` : "No placements yet",
              icon: TrendingUp,
              attention: false,
            },
            {
              title: "Total referrals",
              value: roleFiltered.length,
              sub: `Tier: ${getPlacementTier(placed)}`,
              icon: CheckCircle2,
              attention: false,
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.title}
                className={`rounded-xl border bg-white px-3 py-1.5 shadow-xs ${
                  kpi.attention ? "border-amber-200" : "border-slate-200/70"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="min-h-[28px] text-[11px] font-medium leading-tight text-slate-600 sm:min-h-0">
                      {kpi.title}
                    </p>
                    <p
                      className="mt-1 text-[21px] font-bold leading-none tracking-tight text-slate-900 sm:text-[22px]"
                      style={{
                        fontFamily: "var(--font-display)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {kpi.value}
                    </p>
                  </div>
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      kpi.attention
                        ? "bg-amber-100 text-amber-700"
                        : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
                <p
                  className={`mt-1 flex items-center gap-1.5 text-[11px] ${
                    kpi.attention ? "font-medium text-amber-800" : "text-slate-500"
                  }`}
                >
                  {kpi.attention && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-600" aria-hidden="true" />
                  )}
                  <span className="truncate">{kpi.sub}</span>
                </p>
              </div>
            );
          })}
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid items-stretch gap-3 lg:grid-cols-12">
          {/* Left: Referral Conversion */}
          <div className="flex min-w-0 flex-col rounded-xl border border-slate-200/70 bg-white lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2 sm:px-4">
              <div>
                <h4
                  className="text-[14px] font-bold leading-tight text-slate-900"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Referral conversion
                </h4>
                <p className="text-[11px] text-slate-500">
                  {roleFiltered.length} referral{roleFiltered.length === 1 ? "" : "s"} · sample view
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-0.5">
                {[
                  { id: "funnel" as const, label: "Funnel" },
                  { id: "velocity" as const, label: "Velocity · 6m" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={chartTab === tab.id}
                    onClick={() => setChartTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-all ${
                      chartTab === tab.id
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-1 flex-col justify-between p-3 sm:px-4 sm:py-2.5">
              {chartTab === "funnel" ? (
                <>
                  <div className="flex flex-1 flex-col justify-evenly gap-1.5 py-0.5">
                    {funnelSteps.map((step, i) => {
                      const pct =
                        roleFiltered.length > 0
                          ? Math.round((step.value / roleFiltered.length) * 100)
                          : 0;
                      const isActive = funnelFilter === step.id;
                      return (
                        <button
                          key={step.label}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() =>
                            setFunnelFilter((prev) => (prev === step.id ? null : step.id))
                          }
                          className={`rounded-lg px-2 py-1 text-left transition-colors ${
                            isActive ? "bg-emerald-50 ring-1 ring-emerald-200" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2 text-[12px]">
                            <span className="font-medium text-slate-700">{step.label}</span>
                            <span className="flex items-center gap-2">
                              {step.conversionRate && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  {step.conversionRate}
                                </span>
                              )}
                              <strong
                                className="font-semibold text-slate-900"
                                style={{ fontVariantNumeric: "tabular-nums" }}
                              >
                                {step.value}
                              </strong>
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: rampColor(
                                  CHART_THEME.light.funnelRamp,
                                  i,
                                  funnelSteps.length,
                                ),
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
                    Pass rate = share of the previous stage that moved forward. Click a row to filter referrals.
                  </p>
                </>
              ) : (
                <div className="flex flex-1 flex-col justify-center">
                  <VelocityAreaSvg />
                  <p className="mt-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    Monthly referrals sent across your active mandates (sample data).
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right: Recent Referrals */}
          <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200/70 bg-white lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2">
              <h4
                className="text-[14px] font-bold leading-tight text-slate-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Recent referrals
              </h4>
              {funnelFilter !== null && (
                <button
                  type="button"
                  onClick={() => setFunnelFilter(null)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  {funnelSteps[funnelFilter]?.label}
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {awaitingConsent > 0 && (
              <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-1 text-[11px] text-amber-900">
                <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  <strong className="font-semibold">
                    {awaitingConsent} awaiting candidate consent
                  </strong>{" "}
                  · shared only after approval
                </span>
              </div>
            )}

            <div className="flex flex-1 flex-col gap-1.5 p-2">
              <div className="max-h-[168px] space-y-1.5 overflow-y-auto pr-0.5 sm:max-h-[120px]">
                {visibleReferrals.length === 0 ? (
                  <p className="py-5 text-center text-[12px] text-slate-500">
                    No referrals match this filter.
                  </p>
                ) : (
                  visibleReferrals.map((rec) => {
                    const isSelected = activeRecord?.name === rec.name;
                    const job = jobs[rec.jobIndex];
                    return (
                      <button
                        key={rec.name}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onChooseName(rec.name)}
                        className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1 text-left transition-colors ${
                          isSelected
                            ? "border-emerald-200 bg-emerald-50/70"
                            : "border-slate-100 hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[10px] font-bold uppercase text-teal-700">
                          {getInitials(rec.name)}
                        </span>
                        <span className="min-w-0 flex-1 leading-tight">
                          <span className="block truncate text-[12px] font-semibold text-slate-900">
                            {rec.name}
                          </span>
                          <span className="block truncate text-[10.5px] text-slate-500">
                            {job.title} · {job.company}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getScoutStatusBadge(rec.status)}`}
                        >
                          {states[rec.status]}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              {activeRecord && activeJob && (
                <div
                  aria-live="polite"
                  className="mt-auto rounded-lg border border-slate-200/80 bg-[#f8fafc] px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-emerald-700">
                      {states[activeRecord.status]} · {activeJob.company}
                    </span>
                    <span
                      className="text-[10.5px] font-semibold text-slate-800"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {activeRecord.status === 6
                        ? "Closed"
                        : `${
                            activeRecord.status === 5
                              ? "Paid"
                              : activeRecord.status === 4
                                ? "Pending payout"
                                : "Potential"
                          } · ${formatInr(activeJob.reward)}`}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p className="text-[12.5px] font-bold leading-tight text-slate-900">
                      {activeRecord.name}
                    </p>
                    {activeRecord.status === 0 && activeContactIdx >= 0 && (
                      <a
                        href="#referrals"
                        onClick={() =>
                          onViewAsCandidate(activeRecord, activeContactIdx as 0 | 1)
                        }
                        className="shrink-0 text-[11px] font-semibold text-emerald-700 hover:underline hover:underline-offset-4"
                      >
                        View as candidate
                      </a>
                    )}
                  </div>
                  <ol className={`${styles.timeline} !my-1 !gap-1 text-[10.5px] leading-snug`}>
                    {timelineItems.map((label) => (
                      <li key={label} className={styles.timelineItem}>
                        {label}
                      </li>
                    ))}
                  </ol>
                  <p className="text-[11px] leading-snug text-slate-600">
                    {statusNotes[activeRecord.status]}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* BountyStrip — mirrors /recruiter/dashboard */}
        <div className="space-y-1 rounded-xl border border-slate-200/80 bg-white px-4 py-1.5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4
                className="text-[13px] font-bold text-slate-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Referral bounty earnings
              </h4>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-900">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Paid after company-confirmed tenure
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              Sample amounts
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-5 lg:gap-0 lg:divide-x lg:divide-slate-100">
            {[
              { label: "Potential pool", val: bountySummary.potential, color: "text-slate-900" },
              { label: "Pending approval", val: bountySummary.pendingApproval, color: "text-amber-700" },
              { label: "Approved rewards", val: bountySummary.approved, color: "text-emerald-900" },
              { label: "Paid", val: bountySummary.paid, color: "text-emerald-900" },
              { label: "Avg / placement", val: bountySummary.avgPerHire, color: "text-emerald-700" },
            ].map((col) => (
              <div key={col.label} className="lg:px-5 lg:first:pl-0 lg:last:pr-0">
                <dt className="text-[11px] text-slate-500">{col.label}</dt>
                <dd
                  className={`mt-0.5 font-mono text-[14px] font-semibold leading-tight tabular-nums ${col.color}`}
                  title={formatInr(col.val)}
                >
                  {formatCompactInr(col.val)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
