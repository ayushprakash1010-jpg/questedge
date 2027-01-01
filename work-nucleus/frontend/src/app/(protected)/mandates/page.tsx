"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getOrgMandates, deleteMandate, formatMandateRewardLabel, Mandate } from "@/lib/marketplace-api";
import { listClientCompanies, type ClientCompany } from "@/lib/client-companies-api";
import {
  canManageCompanyMandates,
  formatCompensationRange,
  formatRequiredExperience,
  getMandateDeadlineState,
  joinDistinct,
} from "@/lib/mandate-utils";
import { useProfile } from "@/hooks/use-profile";
import { MandateCard } from "@/components/marketplace/MandateCard";
import { ShareMandateButton } from "@/components/marketplace/share-mandate-button";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SkillComboboxInput } from "@/components/ui/skill-combobox-input";
import { toast } from "@/components/ui/toaster";
import {
  Plus,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  X,
  TrendingUp,
  Users,
  FileText,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Download,
  LayoutGrid,
  List,
  ArrowRight,
  Trash2,
} from "lucide-react";
import { CardGridSkeleton } from "@/components/ui/skeleton-states";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";
import { Dialog } from "@/components/ui/dialog";

// ── Stat Card ────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  icon: Icon,
  iconTone,
  sub,
}: {
  label: string;
  value: number | string;
  icon: React.ElementType;
  iconTone: string;
  sub?: string;
}) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 transition-colors hover:border-slate-300 dark:hover:border-slate-700">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconTone}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums mt-2">
        {value}
      </p>
      {sub && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

// ── Status filter pill ───────────────────────────────────────────

const STATUS_OPTIONS = [
  { label: "All", value: "" },
  { label: "Active", value: "ACTIVE" },
  { label: "Draft", value: "DRAFT" },
  { label: "Paused", value: "PAUSED" },
  { label: "Filled", value: "FILLED" },
  { label: "Closed", value: "CLOSED" },
];

const WORK_MODEL_OPTIONS = ["Remote", "Hybrid", "On-site"] as const;
const EMPLOYMENT_TYPE_OPTIONS = ["Full-time", "Contract", "Part-time", "Internship"] as const;

const SORT_OPTIONS: Record<string, { label: string; sortBy: string; sortOrder: "asc" | "desc" }> = {
  newest: { label: "Newest created", sortBy: "createdAt", sortOrder: "desc" },
  updated: { label: "Recently updated", sortBy: "updatedAt", sortOrder: "desc" },
  deadline: { label: "Deadline soonest", sortBy: "applicationDeadline", sortOrder: "asc" },
  reward: { label: "Highest reward", sortBy: "referralRewardAmount", sortOrder: "desc" },
  title: { label: "Title (A–Z)", sortBy: "title", sortOrder: "asc" },
};

// ── Page ─────────────────────────────────────────────────────────

export default function MandatesPage() {
  const router = useRouter();
  const { user, profile } = useProfile();
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [workModelFilter, setWorkModelFilter] = useState("");
  const [employmentTypeFilter, setEmploymentTypeFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [debouncedDepartment, setDebouncedDepartment] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [debouncedLocation, setDebouncedLocation] = useState("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [clientCompanies, setClientCompanies] = useState<ClientCompany[]>([]);
  const [clientCompanyFilter, setClientCompanyFilter] = useState("");
  const [partnerAgencyFilter, setPartnerAgencyFilter] = useState("");
  const [sortOption, setSortOption] = useState<string>("newest");
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [draftToDelete, setDraftToDelete] = useState<Mandate | null>(null);
  const [deletingDraft, setDeletingDraft] = useState(false);

  const canDeleteDraft = canManageCompanyMandates(profile);

  // Debounce text filters to avoid redundant requests while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setDebouncedDepartment(departmentFilter);
      setDebouncedLocation(locationFilter);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, departmentFilter, locationFilter]);

  const advancedFilterCount =
    (workModelFilter ? 1 : 0) +
    (employmentTypeFilter ? 1 : 0) +
    (departmentFilter.trim() ? 1 : 0) +
    (locationFilter.trim() ? 1 : 0) +
    (clientCompanyFilter ? 1 : 0) +
    (partnerAgencyFilter ? 1 : 0) +
    selectedSkills.length;

  const hasAnyFilter = Boolean(searchQuery.trim() || statusFilter || advancedFilterCount > 0);

  const resetAllFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setStatusFilter("");
    setWorkModelFilter("");
    setEmploymentTypeFilter("");
    setDepartmentFilter("");
    setDebouncedDepartment("");
    setLocationFilter("");
    setDebouncedLocation("");
    setClientCompanyFilter("");
    setPartnerAgencyFilter("");
    setSelectedSkills([]);
    setPage(1);
  };

  const fetchMandates = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      // Get token from Auth0 session
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      const sort = SORT_OPTIONS[sortOption] || SORT_OPTIONS.newest;

      const result = await getOrgMandates(accessToken, {
        q: debouncedSearch.trim() || undefined,
        status: statusFilter || undefined,
        workModel: workModelFilter || undefined,
        employmentType: employmentTypeFilter || undefined,
        department: debouncedDepartment.trim() || undefined,
        location: debouncedLocation.trim() || undefined,
        skills: selectedSkills.length > 0 ? selectedSkills.join(",") : undefined,
        clientCompanyId: clientCompanyFilter || undefined,
        partnerAgencyId: partnerAgencyFilter || undefined,
        sortBy: sort.sortBy,
        sortOrder: sort.sortOrder,
        page,
        limit: 12,
      });
      setMandates(result.data);
      setTotal(result.meta.total);
      setTotalPages(result.meta.totalPages || 1);
    } catch (err: any) {
      console.error("Failed to load mandates", err);
      if (!silent) {
        setError(err?.message || "Failed to load job mandates from server.");
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [
    debouncedSearch,
    statusFilter,
    workModelFilter,
    employmentTypeFilter,
    debouncedDepartment,
    debouncedLocation,
    clientCompanyFilter,
    partnerAgencyFilter,
    selectedSkills,
    sortOption,
    page,
  ]);

  useEffect(() => {
    fetchMandates();
  }, [fetchMandates]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const tokenRes = await fetch("/api/auth/token");
        const { accessToken } = await tokenRes.json();
        if (!accessToken) return;
        const rows = await listClientCompanies(accessToken, { includeInactive: true });
        if (!cancelled && Array.isArray(rows)) setClientCompanies(rows);
      } catch {
        // Ignore — direct-hiring orgs don't need client company filters
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const agencyOptions = clientCompanies.filter((c) => c.kind === "PARTNER_AGENCY");
  const clientOptions = clientCompanies.filter((c) => c.kind === "CLIENT_COMPANY");

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchMandates(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [fetchMandates]);

  // Computed stats
  const activeCount = mandates.filter((m) => m.status === "ACTIVE").length;
  const draftCount = mandates.filter((m) => m.status === "DRAFT").length;
  const totalReferrals = mandates.reduce((acc, m) => acc + (m._count?.referrals ?? 0), 0);
  const totalApplications = mandates.reduce((acc, m) => acc + (m._count?.applications ?? 0), 0);
  const orgName = mandates[0]?.organization?.name;

  const handleConfirmDeleteDraft = async () => {
    if (!draftToDelete || deletingDraft) return;
    setDeletingDraft(true);
    try {
      const tokenRes = await fetch("/api/auth/token");
      const { accessToken } = await tokenRes.json();
      await deleteMandate(accessToken, draftToDelete.id);
      setMandates((prev) => prev.filter((m) => m.id !== draftToDelete.id));
      setTotal((prev) => Math.max(0, prev - 1));
      toast.success(`Deleted draft "${draftToDelete.title}".`);
      setDraftToDelete(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete draft mandate.");
    } finally {
      setDeletingDraft(false);
    }
  };

  const handleExportCsv = () => {
    if (mandates.length === 0) return;
    const escapeCell = (raw: string | number | null | undefined): string => {
      const str = String(raw ?? "");
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      "Title",
      "Status",
      "Department",
      "Location",
      "Work Model",
      "Experience",
      "Compensation",
      "Referral Reward",
      "Referrals",
      "Direct Applications",
      "Active Scouts",
      "Deadline",
    ];
    const rows = mandates.map((m) => [
      m.title,
      m.status,
      m.department ?? "",
      m.location ?? "",
      m.workModel ?? "",
      formatRequiredExperience(m.requiredExperience) ?? "",
      formatCompensationRange(m.compensationMin, m.compensationMax, m.currency) ?? "",
      formatMandateRewardLabel(m.referralRewardAmount, m.referralRewardType, m.currency) || "",
      m._count?.referrals ?? 0,
      m._count?.applications ?? 0,
      m._count?.participations ?? 0,
      getMandateDeadlineState(m.applicationDeadline).formattedDeadline ?? "",
    ]);
    const csv = [
      headers.map(escapeCell).join(","),
      ...rows.map((r) => r.map(escapeCell).join(",")),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `questedge-mandates-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${mandates.length} mandate${mandates.length === 1 ? "" : "s"} to CSV`);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-8">
      <PageHeader
        eyebrow={`${orgName ? `${orgName} · ` : ""}Hiring Pipelines`}
        title="Mandates"
        subtitle={
          <>
            Manage job postings, track referrals, and monitor your hiring pipeline.
            {activeCount > 0 && (
              <Link
                href="/candidates"
                className="ml-2 inline-flex items-center gap-0.5 font-medium text-emerald-700 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-300 transition-colors"
              >
                View pipeline →
              </Link>
            )}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={loading || mandates.length === 0}
              aria-label="Export mandates CSV"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchMandates()}
              disabled={loading}
              aria-label="Refresh mandates"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button onClick={() => router.push("/mandates/create")}>
              <Plus className="h-4 w-4" />
              New Mandate
            </Button>
          </div>
        }
      />

      <div className="space-y-6">
        {/* Stats row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Active Mandates"
            value={activeCount}
            icon={TrendingUp}
            iconTone="bg-forest-50 text-forest-900 dark:bg-emerald-950/60 dark:text-emerald-300"
            sub={`of ${total} matching`}
          />
          <StatCard
            label="Total Referrals"
            value={totalReferrals}
            icon={Users}
            iconTone="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
            sub="across visible mandates"
          />
          <StatCard
            label="Direct Applications"
            value={totalApplications}
            icon={FileText}
            iconTone="bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300"
            sub="across visible mandates"
          />
          <StatCard
            label="Positions Filled"
            value={mandates.filter((m) => m.status === "FILLED").length}
            icon={CheckCircle2}
            iconTone="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            sub="in current view"
          />
        </div>

        {/* Filters & Sort */}
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500" />
                <Input
                  className="pl-9 pr-8 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  placeholder="Search title, description, or department..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setDebouncedSearch("");
                      setPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="relative flex items-center">
                  <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                  <select
                    aria-label="Sort mandates"
                    value={sortOption}
                    onChange={(e) => {
                      setSortOption(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    {Object.entries(SORT_OPTIONS).map(([key, cfg]) => (
                      <option key={key} value={key}>
                        {cfg.label}
                      </option>
                    ))}
                  </select>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowFilters((prev) => !prev)}
                  className={
                    showFilters || advancedFilterCount > 0
                      ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50"
                      : ""
                  }
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Filters</span>
                  {advancedFilterCount > 0 && (
                    <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-bold text-white">
                      {advancedFilterCount}
                    </span>
                  )}
                </Button>
                {!showFilters && advancedFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 px-1.5 py-1 transition-colors"
                  >
                    Clear
                  </button>
                )}

                <div
                  role="group"
                  aria-label="Mandates view mode"
                  className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode("cards")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      viewMode === "cards"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      viewMode === "table"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    Table
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap border-t border-slate-100 dark:border-slate-800/80 pt-3">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(opt.value);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs sm:text-sm font-medium border transition-all ${
                    statusFilter === opt.value
                      ? "bg-emerald-700 text-white border-emerald-700 shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible advanced filter drawer */}
          {showFilters && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Work Model
                  </label>
                  <select
                    aria-label="Filter by work model"
                    value={workModelFilter}
                    onChange={(e) => {
                      setWorkModelFilter(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">All Work Models</option>
                    {WORK_MODEL_OPTIONS.map((wm) => (
                      <option key={wm} value={wm}>
                        {wm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Employment Type
                  </label>
                  <select
                    aria-label="Filter by employment type"
                    value={employmentTypeFilter}
                    onChange={(e) => {
                      setEmploymentTypeFilter(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">All Types</option>
                    {EMPLOYMENT_TYPE_OPTIONS.map((emp) => (
                      <option key={emp} value={emp}>
                        {emp}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Department
                  </label>
                  <Input
                    className="h-9 text-xs"
                    placeholder="e.g. Engineering, Sales"
                    value={departmentFilter}
                    onChange={(e) => setDepartmentFilter(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Location
                  </label>
                  <Input
                    className="h-9 text-xs"
                    placeholder="e.g. Bengaluru, Remote"
                    value={locationFilter}
                    onChange={(e) => setLocationFilter(e.target.value)}
                  />
                </div>

                {agencyOptions.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                      Partner Agency
                    </label>
                    <select
                      aria-label="Filter by partner agency"
                      value={partnerAgencyFilter}
                      onChange={(e) => {
                        setPartnerAgencyFilter(e.target.value);
                        setPage(1);
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <option value="">All Agencies</option>
                      {agencyOptions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {clientOptions.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                      Client Company
                    </label>
                    <select
                      aria-label="Filter by client company"
                      value={clientCompanyFilter}
                      onChange={(e) => {
                        setClientCompanyFilter(e.target.value);
                        setPage(1);
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
                    >
                      <option value="">All Clients</option>
                      {clientOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.internalCode ? ` (${c.internalCode})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="flex-1 max-w-xl">
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Required Skills
                  </label>
                  <SkillComboboxInput
                    values={selectedSkills}
                    onChange={(next) => {
                      setSelectedSkills(next);
                      setPage(1);
                    }}
                    accent="emerald"
                    showAddButton={false}
                    compact
                    placeholder="Filter by mandatory skills..."
                    ariaLabel="Filter mandates by required skills"
                  />
                </div>

                {hasAnyFilter && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetAllFilters}
                    className="text-xs text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reset all filters
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Error state */}
        {error && (
          <div className="mb-6">
            <ErrorBanner
              message={error}
              onRetry={fetchMandates}
              onResetFilters={hasAnyFilter ? resetAllFilters : undefined}
            />
          </div>
        )}

        {/* Screen Reader Live Status Announcement */}
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {loading
            ? "Loading job mandates..."
            : mandates.length === 0
            ? "No job mandates found."
            : `Showing ${mandates.length} job ${mandates.length === 1 ? "mandate" : "mandates"}${
                total ? ` of ${total}` : ""
              }`}
        </div>

        {/* Mandate grid */}
        {loading && mandates.length === 0 ? (
          <CardGridSkeleton count={6} columns={3} />
        ) : mandates.length === 0 ? (
          hasAnyFilter ? (
            <MarketplaceEmptyState
              preset="search"
              title="No Mandates Found"
              description="No mandates match your active search or filter criteria. Try clearing filters to see all postings."
              secondaryAction={{
                label: "Clear filters",
                onClick: resetAllFilters,
              }}
            />
          ) : (
            <MarketplaceEmptyState
              preset="mandates"
              primaryAction={{
                label: "Create First Mandate",
                onClick: () => router.push("/mandates/create"),
                icon: Plus,
              }}
            />
          )
        ) : (
          <div className="space-y-8">
            {statusFilter === "" && draftCount > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-950 dark:text-amber-200">
                <p>
                  Showing <strong>{draftCount}</strong> unpublished{" "}
                  {draftCount === 1 ? "draft" : "drafts"} (candidates and talent scouts only see{" "}
                  <strong>Active</strong> mandates). Open a draft to publish it{canDeleteDraft ? " or click the trash icon to remove extras." : "."}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setStatusFilter("ACTIVE");
                    setPage(1);
                  }}
                  className="shrink-0 h-7 text-xs border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40"
                >
                  Show Active Only
                </Button>
              </div>
            )}

            {viewMode === "cards" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {mandates.map((mandate) => (
                  <MandateCard
                    key={mandate.id}
                    {...mandate}
                    recruiterCount={mandate._count?.participations}
                    referralCount={mandate._count?.referrals}
                    viewAs="company"
                    showShareButton={mandate.status !== "DRAFT"}
                    onDeleteDraft={
                      canDeleteDraft && mandate.status === "DRAFT"
                        ? () => setDraftToDelete(mandate)
                        : undefined
                    }
                    onClick={(id) => router.push(`/mandates/${id}`)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
                <table className="w-full min-w-[780px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Compensation &amp; Bounty</th>
                      <th className="py-3 px-4 text-right">Pipeline</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {mandates.map((m) => {
                      const comp = formatCompensationRange(m.compensationMin, m.compensationMax, m.currency);
                      const reward = formatMandateRewardLabel(m.referralRewardAmount, m.referralRewardType, m.currency);
                      const exp = formatRequiredExperience(m.requiredExperience);
                      const deadlineState = getMandateDeadlineState(m.applicationDeadline);
                      const statusPill =
                        m.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60"
                          : m.status === "PAUSED"
                          ? "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60"
                          : m.status === "FILLED"
                          ? "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60"
                          : m.status === "CLOSED"
                          ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/60"
                          : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";

                      return (
                        <tr
                          key={m.id}
                          onClick={() => router.push(`/mandates/${m.id}`)}
                          className="cursor-pointer hover:bg-mint-50/70 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <td className="py-3.5 px-4">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              <Link
                                href={`/mandates/${m.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="rounded"
                              >
                                {m.title}
                              </Link>
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {joinDistinct([m.department, m.location, m.workModel, exp])}
                            </p>
                            {(m.partnerAgency?.name || m.clientCompany?.name || m.hideClientIdentity || m.internalRefCode) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {m.partnerAgency?.name && (
                                  <span className="inline-flex items-center rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-300">
                                    Agency: {m.partnerAgency.name}
                                  </span>
                                )}
                                {m.clientCompany?.name && (
                                  <span className="inline-flex items-center rounded bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                                    {m.clientCompany.name}
                                  </span>
                                )}
                                {m.hideClientIdentity && (
                                  <span className="inline-flex items-center rounded bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                    Confidential
                                  </span>
                                )}
                                {m.internalRefCode && (
                                  <span className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                    {m.internalRefCode}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusPill}`}
                            >
                              {m.status === "ACTIVE"
                                ? "Active"
                                : m.status === "PAUSED"
                                ? "Paused"
                                : m.status === "FILLED"
                                ? "Filled"
                                : m.status === "CLOSED"
                                ? "Closed"
                                : "Draft"}
                            </span>
                            {deadlineState.deadlineText && (
                              <p
                                className={`text-[11px] mt-1 ${
                                  deadlineState.isDeadlinePassed
                                    ? "text-red-600 dark:text-red-400 font-medium"
                                    : "text-slate-500 dark:text-slate-400"
                                }`}
                              >
                                {deadlineState.deadlineText}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {reward ? (
                              <span className="inline-flex items-center rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                {reward} bounty
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">No bounty set</span>
                            )}
                            {comp && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                {comp} CTC
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap tabular-nums">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {m._count?.referrals ?? 0} referred · {m._count?.applications ?? 0} direct
                            </p>
                            <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {m._count?.participations ?? 0} scout{(m._count?.participations ?? 0) === 1 ? "" : "s"}
                            </p>
                          </td>
                          <td
                            className="py-3.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-2">
                              {m.status !== "DRAFT" && (
                                <ShareMandateButton
                                  mandate={m}
                                  variant="icon"
                                  shareContext="company"
                                />
                              )}
                              {m.status === "DRAFT" && canDeleteDraft && (
                                <button
                                  type="button"
                                  onClick={() => setDraftToDelete(m)}
                                  aria-label={`Delete draft ${m.title}`}
                                  title="Delete draft"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <Link
                                href={
                                  m.status === "DRAFT"
                                    ? `/mandates/create?edit=${m.id}`
                                    : `/mandates/${m.id}`
                                }
                                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                              >
                                {m.status === "DRAFT" ? "Resume editor" : "Open pipeline"}
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Delete Draft Confirmation Modal */}
      {draftToDelete && (
        <Dialog
          aria-labelledby="delete-draft-title"
          onClose={deletingDraft ? undefined : () => setDraftToDelete(null)}
          closeOnBackdrop
          className="bg-black/45"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-3 text-red-600 dark:text-red-400">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 dark:bg-red-950/50">
                <Trash2 className="h-5 w-5" />
              </div>
              <h3 id="delete-draft-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Delete Draft Mandate?
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-5 leading-relaxed">
              Permanently delete draft <strong>{draftToDelete.title}</strong>? This removes the unpublished draft and cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDraftToDelete(null)}
                disabled={deletingDraft}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleConfirmDeleteDraft}
                disabled={deletingDraft}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {deletingDraft ? "Deleting..." : "Delete Draft"}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
