"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, Loader2, Plus, Search, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { getContextualSkillSuggestions } from "@/lib/skill-suggestions";
import { useMenuPlacement } from "@/hooks/use-menu-placement";

export interface SkillOption {
  id: string;
  name: string;
  category?: string;
  industry?: string | null;
}

const FALLBACK_SKILLS: SkillOption[] = [
  { id: "fb-ts", name: "TypeScript", category: "TECHNICAL" },
  { id: "fb-js", name: "JavaScript", category: "TECHNICAL" },
  { id: "fb-react", name: "React", category: "TECHNICAL" },
  { id: "fb-nextjs", name: "Next.js", category: "TECHNICAL" },
  { id: "fb-tw", name: "Tailwind CSS", category: "TECHNICAL" },
  { id: "fb-node", name: "Node.js", category: "TECHNICAL" },
  { id: "fb-python", name: "Python", category: "TECHNICAL" },
  { id: "fb-java", name: "Java", category: "TECHNICAL" },
  { id: "fb-go", name: "Go", category: "TECHNICAL" },
  { id: "fb-sql", name: "SQL", category: "TECHNICAL" },
  { id: "fb-pg", name: "PostgreSQL", category: "TECHNICAL" },
  { id: "fb-mongo", name: "MongoDB", category: "TECHNICAL" },
  { id: "fb-aws", name: "AWS", category: "TECHNICAL" },
  { id: "fb-docker", name: "Docker", category: "TECHNICAL" },
  { id: "fb-k8s", name: "Kubernetes", category: "TECHNICAL" },
  { id: "fb-graphql", name: "GraphQL", category: "TECHNICAL" },
  { id: "fb-rest", name: "REST API Design", category: "TECHNICAL" },
  { id: "fb-sys", name: "System Design", category: "TECHNICAL" },
  { id: "fb-ml", name: "Machine Learning", category: "TECHNICAL" },
  { id: "fb-genai", name: "Generative AI / LLMs", category: "TECHNICAL" },
  { id: "fb-figma", name: "Figma", category: "TECHNICAL" },
  { id: "fb-pm", name: "Product Management", category: "DOMAIN" },
  { id: "fb-da", name: "Data Analysis", category: "DOMAIN" },
  { id: "fb-uiux", name: "UX/UI Design", category: "DOMAIN" },
  { id: "fb-b2b", name: "B2B Sales", category: "DOMAIN" },
  { id: "fb-ta", name: "Talent Acquisition", category: "DOMAIN" },
  { id: "fb-comm", name: "Written Communication", category: "COMMUNICATION" },
  { id: "fb-lead", name: "Stakeholder Management", category: "LEADERSHIP" },
  { id: "fb-prob", name: "Problem Solving", category: "BEHAVIOURAL" },
];

type AccentTheme = "indigo" | "emerald" | "sky" | "blue" | "purple";

const ACCENT_STYLES: Record<
  AccentTheme,
  {
    ring: string;
    chip: string;
    chipRemove: string;
    highlightRow: string;
    addBtn: string;
    customBadge: string;
  }
> = {
  // Legacy key kept for callers not yet migrated; renders Evergreen.
  indigo: {
    ring: "focus-within:ring-2 focus-within:ring-emerald-600/20 focus-within:border-emerald-600",
    chip: "bg-emerald-50 border-emerald-200 text-emerald-800",
    chipRemove: "text-emerald-700 hover:text-red-500",
    highlightRow: "bg-emerald-50 text-emerald-900",
    addBtn: "border-slate-200 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-800",
    customBadge: "text-emerald-700",
  },
  emerald: {
    ring: "focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500",
    chip: "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300",
    chipRemove: "text-emerald-600 hover:text-red-500 dark:text-emerald-400 dark:hover:text-red-400",
    highlightRow: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100",
    addBtn: "border-slate-200 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-emerald-950/50 dark:hover:border-emerald-800 dark:hover:text-emerald-300",
    customBadge: "text-emerald-600 dark:text-emerald-400",
  },
  // Legacy key kept for Talent Scout callers; renders Deep Teal.
  sky: {
    ring: "focus-within:ring-2 focus-within:ring-teal-600/20 focus-within:border-teal-600",
    chip: "bg-teal-50 border-teal-200 text-teal-800",
    chipRemove: "text-teal-700 hover:text-red-500",
    highlightRow: "bg-teal-50 text-teal-900",
    addBtn: "bg-teal-700 border-teal-700 text-white hover:bg-teal-800",
    customBadge: "text-teal-700",
  },
  blue: {
    ring: "focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-500",
    chip: "bg-blue-50 border-blue-200 text-blue-700",
    chipRemove: "text-blue-500 hover:text-red-600",
    highlightRow: "bg-blue-50 text-blue-900",
    addBtn: "border-gray-200 bg-white text-blue-600 hover:bg-blue-50 hover:border-blue-300",
    customBadge: "text-blue-600",
  },
  purple: {
    ring: "focus-within:ring-2 focus-within:ring-purple-500/20 focus-within:border-purple-500",
    chip: "bg-purple-50 border-purple-200 text-purple-700",
    chipRemove: "text-purple-500 hover:text-red-600",
    highlightRow: "bg-purple-50 text-purple-900",
    addBtn: "border-gray-200 bg-white text-purple-600 hover:bg-purple-50 hover:border-purple-300",
    customBadge: "text-purple-600",
  },
};

