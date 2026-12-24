"use client";

import { Search, X, SlidersHorizontal, ChevronDown } from "lucide-react";
import { useState } from "react";
import { SOURCE_LABELS } from "./job-labels";

interface ExternalJobFiltersProps {
  search: string;
  onSearchChange: (value: string) => void;
  filters: {
    scope: string;
    location: string;
    workplaceType: string;
    experienceLevel: string;
    employmentType: string;
    sourceName: string;
    postedWithin: string;
  };
  onFilterChange: (key: string, value: string) => void;
  onClearAll: () => void;
  sortBy?: string;
  onSortChange?: (value: string) => void;
}

const scopeOptions = [
  { label: "India + Remote", value: "" },
  { label: "Worldwide", value: "worldwide" },
];

// Values must match what the backend stores, or a filter finds nothing.
const workplaceOptions = [
  { label: "All Types", value: "" },
  { label: "Remote", value: "Remote" },
  { label: "Hybrid", value: "Hybrid" },
  { label: "On-site", value: "OnSite" },
];

const experienceOptions = [
  { label: "All Levels", value: "" },
  { label: "Intern", value: "Intern" },
  { label: "Fresher / Junior", value: "Fresher" },
  { label: "Mid Level", value: "Mid" },
  { label: "Senior", value: "Senior" },
  { label: "Lead", value: "Lead" },
];

const employmentOptions = [
  { label: "All Types", value: "" },
  { label: "Full Time", value: "FullTime" },
  { label: "Part Time", value: "PartTime" },
  { label: "Contract", value: "Contract" },
  { label: "Internship", value: "Internship" },
];

const sourceOptions = [
  { label: "All Sources", value: "" },
  ...Object.entries(SOURCE_LABELS).map(([value, label]) => ({ label, value })),
];

const postedWithinOptions = [
  { label: "Any Time", value: "" },
  { label: "Last 24 hours", value: "24h" },
  { label: "Last 3 days", value: "3d" },
  { label: "Last 7 days", value: "7d" },
  { label: "Last 14 days", value: "14d" },
  { label: "Last 30 days", value: "30d" },
];

const indianCities = [
  "", "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai",
  "Pune", "Kolkata", "Ahmedabad", "Gurugram", "Noida",
  "Jaipur", "Chandigarh", "Kochi", "Indore", "Coimbatore",
];

const FIELD_STYLE =
  "border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
const BAR_SELECT_STYLE = `px-3.5 py-2.5 text-sm font-medium rounded-xl ${FIELD_STYLE}`;
const MENU_SELECT_STYLE = `px-3 py-2 text-xs rounded-lg ${FIELD_STYLE}`;

export function ExternalJobFilters({
  search,
  onSearchChange,
  filters,
  onFilterChange,
  onClearAll,
  sortBy,
  onSortChange,
}: ExternalJobFiltersProps) {
  const [showFilters, setShowFilters] = useState(false);
  const isSearching = search.trim().length > 0;
  // The scope has its own select next to the search box, so it is not counted here.
  const activeCount = Object.entries(filters).filter(([key, value]) => key !== "scope" && value).length;

  return (
    <div className="space-y-3">
      {/* Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by title, company, skill, or city..."
            className={`w-full pl-10 pr-10 py-2.5 text-sm rounded-xl placeholder:text-slate-400 transition-all dark:placeholder:text-slate-500 ${FIELD_STYLE}`}
          />
          {search && (
            <button
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <select
          aria-label="Where the jobs are open"
          value={filters.scope}
          onChange={(e) => onFilterChange("scope", e.target.value)}
          className={BAR_SELECT_STYLE}
        >
          {scopeOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        {onSortChange && (
          <select
            aria-label="Sort external jobs"
            value={!isSearching && sortBy === "newest" ? "" : sortBy ?? ""}
            onChange={(e) => onSortChange(e.target.value)}
            className={BAR_SELECT_STYLE}
          >
            {/* Without a search, the newest jobs come first anyway. */}
            <option value="">{isSearching ? "Most Relevant" : "Newest First"}</option>
            {isSearching && <option value="newest">Newest First</option>}
            <option value="match">Best Match</option>
            <option value="salary">Highest Salary</option>
          </select>
        )}
        <button
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-all ${
            showFilters || activeCount > 0
              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-800"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
          {activeCount > 0 && (
            <span className="bg-emerald-600 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
              {activeCount}
            </span>
          )}
        </button>
      </div>

      {/* Filter Row */}
      {showFilters && (
        <div className="flex flex-wrap items-center gap-2 animate-in slide-in-from-top-2 duration-200">
          {/* Location */}
          <select
            aria-label="Location"
            value={filters.location}
            onChange={(e) => onFilterChange("location", e.target.value)}
            className={MENU_SELECT_STYLE}
          >
            <option value="">All Locations</option>
            {indianCities.filter(Boolean).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          {/* Workplace Type */}
          <select
            aria-label="Work style"
            value={filters.workplaceType}
            onChange={(e) => onFilterChange("workplaceType", e.target.value)}
            className={MENU_SELECT_STYLE}
          >
            {workplaceOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          {/* Experience Level */}
          <select
            aria-label="Experience level"
            value={filters.experienceLevel}
            onChange={(e) => onFilterChange("experienceLevel", e.target.value)}
            className={MENU_SELECT_STYLE}
          >
            {experienceOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          {/* Employment Type */}
          <select
            aria-label="Employment type"
            value={filters.employmentType}
            onChange={(e) => onFilterChange("employmentType", e.target.value)}
            className={MENU_SELECT_STYLE}
          >
            {employmentOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          {/* Source */}
          <select
            aria-label="Source"
            value={filters.sourceName}
            onChange={(e) => onFilterChange("sourceName", e.target.value)}
            className={MENU_SELECT_STYLE}
          >
            {sourceOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          {/* Posted Within */}
          <select
            aria-label="Posted within"
            value={filters.postedWithin}
            onChange={(e) => onFilterChange("postedWithin", e.target.value)}
            className={MENU_SELECT_STYLE}
          >
            {postedWithinOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          {activeCount > 0 && (
            <button
              onClick={onClearAll}
              className="px-3 py-2 text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 font-medium"
            >
              Clear all
            </button>
          )}
        </div>
      )}
    </div>
  );
}

