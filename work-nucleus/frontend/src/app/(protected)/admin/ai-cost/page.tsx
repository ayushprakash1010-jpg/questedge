"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandLoader } from "@/components/ui/brand-loader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PageHeader } from "@/components/shared/page-header";
import { readResponseError } from "@/lib/api";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/shared/data-table";

interface Dashboard {
  totalCalls: number;
  totalRupees: number;
  cacheHitRate: number;
  anomaly: boolean;
  todayPaise: number;
  rollingAvgPaise: number;
  byDay: Record<string, { paise: number; calls: number; cacheHits: number }>;
  byAgent: Record<string, { paise: number; calls: number }>;
}

export default function AiCostPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v2/ai-cost/dashboard")
      .then(async (r) => {
        if (!r.ok) {
          throw new Error(await readResponseError(r, "Failed to load AI cost metrics"));
        }
        return r.json();
      })
      .then(setData)
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load AI cost metrics");
      });
  }, []);

  if (error) {
    return (
      <div className="mx-auto max-w-5xl py-6">
        <PageHeader
          title="AI cost dashboard"
          subtitle="AI spend across all agents in the last 30 days."
        />
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!data) {
    return <BrandLoader fullscreen={false} message="Loading AI cost metrics..." />;
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="AI cost dashboard"
        subtitle="AI spend across all agents in the last 30 days."
      />

      {data.anomaly && (
        <Alert variant="warning" className="mb-4">
          <AlertTriangle />
          <AlertDescription>
            Today&apos;s spend exceeds 2× the rolling daily average. Investigate.
          </AlertDescription>
        </Alert>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat
          label="Total spend (30d)"
          value={`₹${(data.totalRupees ?? 0).toLocaleString("en-IN")}`}
        />
        <Stat label="Total calls" value={(data.totalCalls ?? 0).toLocaleString("en-IN")} />
        <Stat
          label="Cache hit rate"
          value={`${((data.cacheHitRate ?? 0) * 100).toFixed(1)}%`}
        />
      </div>

      {Object.keys(data.byDay ?? {}).length > 0 && (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Daily AI Spend (₹) &amp; Calls</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={Object.entries(data.byDay)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([day, row]) => ({
                    day: day.slice(5),
                    rupees: Number(((row.paise ?? 0) / 100).toFixed(2)),
                    calls: row.calls ?? 0,
                  }))}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fill: "#64748b", fontSize: 11 }} />
                <YAxis tick={{ fill: "#64748b", fontSize: 11 }} />
                <Tooltip />
                <Bar
                  dataKey="rupees"
                  name="Spend (₹)"
                  fill="#059669"
                  maxBarSize={48}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>By agent</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {Object.keys(data.byAgent ?? {}).length === 0 ? (
            <p className="px-5 pb-5 text-sm text-slate-500 dark:text-slate-400">No AI calls logged yet.</p>
          ) : (
            <DataTable className="rounded-none border-0 shadow-none">
              <DataTableHeader>
                <tr>
                  <DataTableHead>Agent</DataTableHead>
                  <DataTableHead>Calls</DataTableHead>
                  <DataTableHead>Spend</DataTableHead>
                </tr>
              </DataTableHeader>
              <DataTableBody>
                {Object.entries(data.byAgent)
                  .sort((a, b) => b[1].paise - a[1].paise)
                  .map(([agent, row]) => (
                    <DataTableRow key={agent}>
                      <DataTableCell className="font-medium text-slate-900 dark:text-slate-100">
                        {agent}
                      </DataTableCell>
                      <DataTableCell>{row.calls}</DataTableCell>
                      <DataTableCell>₹{(row.paise / 100).toFixed(2)}</DataTableCell>
                    </DataTableRow>
                  ))}
              </DataTableBody>
            </DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          {label}
        </p>
        <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">{value}</p>
      </CardContent>
    </Card>
  );
}