const CATEGORY_FILTER_TABS = [
  { key: "ALL", label: "All" },
  { key: "TECHNICAL", label: "Technical" },
  { key: "DOMAIN", label: "Domain" },
  { key: "LEADERSHIP", label: "Leadership" },
  { key: "COMMUNICATION", label: "Communication" },
  { key: "BEHAVIOURAL", label: "Behavioural" },
] as const;

const CATEGORY_BADGE: Record<string, string> = {
  TECHNICAL:
    "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900/60",
  LEADERSHIP:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60",
  BEHAVIOURAL:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60",
  COMMUNICATION:
    "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900/60",
  DOMAIN:
    "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-900/60",
};

// Module-level starter cache so multiple SkillComboboxInputs on the same page
// share one /api/skills/search fetch without redundant requests.
let cachedStarterCatalog: SkillOption[] | null = null;
let starterCatalogFetchedAt = 0;
let starterInFlight: Promise<SkillOption[]> | null = null;
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchStarterCatalog(): Promise<SkillOption[]> {
  if (cachedStarterCatalog && Date.now() - starterCatalogFetchedAt < CATALOG_CACHE_TTL_MS) {
    return cachedStarterCatalog;
  }
  if (!starterInFlight) {
    starterInFlight = (async () => {
      try {
        const res = await fetch("/api/skills/search");
        if (!res.ok) return FALLBACK_SKILLS;
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          cachedStarterCatalog = data;
          starterCatalogFetchedAt = Date.now();
          return data as SkillOption[];
        }
        return FALLBACK_SKILLS;
      } catch {
        return FALLBACK_SKILLS;
      } finally {
        starterInFlight = null;
      }
    })();
  }
  return starterInFlight;
}

// The menu at its tallest, with the category row wrapped on a phone.
const MENU_HEIGHT_PX = 380;

interface RankedSkillOption extends SkillOption {
  isRecommended?: boolean;
}

