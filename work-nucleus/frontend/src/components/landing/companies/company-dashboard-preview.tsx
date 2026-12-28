"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardList,
  Clock,
  FileCheck,
  Lock,
  Plus,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { CHART_THEME, rampColor } from "@/lib/chart-theme";
import { formatCompactInr, formatInr } from "@/lib/currency";

export interface CompanyPreviewPerson {
  name: string;
  roleIndex: 0 | 1 | 2;
  stageIndex: number; // 1: In review, 2: Shortlisted, 3: Interview, 4: Offer
  source: string;
  note?: string;
  next?: string;
}

interface CompanyDashboardPreviewProps {
  roles: readonly string[];
  stages: readonly string[];
  people: CompanyPreviewPerson[];
  roleFilter: string;
  onRoleFilterChange: (role: string) => void;
  stageFilter: number;
  onStageFilterChange: (stage: number) => void;
  selectedIndex: number;
  onSelectPerson: (idx: number) => void;
  decisions: readonly [number, number, number];
  getInsight: (personIdx: number) => string;
  onReviewScreening: (personIdx: number) => void;
  onReset: () => void;
}

const ROLE_BOUNTIES = [25000, 35000, 30000] as const;
const ROLE_AVG_DAYS = [21, 29, 22] as const;

const HIRE_TREND = [
  { month: "Jul", avgDays: 33 },
  { month: "Aug", avgDays: 30 },
  { month: "Sep", avgDays: 28 },
  { month: "Oct", avgDays: 25 },
  { month: "Nov", avgDays: 22 },
  { month: "Dec", avgDays: 24 },
] as const;

const SAMPLE_INTERVIEWERS = [
  { name: "Riya Verma", interviews: 9, rating: "4.6", sla: "6h" },
  { name: "Arjun Mehta", interviews: 7, rating: "4.4", sla: "9h" },
  { name: "Neha Kulkarni", interviews: 5, rating: "4.8", sla: "4h" },
] as const;

const AI_SIGNALS = [
  {
    title: "Pending review queue",
    detail:
      "Prioritise candidates waiting in screening before scheduling next week’s panel slots.",
  },
  {
    title: "Scout referrals converting faster",
    detail:
      "Consented referrals reach interview in fewer steps than direct applications in this sample.",
  },
  {
    title: "Time to hire on track",
    detail:
      "24d average stays 11 days inside your 35-day hiring target across open roles.",
  },
] as const;

const AVATAR_TINTS = [
  "bg-emerald-100 text-emerald-800",
  "bg-teal-100 text-teal-800",
  "bg-amber-100 text-amber-800",
] as const;

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

function getStageBadgeClass(stageIndex: number) {
  if (stageIndex === 1) return "border-amber-200 bg-amber-50 text-amber-800";
  if (stageIndex === 2) return "border-teal-200 bg-teal-50 text-teal-800";
  if (stageIndex === 3) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  return "border-emerald-300 bg-emerald-100 text-emerald-800";
}

