"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  IndianRupee,
  Users,
  ShieldCheck,
  Briefcase,
  GraduationCap,
  MapPin,
  ShieldAlert,
  Download,
  Calendar,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/ui/brand-loader";
import { Progress } from "@/components/ui/progress";
import { readResponseError } from "@/lib/api";

interface CostByType {
  type: string;
  paise: number;
}

interface CostReportData {
  currency: string;
  totalPaise: number;
  totalRupees: number;
  byType: CostByType[];
  candidatesCount: number;
}

const CHECK_TYPE_META: Record<
  string,
  { label: string; icon: React.ElementType; color: string; bg: string }
> = {
  PAN: {
    label: "PAN Verification",
    icon: ShieldCheck,
    color: "text-forest-900 dark:text-emerald-300",
    bg: "bg-forest-50 dark:bg-emerald-950/40 border-forest-200 dark:border-emerald-800",
  },
  AADHAAR: {
    label: "Aadhaar Identity",
    icon: ShieldCheck,
    color: "text-forest-900 dark:text-emerald-300",
    bg: "bg-forest-50 dark:bg-emerald-950/40 border-forest-200 dark:border-emerald-800",
  },
  PASSPORT: {
    label: "Passport Verification",
    icon: ShieldCheck,
    color: "text-teal-700 dark:text-teal-300",
    bg: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800",
  },
  EMPLOYMENT_HISTORY: {
    label: "Employment History",
    icon: Briefcase,
    color: "text-emerald-600 dark:text-emerald-400",
    bg: "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800",
  },
  EDUCATION: {
    label: "Education Verification",
    icon: GraduationCap,
    color: "text-amber-700 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800",
  },
  ADDRESS_CURRENT: {
    label: "Current Address Verification",
    icon: MapPin,
    color: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800",
  },
  ADDRESS_PERMANENT: {
    label: "Permanent Address Verification",
    icon: MapPin,
    color: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800",
  },
  CRIMINAL_COURT: {
    label: "Criminal & Court Records",
    icon: ShieldAlert,
    color: "text-red-600 dark:text-red-400",
    bg: "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800",
  },
  POLICE_VERIFICATION: {
    label: "Police Verification",
    icon: ShieldAlert,
    color: "text-rose-600",
    bg: "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800",
  },
  CREDIT_CHECK: {
    label: "Credit Check",
    icon: IndianRupee,
    color: "text-teal-600 dark:text-teal-400",
    bg: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800",
  },
  GLOBAL_DATABASE: {
    label: "Global Watchlist / Sanctions",
    icon: ShieldCheck,
    color: "text-emerald-700 dark:text-emerald-400",
    bg: "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800",
  },
  DRUG_TEST: {
    label: "Drug Screening",
    icon: ShieldCheck,
    color: "text-teal-700 dark:text-teal-300",
    bg: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800",
  },
  REFERENCE: {
    label: "Reference Verification",
    icon: Users,
    color: "text-teal-700 dark:text-teal-300",
    bg: "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800",
  },
};

function formatCurrency(amountRupees: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amountRupees);
}