function rankSkills(
  options: SkillOption[],
  query: string,
  selected: string[],
  categoryFilter: string,
  recommendedNames: string[] = []
): RankedSkillOption[] {
  const selectedSet = new Set(selected.map((s) => s.trim().toLowerCase()));
  const q = query.trim().toLowerCase();

  const available = options
    .filter(
      (opt) =>
        !selectedSet.has(opt.name.trim().toLowerCase()) &&
        (categoryFilter === "ALL" || opt.category === categoryFilter)
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  if (!q) {
    if (recommendedNames.length === 0) return available;

    const byLower = new Map<string, SkillOption>();
    for (const opt of options) {
      byLower.set(opt.name.trim().toLowerCase(), opt);
    }

    const promoted: RankedSkillOption[] = [];
    const promotedSet = new Set<string>();
    for (const rawName of recommendedNames) {
      const lower = rawName.trim().toLowerCase();
      if (!lower || selectedSet.has(lower) || promotedSet.has(lower)) continue;
      const match = byLower.get(lower);
      if (match && categoryFilter !== "ALL" && match.category !== categoryFilter) {
        continue;
      }
      if (!match && categoryFilter !== "ALL") {
        continue;
      }
      promotedSet.add(lower);
      promoted.push(
        match
          ? { ...match, isRecommended: true }
          : { id: `suggested-${lower}`, name: rawName.trim(), category: "SUGGESTED", isRecommended: true }
      );
    }

    const remaining = available.filter((opt) => !promotedSet.has(opt.name.trim().toLowerCase()));
    return [...promoted, ...remaining];
  }

  const prefix: SkillOption[] = [];
  const contains: SkillOption[] = [];
  for (const opt of available) {
    const lower = opt.name.toLowerCase();
    if (lower.startsWith(q)) prefix.push(opt);
    else if (lower.includes(q)) contains.push(opt);
  }
  return [...prefix, ...contains];
}

export interface SkillComboboxInputProps {
  values: string[];
  onChange: (skills: string[]) => void;
  /** Skills chosen in another list. They aren't offered here and can't be added. */
  otherList?: { label: string; skills: string[] };
  placeholder?: string;
  accent?: AccentTheme;
  hasWarningBorder?: boolean;
  showChips?: boolean;
  showAddButton?: boolean;
  compact?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  contextTitle?: string;
  contextDepartment?: string;
  contextDescription?: string;
  aiSuggestedSkills?: string[];
  showRoleSuggestions?: boolean;
  showSuggestionPanel?: boolean;
  onRequestAiSuggestions?: () => void;
  aiSuggestLoading?: boolean;
  aiSuggestDisabled?: boolean;
}

/**
 * Reusable searchable skill picker backed by `/api/skills/search` with
 * keyboard navigation and custom free-text fallback.
 */
export function SkillComboboxInput({
  values,
  onChange,
  otherList,
  placeholder = "Search or type a skill and press Enter",
  accent = "indigo",
  hasWarningBorder = false,
  showChips = true,
  showAddButton = true,
  compact = false,
  disabled = false,
  ariaLabel = "Search or add skill",
  className,
  contextTitle,
  contextDepartment,
  contextDescription,
  aiSuggestedSkills,
  showRoleSuggestions = false,
  showSuggestionPanel = false,
  onRequestAiSuggestions,
  aiSuggestLoading = false,
  aiSuggestDisabled = false,
}: SkillComboboxInputProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<SkillOption[]>(cachedStarterCatalog || FALLBACK_SKILLS);
  const [remoteMatches, setRemoteMatches] = useState<SkillOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState<number>(-1);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputBarRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Whether the highlight came from the arrow keys. Hovering must not make Space pick an option.
  const usedArrowKeysRef = useRef(false);
  const listboxId = `${useId()}-listbox`;
  const { openUpward, updatePlacement } = useMenuPlacement(inputBarRef, open, MENU_HEIGHT_PX);

  const theme = ACCENT_STYLES[accent];
  const hasContextInputs = Boolean(
    showRoleSuggestions ||
      contextTitle?.trim() ||
      contextDepartment?.trim() ||
      contextDescription?.trim() ||
      (aiSuggestedSkills && aiSuggestedSkills.length > 0)
  );

  // Ensure catalog loads cleanly once on mount / focus
  const ensureCatalogLoaded = () => {
    void fetchStarterCatalog().then((items) => {
      if (items.length > 0) setCatalog(items);
    });
  };

  const openMenu = () => {
    ensureCatalogLoaded();
    updatePlacement();
    setOpen(true);
  };

  const closeMenu = useCallback(() => {
    setOpen(false);
    setHighlightIndex(-1);
    setCategoryFilter("ALL");
  }, []);

  useEffect(() => {
    if (hasContextInputs) {
      ensureCatalogLoaded();
    }
  }, [hasContextInputs]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeMenu();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [closeMenu]);

  useEffect(() => {
    if (highlightIndex >= 0 && usedArrowKeysRef.current) {
      document
        .getElementById(`${listboxId}-opt-${highlightIndex}`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [highlightIndex, listboxId]);

  // Query backend search when catalog reaches the 250-item limit and user searches
  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2 || catalog.length < 250) {
      setRemoteMatches(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/skills/search?q=${encodeURIComponent(trimmed)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data)) {
          setRemoteMatches(data as SkillOption[]);
        }
      } catch {
        // local catalog filtering stays active
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, catalog.length]);

  const mergedOptions = useMemo(() => {
    if (!remoteMatches || remoteMatches.length === 0) return catalog;
    const seen = new Set(catalog.map((s) => s.name.toLowerCase()));
    const combined = [...catalog];
    for (const item of remoteMatches) {
      if (!seen.has(item.name.toLowerCase())) {
        seen.add(item.name.toLowerCase());
        combined.push(item);
      }
    }
    return combined;
  }, [catalog, remoteMatches]);

  const otherSkills = otherList?.skills;
  const unavailable = useMemo(
    () => (otherSkills ? [...values, ...otherSkills] : values),
    [values, otherSkills]
  );

  const contextualSuggestions = useMemo(() => {
    if (!hasContextInputs) return [];
    return getContextualSkillSuggestions({
      title: contextTitle,
      department: contextDepartment,
      description: contextDescription,
      catalog: mergedOptions,
      selected: unavailable,
      aiSuggested: aiSuggestedSkills,
      limit: 8,
    });
  }, [
    hasContextInputs,
    contextTitle,
    contextDepartment,
    contextDescription,
    mergedOptions,
    unavailable,
    aiSuggestedSkills,
  ]);

  const suggestions = useMemo(
    () => rankSkills(mergedOptions, query, unavailable, categoryFilter, contextualSuggestions),
    [mergedOptions, query, unavailable, categoryFilter, contextualSuggestions]
  );

  const trimmedQuery = query.trim();
  const alreadySelectedExact = values.some(
    (s) => s.trim().toLowerCase() === trimmedQuery.toLowerCase()
  );
  const isInOtherList = (name: string) =>
    Boolean(otherSkills?.some((s) => s.trim().toLowerCase() === name.trim().toLowerCase()));
  const queryIsInOtherList = isInOtherList(trimmedQuery);
  const otherListMatches =
    (trimmedQuery &&
      otherSkills?.filter((s) => s.toLowerCase().includes(trimmedQuery.toLowerCase()))) ||
    [];
  const matchesSuggestionExact = suggestions.some(
    (s) => s.name.trim().toLowerCase() === trimmedQuery.toLowerCase()
  );
  const canAddCustom =
    trimmedQuery.length > 0 &&
    !alreadySelectedExact &&
    !queryIsInOtherList &&
    !matchesSuggestionExact;

  const addSkillName = (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    if (isInOtherList(trimmed)) {
      openMenu(); // which says where the skill already is
      return;
    }
    if (!values.some((existing) => existing.trim().toLowerCase() === trimmed.toLowerCase())) {
      onChange([...values, trimmed]);
    }
    setQuery("");
    setHighlightIndex(-1);
  };

  const removeSkillName = (target: string) => {
    onChange(values.filter((x) => x !== target));
  };

  const totalItems = suggestions.length + (canAddCustom ? 1 : 0);
  const showMenu =
    open && (totalItems > 0 || categoryFilter !== "ALL" || otherListMatches.length > 0);
  const hasHighlight = showMenu && highlightIndex >= 0 && highlightIndex < totalItems;

  const highlightOnHover = (idx: number) => {
    if (idx === highlightIndex) return;
    usedArrowKeysRef.current = false;
    setHighlightIndex(idx);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (showMenu) e.preventDefault(); // closes only the list, not a dialog around it
      closeMenu();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) openMenu();
      if (totalItems > 0) {
        usedArrowKeysRef.current = true;
        setHighlightIndex((prev) =>
          e.key === "ArrowDown"
            ? (prev + 1) % totalItems
            : prev <= 0
              ? totalItems - 1
              : prev - 1
        );
      }
      return;
    }
    // Space still types a space, unless the arrow keys were used to choose an option.
    if (hasHighlight && (e.key === "Enter" || (e.key === " " && usedArrowKeysRef.current))) {
      e.preventDefault();
      addSkillName(
        highlightIndex < suggestions.length ? suggestions[highlightIndex].name : trimmedQuery
      );
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (trimmedQuery) {
        const exactSuggestion = suggestions.find(
          (s) => s.name.toLowerCase() === trimmedQuery.toLowerCase()
        );
        addSkillName(exactSuggestion ? exactSuggestion.name : trimmedQuery);
      }
    }
  };

  return (
    <div ref={containerRef} className={cn(className)}>
      <div
        ref={inputBarRef}
        className="relative"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) closeMenu();
        }}
      >
        <div className="flex gap-2">
          <div
            className={cn(
              "relative flex flex-1 items-center rounded-lg border bg-white transition-colors dark:bg-slate-900",
              compact ? "min-h-8" : "h-10 shadow-sm",
              hasWarningBorder
                ? "border-amber-300 dark:border-amber-700"
                : "border-slate-200 dark:border-slate-700",
              theme.ring,
              disabled && "opacity-60 pointer-events-none"
            )}
          >
            <Search
              className={cn(
                "pointer-events-none shrink-0 text-slate-400",
                compact ? "ml-2.5 h-3.5 w-3.5" : "ml-3 h-4 w-4"
              )}
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              disabled={disabled}
              aria-label={ariaLabel}
              aria-expanded={showMenu}
              role="combobox"
              aria-autocomplete="list"
              aria-controls={showMenu ? listboxId : undefined}
              aria-activedescendant={
                hasHighlight ? `${listboxId}-opt-${highlightIndex}` : undefined
              }
              placeholder={placeholder}
              onFocus={() => {
                openMenu();
              }}
              onClick={() => {
                if (!open) openMenu();
              }}
              onChange={(e) => {
                setQuery(e.target.value);
                openMenu();
                setHighlightIndex(-1);
              }}
              onKeyDown={handleKeyDown}
              className={cn(
                "cmdk-input w-full bg-transparent outline-none focus:outline-none focus-visible:outline-none placeholder:text-slate-400 text-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500",
                compact ? "px-2 py-1.5 text-xs" : "px-2.5 py-2 text-sm"
              )}
            />
            {searching ? (
              <Loader2 className="mr-2.5 h-3.5 w-3.5 animate-spin text-slate-400 shrink-0" />
            ) : (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Toggle skills dropdown"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (open) {
                    closeMenu();
                  } else {
                    inputRef.current?.focus();
                    openMenu();
                  }
                }}
                className="cmdk-input mr-2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors shrink-0"
              >
                <ChevronDown
                  className={cn(
                    "transition-transform",
                    compact ? "h-3.5 w-3.5" : "h-4 w-4",
                    open && "rotate-180"
                  )}
                />
              </button>
            )}
          </div>

          {showAddButton && (
            <button
              type="button"
              aria-label="Add skill"
              disabled={disabled || !trimmedQuery || queryIsInOtherList}
              onClick={() => addSkillName(trimmedQuery)}
              className={cn(
                "inline-flex items-center justify-center rounded-lg border font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0",
                compact ? "px-2.5 py-1.5 text-xs gap-1" : "h-10 w-10 text-sm",
                theme.addBtn
              )}
            >
              <Plus className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
              {compact && <span>Add</span>}
            </button>
          )}
        </div>

        {/* Searchable dropdown menu */}
        {showMenu && (
          <div
            onMouseDown={(e) => e.preventDefault()} // keeps focus, and so the menu, in the field
            className={cn(
              "absolute left-0 right-0 z-50 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900",
              openUpward ? "bottom-full mb-1.5" : "top-full mt-1.5"
            )}
          >
          <div className="border-b border-slate-100 bg-slate-50/70 px-2.5 py-2 space-y-1.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
              <span>
                {trimmedQuery
                  ? `Matching Skills (${suggestions.length})`
                  : contextualSuggestions.length > 0
                    ? `Suggested & Catalog Skills (${suggestions.length})`
                    : `Catalog Skills (${suggestions.length})`}
              </span>
              <span>Click or press Enter</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {CATEGORY_FILTER_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  tabIndex={-1}
                  aria-pressed={categoryFilter === tab.key}
                  onClick={() => {
                    setCategoryFilter(tab.key);
                    setHighlightIndex(-1);
                  }}
                  className={cn(
                    "cmdk-input rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors border",
                    categoryFilter === tab.key
                      ? theme.chip
                      : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {otherListMatches.length > 0 && (
            <p
              role="status"
              className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
            >
              Already in {otherList?.label}: {otherListMatches.join(", ")}
            </p>
          )}
          {totalItems === 0 && otherListMatches.length === 0 && (
            <p className="px-3 py-3 text-xs text-slate-400 text-center">
              No matching skills in this category. Try &ldquo;All&rdquo; or type to add a custom skill.
            </p>
          )}

          <div
            id={listboxId}
            role="listbox"
            aria-label={`${ariaLabel} options`}
            tabIndex={-1}
            className={cn("max-h-60 overflow-y-auto", totalItems > 0 && "py-1")}
          >

          {suggestions.map((option, idx) => {
            const isHighlighted = idx === highlightIndex;
            const categoryStyle =
              (option.category && CATEGORY_BADGE[option.category]) ||
              "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
            return (
              <div
                key={`${option.id}-${option.name}`}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isHighlighted}
                onClick={() => addSkillName(option.name)}
                onMouseMove={() => highlightOnHover(idx)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors",
                  isHighlighted
                    ? theme.highlightRow
                    : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                )}
              >
                <span className="truncate font-medium">{option.name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {option.isRecommended && (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                      Suggested
                    </span>
                  )}
                  {option.category && option.category !== "SUGGESTED" && (
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                        categoryStyle
                      )}
                    >
                      {option.category}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {canAddCustom && (
            <div
              id={`${listboxId}-opt-${suggestions.length}`}
              role="option"
              aria-selected={highlightIndex === suggestions.length}
              onClick={() => addSkillName(trimmedQuery)}
              onMouseMove={() => highlightOnHover(suggestions.length)}
              className={cn(
                "flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm border-t border-slate-100 dark:border-slate-800 transition-colors",
                highlightIndex === suggestions.length
                  ? theme.highlightRow
                  : "bg-slate-50/70 text-slate-700 hover:bg-slate-100/80 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:bg-slate-800"
              )}
            >
              <Plus className={cn("h-3.5 w-3.5 shrink-0", theme.customBadge)} />
              <span>
                Add <strong>&ldquo;{trimmedQuery}&rdquo;</strong> as custom skill
              </span>
            </div>
          )}
          </div>
        </div>
        )}
      </div>

      {/* Selected skill chips */}
      {showChips && values.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {values.map((skill) => (
            <span
              key={skill}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium",
                theme.chip
              )}
            >
              {skill}
              <button
                type="button"
                aria-label={`Remove ${skill}`}
                onClick={() => removeSkillName(skill)}
                className={cn("transition-colors", theme.chipRemove)}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Contextual role & JD skill suggestions */}
      {showSuggestionPanel && (contextualSuggestions.length > 0 || onRequestAiSuggestions) && (
        <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <Sparkles className="h-3 w-3 text-emerald-600 shrink-0 dark:text-emerald-400" />
              {contextualSuggestions.length > 0
                ? "Suggested from Title & JD"
                : "Enter a Job Title or JD above to get skill suggestions"}
            </span>
            <div className="flex items-center gap-2">
              {contextualSuggestions.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const top = contextualSuggestions.slice(0, 4);
                    const merged = [...values];
                    for (const skill of top) {
                      if (!merged.some((existing) => existing.trim().toLowerCase() === skill.toLowerCase())) {
                        merged.push(skill);
                      }
                    }
                    onChange(merged);
                  }}
                  className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
                >
                  + Add top {Math.min(4, contextualSuggestions.length)}
                </button>
              )}
              {onRequestAiSuggestions && (
                <button
                  type="button"
                  onClick={onRequestAiSuggestions}
                  disabled={aiSuggestLoading || aiSuggestDisabled}
                  className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50/80 px-2 py-0.5 text-[11px] font-semibold text-purple-700 hover:bg-purple-100 transition-colors disabled:opacity-50 dark:border-purple-900/60 dark:bg-purple-950/40 dark:text-purple-300 dark:hover:bg-purple-900/50"
                >
                  {aiSuggestLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  {aiSuggestLoading ? "Suggesting..." : "Suggest with AI"}
                </button>
              )}
            </div>
          </div>
          {contextualSuggestions.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {contextualSuggestions.slice(0, 6).map((skill) => (
                <button
                  key={skill}
                  type="button"
                  onClick={() => addSkillName(skill)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-white px-2.5 py-0.5 text-xs font-medium text-emerald-800 hover:border-emerald-300 hover:bg-emerald-50 transition-colors dark:border-emerald-900/60 dark:bg-slate-900 dark:text-emerald-300 dark:hover:border-emerald-800 dark:hover:bg-emerald-950/50"
                >
                  <Plus className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  {skill}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