function AreaTrendSvg({
  data,
  unit,
  labelKey,
  valueKey,
}: {
  data: readonly Record<string, string | number>[];
  unit: string;
  labelKey: string;
  valueKey: string;
}) {
  const width = 560;
  const height = 200;
  const pad = { top: 24, right: 28, bottom: 28, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const vals = data.map((d) => Number(d[valueKey]));
  const maxVal = Math.max(40, Math.ceil((Math.max(...vals, 1) * 1.2) / 10) * 10);
  const ticks = [0, Math.round(maxVal / 2), maxVal];
  const points = data.map((d, idx) => {
    const x = pad.left + (idx / Math.max(data.length - 1, 1)) * plotW;
    const y = pad.top + plotH - (Number(d[valueKey]) / maxVal) * plotH;
    return { x, y, label: String(d[labelKey]), val: Number(d[valueKey]) };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-[175px] w-full"
      role="img"
      aria-label={`6-month ${valueKey} trend chart`}
    >
      <defs>
        <linearGradient id="companyPreviewArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={CHART_THEME.light.primary} stopOpacity={0.2} />
          <stop offset="100%" stopColor={CHART_THEME.light.primary} stopOpacity={0} />
        </linearGradient>
      </defs>
      {ticks.map((tick) => {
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
              x={pad.left - 10}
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
      <path d={areaPath} fill="url(#companyPreviewArea)" />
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
            {unit}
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

export function CompanyDashboardPreview({
  roles,
  stages,
  people,
  roleFilter,
  onRoleFilterChange,
  stageFilter,
  onStageFilterChange,
  selectedIndex,
  onSelectPerson,
  decisions,
  getInsight,
  onReviewScreening,
  onReset,
}: CompanyDashboardPreviewProps) {
  const [analyticsTab, setAnalyticsTab] = useState<"pipeline" | "velocity" | "team">("pipeline");
  const [actionTab, setActionTab] = useState<"queue" | "activity">("queue");
  const [insightsOpen, setInsightsOpen] = useState(false);

  const roleFilteredIndices = useMemo(
    () =>
      people
        .map((_, idx) => idx)
        .filter((idx) => !roleFilter || roles[people[idx].roleIndex] === roleFilter),
    [people, roleFilter, roles],
  );

  const pendingIndices = useMemo(
    () => roleFilteredIndices.filter((idx) => people[idx].stageIndex === 1),
    [roleFilteredIndices, people],
  );

  const offerCount = useMemo(
    () => roleFilteredIndices.filter((idx) => people[idx].stageIndex === 4).length,
    [roleFilteredIndices, people],
  );

  const selectedRoleIdx = roleFilter ? roles.indexOf(roleFilter) : -1;
  const activeMandates = selectedRoleIdx >= 0 ? 1 : roles.length;
  const avgDays =
    selectedRoleIdx >= 0 ? ROLE_AVG_DAYS[selectedRoleIdx] ?? 24 : 24;

  // Cumulative funnel bars matching the real Company dashboard's Pipeline chart
  const funnel = useMemo(() => {
    const total = roleFilteredIndices.length;
    const atOrPast = (stageIdx: number) =>
      roleFilteredIndices.filter((idx) => people[idx].stageIndex >= stageIdx).length;
    const raw = [
      { name: "Sourced", entered: total },
      { name: "In review", entered: atOrPast(1) },
      { name: "Shortlisted", entered: atOrPast(2) },
      { name: "Interview", entered: atOrPast(3) },
      { name: "Offer", entered: atOrPast(4) },
    ];
    return raw.map((stage, i) => {
      const next = raw[i + 1];
      const passRate =
        next && stage.entered > 0
          ? Math.round((next.entered / stage.entered) * 100)
          : undefined;
      return { ...stage, passRate };
    });
  }, [roleFilteredIndices, people]);

  const maxFunnel = Math.max(...funnel.map((s) => s.entered), 1);

  const sourcesSummary = useMemo(() => {
    return ["Scout referral", "Direct application"].map((source) => {
      const subset = roleFilteredIndices.filter((idx) => people[idx].source === source);
      const selected = subset.filter((idx) => people[idx].stageIndex === 4).length;
      return {
        source,
        candidates: subset.length,
        selected,
        rate: subset.length > 0 ? Math.round((selected / subset.length) * 100) : 0,
      };
    });
  }, [roleFilteredIndices, people]);

  const bountySummary = useMemo(() => {
    const referred = roleFilteredIndices
      .map((idx) => people[idx])
      .filter((p) => p.source === "Scout referral");
    const potential = referred
      .filter((p) => p.stageIndex <= 3)
      .reduce((sum, p) => sum + ROLE_BOUNTIES[p.roleIndex], 0);
    const pendingApproval = referred
      .filter((p) => p.stageIndex === 4)
      .reduce((sum, p) => sum + ROLE_BOUNTIES[p.roleIndex], 0);
    const paid = selectedRoleIdx >= 0 ? (selectedRoleIdx === 2 ? 30000 : 25000) : 55000;
    const approved = selectedRoleIdx === 1 ? 0 : 25000;
    const hires = Math.max(referred.filter((p) => p.stageIndex === 4).length + 1, 1);
    const avg = Math.round((paid + approved + pendingApproval) / hires);
    return { potential, pendingApproval, approved, paid, avg };
  }, [roleFilteredIndices, people, selectedRoleIdx]);

  const queueIndices = useMemo(() => {
    if (stageFilter === 0) return roleFilteredIndices;
    return roleFilteredIndices.filter((idx) => people[idx].stageIndex === stageFilter);
  }, [roleFilteredIndices, people, stageFilter]);

  const activePersonIdx = queueIndices.includes(selectedIndex)
    ? selectedIndex
    : queueIndices[0];
  const activePerson =
    activePersonIdx !== undefined ? people[activePersonIdx] : undefined;

  const aiSignals = useMemo(
    () => [
      AI_SIGNALS[0],
      AI_SIGNALS[1],
      {
        title: "Time to hire on track",
        detail: `${avgDays}d average stays ${Math.max(0, 35 - avgDays)} days inside your 35-day hiring target.`,
      },
    ],
    [avgDays],
  );

  const activityItems = useMemo(() => {
    const dynamic = decisions
      .map((decision, idx) => {
        if (!decision) return null;
        return {
          id: `decision-${idx}`,
          roleIndex: people[idx].roleIndex,
          type: "application" as const,
          title:
            decision === 2
              ? `Shortlisted ${people[idx].name} for ${roles[people[idx].roleIndex]}`
              : `Kept ${people[idx].name} in review`,
          time: "Just now",
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    const all = [
      ...dynamic,
      {
        id: "act-1",
        roleIndex: 0,
        type: "referral" as const,
        title: "New consented referral · Zoya Khan (Product Designer)",
        time: "18m ago",
      },
      {
        id: "act-2",
        roleIndex: 2,
        type: "application" as const,
        title: "Technical interview scheduled · Ria Bose",
        time: "2h ago",
      },
      {
        id: "act-3",
        roleIndex: 2,
        type: "referral" as const,
        title: "Offer accepted · Vikram Shah (Frontend Engineer)",
        time: "1d ago",
      },
    ];
    return selectedRoleIdx >= 0
      ? all.filter((item) => item.roleIndex === selectedRoleIdx)
      : all;
  }, [decisions, people, roles, selectedRoleIdx]);

  const setupSteps = [
    { label: "Create mandate", done: true },
    { label: "Configure stages", done: true },
    { label: "Next: Invite team", done: false, next: true },
    { label: "Review talent", done: true },
  ] as const;

  const kpis = [
    {
      title: "Active mandates",
      value: activeMandates,
      sub: `${activeMandates} open position${activeMandates === 1 ? "" : "s"}`,
      icon: Briefcase,
      attention: false,
      onClick: () => onStageFilterChange(0),
    },
    {
      title: "In pipeline",
      value: roleFilteredIndices.length,
      sub: `${offerCount} selected`,
      icon: Users,
      attention: false,
      onClick: () => {
        onStageFilterChange(0);
        setActionTab("queue");
      },
    },
    {
      title: "Pending reviews",
      value: pendingIndices.length,
      sub: pendingIndices.length > 0 ? "Requires review" : "All caught up",
      icon: FileCheck,
      attention: pendingIndices.length > 0,
      onClick: () => {
        onStageFilterChange(1);
        setActionTab("queue");
      },
    },
    {
      title: "Avg time to hire",
      value: `${avgDays}d`,
      sub: "Within 35d target",
      icon: Clock,
      attention: false,
      highlightSub: true,
    },
  ];

  const handleBarClick = (funnelIdx: number) => {
    // 0: Sourced -> all (0), 1..4 match stageIndex directly
    const nextStage = funnelIdx === 0 ? 0 : stageFilter === funnelIdx ? 0 : funnelIdx;
    onStageFilterChange(nextStage);
    setActionTab("queue");
  };

  return (
    <div className="mt-9 overflow-hidden rounded-[17px] border border-[#d6e3dd] bg-white text-[14px] shadow-[0_20px_50px_-24px_rgba(15,56,38,0.22)]">
      {/* Sample Frame Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dce8e3] bg-[#f8fafc] px-4 py-1.5 sm:px-5">
        <span className="flex items-center gap-2 text-[12px] font-semibold text-slate-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          Interactive sample · Studio Kite
        </span>
        <div className="flex w-full items-center justify-between gap-2.5 sm:w-auto sm:justify-end">
          <select
            id="company-demo-role-filter"
            name="companyDemoRole"
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              onRoleFilterChange(e.target.value);
              onStageFilterChange(0);
            }}
            className="cursor-pointer rounded-md border border-[#c9d8d1] bg-white px-2.5 py-0.5 text-[12px] font-medium text-slate-800"
          >
            <option value="">All open roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onReset}
            className="text-[12px] font-semibold text-[#047857] hover:underline hover:underline-offset-4"
          >
            Reset demo
          </button>
        </div>
      </div>

      {/* App Workspace Canvas — mirrors /dashboard */}
      <div className="space-y-3 bg-[#f8fafc]/75 p-3.5 sm:space-y-1.5 sm:px-5 sm:py-2">
        {/* Workspace Header */}
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-emerald-700">
                Studio Kite · Company portal
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Sample preview
              </span>
            </div>
            <h3
              className="text-[20px] font-extrabold leading-tight tracking-[-0.025em] text-slate-900 sm:text-[21px]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Welcome back, Aditya
            </h3>
            <p className="text-[12px] text-slate-600">
              Hiring overview across active mandates, candidate pipeline and referral bounties.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-800">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
              Live · 60s
            </span>
            <Link
              href="/auth/login?returnTo=/dashboard"
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New mandate
            </Link>
          </div>
        </div>

        {/* Workspace Setup Strip */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-1 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex w-full shrink-0 flex-col gap-1 sm:w-40">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-900">Workspace setup</span>
              <span className="font-mono font-semibold text-emerald-700">3/4</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-50">
              <div className="h-full w-3/4 rounded-full bg-emerald-600" />
            </div>
          </div>
          <div className="flex flex-1 flex-wrap items-center gap-1.5">
            {setupSteps.map((step) => (
              <span
                key={step.label}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] leading-tight ${
                  step.done
                    ? "border-transparent bg-slate-50 font-medium text-slate-500 line-through"
                    : "border-emerald-200 bg-emerald-50 font-semibold text-emerald-800"
                }`}
              >
                {step.done ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Circle className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                )}
                {step.label}
              </span>
            ))}
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            const Wrapper = kpi.onClick ? "button" : "div";
            return (
              <Wrapper
                key={kpi.title}
                {...(kpi.onClick ? { type: "button" as const, onClick: kpi.onClick } : {})}
                className={`rounded-xl border bg-white px-3 py-1.5 text-left shadow-xs transition-colors ${
                  kpi.attention
                    ? "border-amber-200 hover:border-amber-300"
                    : "border-slate-200/70 hover:border-emerald-200"
                } ${kpi.onClick ? "cursor-pointer" : ""}`}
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
                    kpi.attention
                      ? "font-medium text-amber-800"
                      : kpi.highlightSub
                        ? "font-medium text-emerald-700"
                        : "text-slate-500"
                  }`}
                >
                  {kpi.attention && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-600" aria-hidden="true" />
                  )}
                  <span className="truncate">{kpi.sub}</span>
                </p>
              </Wrapper>
            );
          })}
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid items-stretch gap-3 lg:grid-cols-12">
          {/* Left: Tabbed Analytics Card */}
          <div className="flex min-w-0 flex-col rounded-xl border border-slate-200/70 bg-white lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-1.5 sm:px-4">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-0.5">
                {[
                  { id: "pipeline" as const, label: "Pipeline" },
                  { id: "velocity" as const, label: "Time to hire" },
                  { id: "team" as const, label: "Sources & team" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={analyticsTab === tab.id}
                    onClick={() => setAnalyticsTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-all ${
                      analyticsTab === tab.id
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {analyticsTab === "pipeline" && (
                <span className="text-[11px] text-slate-500">
                  Click a stage to filter queue
                </span>
              )}
            </div>

            <div className="flex flex-1 flex-col justify-between p-3 sm:px-4 sm:py-2.5">
              {analyticsTab === "pipeline" && (
                <>
                  <div className="relative pt-2">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-6 top-2 flex flex-col justify-between"
                    >
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="w-full border-t border-dashed border-[#eef2f0]" />
                      ))}
                    </div>
                    <div className="relative grid h-[158px] grid-cols-5 items-end gap-2 sm:gap-5">
                      {funnel.map((stage, idx) => {
                        const pct = Math.max(
                          stage.entered > 0 ? 10 : 0,
                          Math.round((stage.entered / maxFunnel) * 100),
                        );
                        const active =
                          (idx === 0 && stageFilter === 0) ||
                          (idx > 0 && stageFilter === idx);
                        return (
                          <button
                            key={stage.name}
                            type="button"
                            onClick={() => handleBarClick(idx)}
                            aria-pressed={active}
                            className="group flex h-full flex-col items-center justify-end gap-1 focus-visible:outline-none"
                          >
                            <span
                              className="text-[11px] font-semibold leading-none text-slate-700"
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
                              {stage.entered}
                            </span>
                            <div className="flex h-[118px] w-full items-end justify-center">
                              <div
                                className={`w-full max-w-[78px] rounded-t-[5px] transition-all duration-300 ${
                                  active
                                    ? "ring-2 ring-emerald-500 ring-offset-2"
                                    : "group-hover:opacity-85"
                                }`}
                                style={{
                                  height: `${pct}%`,
                                  backgroundColor: rampColor(
                                    CHART_THEME.light.funnelRamp,
                                    idx,
                                    funnel.length,
                                  ),
                                }}
                              />
                            </div>
                            <span
                              className={`text-[11px] font-medium leading-tight ${
                                active ? "text-emerald-700 font-semibold" : "text-slate-500"
                              }`}
                            >
                              {stage.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pass-through strip */}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-t border-slate-100 pt-2">
                    {funnel.map((stage) => (
                      <div key={stage.name} className="flex shrink-0 items-center gap-1.5">
                        <div className="flex flex-col leading-tight">
                          <span className="text-[10px] font-medium text-slate-500">
                            {stage.name}
                          </span>
                          <span
                            className="text-[12px] font-semibold text-slate-800"
                            style={{ fontVariantNumeric: "tabular-nums" }}
                          >
                            {stage.entered}
                          </span>
                        </div>
                        {stage.passRate !== undefined && (
                          <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            {stage.passRate}% →
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {analyticsTab === "velocity" && (
                <div className="flex flex-1 flex-col justify-center">
                  <AreaTrendSvg
                    data={HIRE_TREND}
                    unit="d"
                    labelKey="month"
                    valueKey="avgDays"
                  />
                  <p className="mt-1.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    Monthly average days from consent or application to offer accepted (sample data).
                  </p>
                </div>
              )}

              {analyticsTab === "team" && (
                <div className="space-y-2.5">
                  <div className="overflow-x-auto rounded-lg border border-slate-100">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
                        <tr>
                          <th className="px-2 py-1.5 sm:px-3">Source</th>
                          <th className="px-2 py-1.5 text-right sm:px-3">
                            <span className="sm:hidden">Total</span>
                            <span className="hidden sm:inline">Candidates</span>
                          </th>
                          <th className="px-2 py-1.5 text-right sm:px-3">Selected</th>
                          <th className="px-2 py-1.5 text-right sm:px-3">Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sourcesSummary.map((s) => (
                          <tr key={s.source}>
                            <td className="px-2 py-1.5 font-medium text-slate-900 sm:px-3">{s.source}</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-700 sm:px-3">
                              {s.candidates}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-700 sm:px-3">
                              {s.selected}
                            </td>
                            <td className="px-2 py-1.5 text-right sm:px-3">
                              <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                {s.rate}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-slate-100">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
                        <tr>
                          <th className="px-2 py-1.5 sm:px-3">Interviewer</th>
                          <th className="px-2 py-1.5 text-right sm:px-3">
                            <span className="sm:hidden">Rounds</span>
                            <span className="hidden sm:inline">Interviews</span>
                          </th>
                          <th className="px-2 py-1.5 text-right sm:px-3">
                            <span className="sm:hidden">Rating</span>
                            <span className="hidden sm:inline">Avg rating</span>
                          </th>
                          <th className="px-2 py-1.5 text-right sm:px-3">
                            <span className="sm:hidden">SLA</span>
                            <span className="hidden sm:inline">Response SLA</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {SAMPLE_INTERVIEWERS.map((i) => (
                          <tr key={i.name}>
                            <td className="px-2 py-1.5 font-medium text-slate-900 sm:px-3">{i.name}</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-700 sm:px-3">
                              {i.interviews}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-700 sm:px-3">
                              {i.rating}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-700 sm:px-3">
                              {i.sla}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Action Center (To review / Activity) */}
          <div className="flex min-w-0 flex-col rounded-xl border border-slate-200/70 bg-white lg:col-span-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-1.5">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100/90 p-0.5">
                <button
                  type="button"
                  aria-pressed={actionTab === "queue"}
                  onClick={() => setActionTab("queue")}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition-all ${
                    actionTab === "queue"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <span>To review</span>
                  {pendingIndices.length > 0 && (
                    <span className="rounded-full bg-amber-100 px-1.5 py-0 font-mono text-[10px] font-semibold text-amber-800">
                      {pendingIndices.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-pressed={actionTab === "activity"}
                  onClick={() => setActionTab("activity")}
                  className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-all ${
                    actionTab === "activity"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Activity
                </button>
              </div>
              {actionTab === "queue" && stageFilter > 0 && (
                <button
                  type="button"
                  onClick={() => onStageFilterChange(0)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  {stages[stageFilter]}
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-1 flex-col gap-2 p-2.5">
              {actionTab === "queue" ? (
                <>
                  <div className="max-h-[168px] space-y-1.5 overflow-y-auto pr-0.5 sm:max-h-[120px]">
                    {queueIndices.length === 0 ? (
                      <p className="py-5 text-center text-[12px] text-slate-500">
                        No candidates in this stage.
                      </p>
                    ) : (
                      queueIndices.map((personIdx) => {
                        const p = people[personIdx];
                        const isSelected = personIdx === activePersonIdx;
                        return (
                          <button
                            key={p.name}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => onSelectPerson(personIdx)}
                            className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1 text-left transition-colors ${
                              isSelected
                                ? "border-emerald-200 bg-emerald-50/70"
                                : "border-slate-100 hover:bg-slate-50"
                            }`}
                          >
                            <span
                              className={`inline-grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold ${AVATAR_TINTS[personIdx % 3]}`}
                            >
                              {getInitials(p.name)}
                            </span>
                            <span className="min-w-0 flex-1 leading-tight">
                              <span className="block truncate text-[12px] font-semibold text-slate-900">
                                {p.name}
                              </span>
                              <span className="block truncate text-[10.5px] text-slate-500">
                                {roles[p.roleIndex]}
                              </span>
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getStageBadgeClass(p.stageIndex)}`}
                            >
                              {stages[p.stageIndex]}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {activePerson && activePersonIdx !== undefined && (
                    <div
                      aria-live="polite"
                      className="mt-auto rounded-lg border border-slate-200/80 bg-[#f8fafc] px-2.5 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[10.5px] font-semibold text-emerald-700">
                          {stages[activePerson.stageIndex]} · {activePerson.source}
                        </span>
                        {activePersonIdx < 3 && (
                          <a
                            href="#screening"
                            onClick={() => onReviewScreening(activePersonIdx)}
                            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-emerald-700 hover:underline hover:underline-offset-4"
                          >
                            Review
                            <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                      <p className="mt-0.5 text-[12.5px] font-bold leading-tight text-slate-900">
                        {activePerson.name}
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-slate-600">
                        {getInsight(activePersonIdx)}
                      </p>
                      <p className="mt-1 text-[11px] leading-snug text-slate-500">
                        <strong className="font-semibold text-slate-700">Next:</strong>{" "}
                        {activePerson.next ||
                          (activePerson.stageIndex === 2
                            ? "Schedule a portfolio interview."
                            : "Review the résumé against the role brief.")}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2">
                  {activityItems.map((act) => (
                    <div
                      key={act.id}
                      className="flex items-start gap-2.5 border-b border-slate-100 pb-2 last:border-0 last:pb-0"
                    >
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-50">
                        {act.type === "referral" ? (
                          <UserPlus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                        ) : (
                          <ClipboardList className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-medium leading-snug text-slate-700">
                          {act.title}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-500">{act.time}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* BountyStrip — mirrors /dashboard */}
        <div className="space-y-1 rounded-xl border border-slate-200/80 bg-white px-4 py-1.5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4
                className="text-[13px] font-bold text-slate-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Company referral bounties
              </h4>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-900">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Released after company-confirmed tenure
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
              { label: "Avg reward / hire", val: bountySummary.avg, color: "text-emerald-700" },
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

        {/* Collapsible AI Hiring Brief — purple strictly for AI */}
        <div className="rounded-xl border border-purple-100 bg-white">
          <button
            type="button"
            aria-expanded={insightsOpen}
            onClick={() => setInsightsOpen((prev) => !prev)}
            className="flex w-full items-center gap-2.5 px-4 py-1.5 text-left sm:px-5"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-700">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[12.5px] font-semibold text-slate-900">
                  AI hiring brief
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  {aiSignals.length} signals
                </span>
              </div>
              {!insightsOpen && (
                <p className="min-w-0 flex-1 truncate text-[11.5px] text-slate-500">
                  <span className="hidden text-slate-300 sm:inline" aria-hidden="true">· </span>
                  {aiSignals[0].title}: {aiSignals[0].detail}
                </p>
              )}
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                insightsOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>
          {insightsOpen && (
            <div className="grid gap-2.5 border-t border-purple-100/80 px-4 py-2.5 sm:grid-cols-3 sm:px-5">
              {aiSignals.map((sig) => (
                <div
                  key={sig.title}
                  className="rounded-lg border border-slate-100 bg-slate-50/80 p-2.5"
                >
                  <p className="text-[12px] font-semibold text-slate-800">{sig.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{sig.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