export default function BgvCostReportPage() {
  const [data, setData] = useState<CostReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<"all" | "30d" | "90d" | "365d">("all");

  const fetchCost = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (timeRange !== "all") {
        const now = new Date();
        const days = timeRange === "30d" ? 30 : timeRange === "90d" ? 90 : 365;
        const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        params.set("from", from.toISOString());
      }

      const res = await fetch(`/api/v2/bgv/cost-report?${params.toString()}`);
      if (!res.ok) {
        throw new Error(await readResponseError(res, "Failed to load BGV cost report"));
      }
      const json = await res.json();
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load BGV cost report");
      setData({
        currency: "INR",
        totalPaise: 0,
        totalRupees: 0,
        byType: [],
        candidatesCount: 0,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCost();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeRange]);

  const totalSpend = data?.totalRupees ?? 0;
  const candidatesCount = data?.candidatesCount ?? 0;
  const avgCostPerCandidate =
    candidatesCount > 0 ? Math.round(totalSpend / candidatesCount) : 0;

  const totalChecks = useMemo(() => {
    if (!data?.byType) return 0;
    return data.byType.length;
  }, [data]);

  const exportCsv = () => {
    if (!data?.byType.length) return;
    const rows = [
      ["Check Type", "Cost (INR)", "% of Total"],
      ...data.byType.map((item) => {
        const rupees = item.paise / 100;
        const pct = totalSpend > 0 ? ((rupees / totalSpend) * 100).toFixed(1) : "0";
        return [item.type, String(rupees), `${pct}%`];
      }),
    ];
    const csvContent = rows.map((e) => e.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `bgv_cost_report_${timeRange}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 py-6">
      {/* Back button and page header */}
      <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 mb-2">
        <Link
          href="/bgv"
          className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to BGV Tracker
        </Link>
      </div>

      <PageHeader
        title="Background Verification Spend & Cost Report"
        subtitle="Detailed breakdown of vendor verification costs, package usage, and per-candidate expenses."
        actions={
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={!data?.byType.length}
              className="gap-1.5"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Link href="/company/financials">
              <Button size="sm" variant="default" className="gap-1.5 bg-emerald-700 hover:bg-emerald-800">
                <Wallet className="h-4 w-4" />
                Manage Escrow
              </Button>
            </Link>
          </div>
        }
      />

      {/* Date filter pills */}
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
          <Calendar className="h-3.5 w-3.5" /> Period:
        </span>
        {[
          { key: "all", label: "All Time" },
          { key: "30d", label: "Last 30 Days" },
          { key: "90d", label: "Last 90 Days" },
          { key: "365d", label: "This Year" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTimeRange(t.key as any)}
            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all ${
              timeRange === t.key
                ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <BrandLoader fullscreen={false} message="Loading BGV cost analytics..." />
      ) : (
        <>
          {error && (
            <div className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-300">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={fetchCost}>
                Retry
              </Button>
            </div>
          )}
          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-slate-200 dark:border-slate-800">
              <CardContent className="p-5 flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Total BGV Spend
                  </p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {formatCurrency(totalSpend)}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                    Direct vendor verifications
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                  <IndianRupee className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 dark:border-slate-800">
              <CardContent className="p-5 flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Candidates Screened
                  </p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {candidatesCount}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                    With completed checks
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-100 dark:border-teal-900/60 flex items-center justify-center text-teal-700 dark:text-teal-300">
                  <Users className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 dark:border-slate-800">
              <CardContent className="p-5 flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Avg Cost / Candidate
                  </p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {formatCurrency(avgCostPerCandidate)}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                    Across all check packages
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 dark:border-slate-800">
              <CardContent className="p-5 flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Check Types Billed
                  </p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {totalChecks}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                    Distinct verified check types
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-100 dark:border-teal-900/60 flex items-center justify-center text-teal-700 dark:text-teal-300">
                  <Briefcase className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Breakdown Section */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2 border-slate-200 dark:border-slate-800">
              <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between">
                <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Cost Breakdown by Check Type
                </CardTitle>
                <Badge variant="outline" className="text-xs">
                  {data?.currency || "INR"}
                </Badge>
              </CardHeader>
              <CardContent className="pt-4">
                {!data?.byType || data.byType.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-slate-400 dark:text-slate-500">
                    <ShieldCheck className="h-12 w-12 text-slate-300 mb-2" />
                    <p className="font-semibold text-slate-700 dark:text-slate-300">No BGV check costs recorded</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-sm">
                      Costs will automatically populate as background verification checks complete.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {data.byType.map((item) => {
                      const rupees = item.paise / 100;
                      const pct =
                        totalSpend > 0 ? Math.round((rupees / totalSpend) * 100) : 0;
                      const meta = CHECK_TYPE_META[item.type] || {
                        label: item.type.replace(/_/g, " "),
                        icon: ShieldCheck,
                        color: "text-slate-600 dark:text-slate-400",
                        bg: "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800",
                      };
                      const Icon = meta.icon;

                      return (
                        <div key={item.type} className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`h-8 w-8 rounded-lg flex items-center justify-center border ${meta.bg} ${meta.color}`}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              <div>
                                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                                  {meta.label}
                                </p>
                                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                                  {item.type}
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {formatCurrency(rupees)}
                              </p>
                              <p className="text-xs text-slate-400 dark:text-slate-500">{pct}% of total</p>
                            </div>
                          </div>
                          <Progress value={pct} max={100} className="h-2" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Right side info & actions */}
            <div className="space-y-6">
              <Card className="border-slate-200 dark:border-slate-800 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/30">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Verification Packages
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs text-slate-600 dark:text-slate-400">
                  <p>
                    Background verification checks are orchestrated via OnGrid and IDfy. Charges are deducted directly from your verified company escrow balance.
                  </p>
                  <div className="rounded-lg border border-emerald-100 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                    <p className="font-semibold text-emerald-950 dark:text-emerald-100">Standard Package Includes:</p>
                    <ul className="list-disc list-inside space-y-0.5 text-slate-600 dark:text-slate-400">
                      <li>Identity & ID Documents (Aadhaar, PAN)</li>
                      <li>Employment History (Last 2 employers)</li>
                      <li>Highest Degree Education Verification</li>
                      <li>Address Verification (Current & Permanent)</li>
                    </ul>
                  </div>
                  <div className="pt-2 flex justify-end">
                    <Link href="/bgv">
                      <Button variant="outline" size="sm" className="w-full">
                        Initiate Checks on BGV Page
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
