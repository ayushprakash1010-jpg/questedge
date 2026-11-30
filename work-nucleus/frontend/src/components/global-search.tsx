"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Search,
  Users,
  ClipboardList,
  X,
  ArrowRight,
  PanelLeft,
  Moon,
  Sun,
  Compass,
  Eye,
  EyeOff,
  Bell,
  Briefcase,
  Receipt,
  Code2,
  ShieldCheck,
  Plus,
  FileText,
  Award,
  IndianRupee,
  UserCircle,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getPortalNavSections, NavItem } from "@/components/sidebar";
import { PORTAL_LAUNCH_FLAGS } from "@/lib/feature-flags";
import {
  PortalRole,
  useOptionalWorkspaceShell,
} from "@/components/workspace-shell-context";
import { useProfile } from "@/hooks/use-profile";

interface SearchResults {
  portal?: PortalRole;
  candidates?: {
    id: string;
    name: string;
    email: string;
    currentRole: string | null;
    currentCompany?: string | null;
  }[];
  mandates?: {
    id: string;
    title: string;
    department?: string | null;
    location?: string | null;
    status: string;
    organization?: { name: string } | null;
  }[];
  hiringPlans?: { id: string; title: string; department: string; status: string }[];
  assessments?: { id: string; title: string; type: string; durationMinutes: number }[];
  offers?: {
    id: string;
    status: string;
    application?: {
      candidate?: { name?: string | null; email?: string | null } | null;
      mandate?: { title?: string | null } | null;
      hiringPlan?: { title?: string | null } | null;
    } | null;
  }[];
  bgvProfiles?: {
    id: string;
    status: string;
    riskScore?: string | null;
    candidate?: { name?: string | null; email?: string | null } | null;
  }[];
  jobs?: {
    id: string;
    title: string;
    department?: string | null;
    location?: string | null;
    workModel?: string | null;
    organization?: { name: string } | null;
  }[];
  referrals?: {
    id: string;
    status: string;
    mandate?: {
      id: string;
      title: string;
      organization?: { name: string } | null;
    } | null;
    candidateProfile?: { name?: string | null; email?: string | null } | null;
    recruiter?: { name?: string | null } | null;
  }[];
  applications?: {
    id: string;
    status: string;
    mandate?: {
      id: string;
      title: string;
      organization?: { name: string } | null;
    } | null;
    hiringPlan?: { title?: string | null } | null;
  }[];
}

interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  shortcutKeys?: string[];
  icon: React.ElementType;
  action: () => void;
}

interface QuickLinkSpec {
  id: string;
  portal: PortalRole | "all";
  group: string;
  label: string;
  subtitle: string;
  href: string;
  keywords: string;
  icon: React.ElementType;
  roles?: string[];
  enabled?: boolean;
}

const PORTAL_ACCENT_STYLES: Record<
  PortalRole,
  { triggerHover: string; iconAccent: string; activeRow: string; activeIcon: string }
> = {
  company: {
    triggerHover:
      "hover:border-indigo-300/90 hover:bg-white focus-visible:ring-indigo-500/25 dark:hover:border-indigo-700/80",
    iconAccent: "group-hover:text-indigo-500 dark:group-hover:text-indigo-400",
    activeRow: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
    activeIcon: "text-indigo-600 dark:text-indigo-400",
  },
  recruiter: {
    triggerHover:
      "hover:border-sky-300/90 hover:bg-white focus-visible:ring-sky-500/25 dark:hover:border-sky-700/80",
    iconAccent: "group-hover:text-sky-500 dark:group-hover:text-sky-400",
    activeRow: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
    activeIcon: "text-sky-600 dark:text-sky-400",
  },
  candidate: {
    triggerHover:
      "hover:border-emerald-300/90 hover:bg-white focus-visible:ring-emerald-500/25 dark:hover:border-emerald-700/80",
    iconAccent: "group-hover:text-emerald-500 dark:group-hover:text-emerald-400",
    activeRow: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    activeIcon: "text-emerald-600 dark:text-emerald-400",
  },
};

const QUICK_LINKS: QuickLinkSpec[] = [
  {
    id: "quick:/mandates/create",
    portal: "company",
    group: "Quick Actions",
    label: "Create New Mandate",
    subtitle: "Publish a new referral & hiring role",
    href: "/mandates/create",
    keywords: "new create post role job mandate opening",
    icon: Plus,
    roles: ["ADMIN", "HR", "HIRING_MANAGER"],
  },
  {
    id: "quick:/assessments/create",
    portal: "company",
    group: "Quick Actions",
    label: "Create Assessment",
    subtitle: "Build a technical or skill screening test",
    href: "/assessments/create",
    keywords: "new create assessment test coding screening",
    icon: Plus,
    roles: ["ADMIN", "HR", "HIRING_MANAGER", "INTERVIEWER"],
    enabled: PORTAL_LAUNCH_FLAGS.company.assessments,
  },
  {
    id: "quick:/offers/templates",
    portal: "company",
    group: "Quick Actions",
    label: "Offer Templates",
    subtitle: "Manage offer letter templates and clauses",
    href: "/offers/templates",
    keywords: "offer templates clauses letter",
    icon: FileText,
    roles: ["ADMIN", "HR", "HIRING_MANAGER"],
    enabled: PORTAL_LAUNCH_FLAGS.company.offers,
  },
  {
    id: "quick:/mandates/rewards",
    portal: "company",
    group: "Quick Actions",
    label: "Reward Tracking",
    subtitle: "Review referral bounties and payout approvals",
    href: "/mandates/rewards",
    keywords: "rewards bounty payouts commissions",
    icon: Award,
    roles: ["ADMIN", "HR"],
  },
  {
    id: "quick:/bgv/cost",
    portal: "company",
    group: "Quick Actions",
    label: "BGV Cost & Usage",
    subtitle: "Background verification spend and reports",
    href: "/bgv/cost",
    keywords: "bgv verification cost spend",
    icon: IndianRupee,
    roles: ["ADMIN", "HR"],
    enabled: PORTAL_LAUNCH_FLAGS.company.bgv,
  },
  {
    id: "quick:/profile",
    portal: "all",
    group: "Account",
    label: "Account & Security",
    subtitle: "View your user profile and session details",
    href: "/profile",
    keywords: "profile account settings user security",
    icon: UserCircle,
  },
];

function useIsMac() {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    const platform =
      (navigator as any).userAgentData?.platform ||
      navigator.platform ||
      navigator.userAgent ||
      "";
    setIsMac(/mac|iphone|ipad|ipod/i.test(platform));
  }, []);
  return isMac;
}

function ShortcutKeys({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {keys.map((k) => (
        <kbd
          key={k}
          className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md border border-slate-200/90 bg-white px-1.5 font-sans text-[10px] font-semibold tracking-tight text-slate-500 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

export function GlobalSearch({ userType = "company" }: { userType?: PortalRole }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const shell = useOptionalWorkspaceShell();
  const { profile } = useProfile();
  const effectiveUserType: PortalRole = shell?.userType ?? userType;
  const isMac = useIsMac();
  const accent = PORTAL_ACCENT_STYLES[effectiveUserType] ?? PORTAL_ACCENT_STYLES.company;

  const searchShortcutKeys = useMemo(
    () => (isMac ? ["⌘", "K"] : ["Ctrl", "K"]),
    [isMac],
  );
  const sidebarShortcutKeys = useMemo(
    () => (isMac ? ["⌘", "B"] : ["Ctrl", "B"]),
    [isMac],
  );

  const closeModal = useCallback(() => {
    abortRef.current?.abort();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setOpen(false);
    setQuery("");
    setResults(null);
    setLoading(false);
    setActiveIndex(0);
  }, []);

  const navigate = useCallback(
    (url: string) => {
      router.push(url);
      closeModal();
    },
    [router, closeModal],
  );

  // Cmd/Ctrl+K shortcut (works across Company, Recruiter, and Candidate portals)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !e.shiftKey) {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape" && open) {
        closeModal();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, closeModal]);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const search = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (trimmed.length < 2) {
        abortRef.current?.abort();
        setResults(null);
        setLoading(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&portal=${effectiveUserType}`,
          { signal: controller.signal },
        );
        if (res.ok) {
          setResults(await res.json());
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setResults(null);
        }
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [effectiveUserType],
  );

  const handleInput = (value: string) => {
    setQuery(value);
    setActiveIndex(0);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (value.trim().length < 2) {
      abortRef.current?.abort();
      setResults(null);
      setLoading(false);
      return;
    }
    debounceRef.current = setTimeout(() => search(value), 220);
  };

  // Filtered quick-jump pages for current portal + role-aware workspace actions
  const navEntries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const sections = getPortalNavSections(effectiveUserType);
    const entries: PaletteEntry[] = [];
    const quickEntries: PaletteEntry[] = [];
    const userRole = profile?.role;

    sections.forEach((section, sectionIdx) => {
      if (!q && sectionIdx > 0) return;
      section.items.forEach((item: NavItem) => {
        if (
          effectiveUserType === "company" &&
          userRole &&
          item.roles?.length &&
          !item.roles.includes(userRole)
        ) {
          return;
        }
        const haystack = [
          item.label,
          section.title || "",
          item.href,
          ...(item.keywords || []),
        ]
          .join(" ")
          .toLowerCase();

        if (!q || haystack.includes(q)) {
          entries.push({
            id: `nav:${item.href}`,
            group: section.title || "Pages",
            label: item.label,
            subtitle: section.title ? `Go to ${section.title}` : undefined,
            icon: item.icon,
            action: () => navigate(item.href),
          });
        }
      });
    });

    QUICK_LINKS.forEach((spec) => {
      if (spec.enabled === false) return;
      if (spec.portal !== "all" && spec.portal !== effectiveUserType) return;
      if (
        effectiveUserType === "company" &&
        userRole &&
        spec.roles?.length &&
        !spec.roles.includes(userRole)
      ) {
        return;
      }
      const haystack = `${spec.label} ${spec.subtitle} ${spec.keywords} ${spec.href}`.toLowerCase();
      if (!q || haystack.includes(q)) {
        quickEntries.push({
          id: spec.id,
          group: spec.group,
          label: spec.label,
          subtitle: spec.subtitle,
          icon: spec.icon,
          action: () => navigate(spec.href),
        });
      }
    });

    entries.push(...(q ? quickEntries : quickEntries.slice(0, 3)));

    if (q && !PORTAL_LAUNCH_FLAGS[effectiveUserType].sidebarNotifications) {
      if ("notifications alerts inbox updates bell".includes(q)) {
        entries.push({
          id: "nav:/notifications",
          group: effectiveUserType === "company" ? "Operations" : "Account",
          label: "Notifications",
          subtitle: "View all alerts and activity",
          icon: Bell,
          action: () => navigate("/notifications"),
        });
      }
    }

    if (shell) {
      const toggleText = shell.isCollapsed ? "Expand Sidebar" : "Collapse Sidebar";
      if (!q || `${toggleText} sidebar menu rail`.toLowerCase().includes(q)) {
        entries.push({
          id: "cmd:toggle-sidebar",
          group: "Workspace Actions",
          label: toggleText,
          subtitle: "Switch between full and compact icon rail",
          shortcutKeys: sidebarShortcutKeys,
          icon: PanelLeft,
          action: () => {
            shell.toggleCollapsed();
            closeModal();
          },
        });
      }

      const peekText = shell.autoPeek
        ? "Disable Hover-to-Peek Sidebar"
        : "Enable Hover-to-Peek Sidebar";
      if (!q || `${peekText} hover peek auto expand shrink`.toLowerCase().includes(q)) {
        entries.push({
          id: "cmd:toggle-peek",
          group: "Workspace Actions",
          label: peekText,
          subtitle: shell.autoPeek
            ? "Keep collapsed sidebar static on hover"
            : "Auto-expand collapsed sidebar cleanly on hover",
          icon: shell.autoPeek ? EyeOff : Eye,
          action: () => {
            shell.toggleAutoPeek();
            closeModal();
          },
        });
      }
    }

    const nextThemeLabel =
      resolvedTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
    if (!q || `${nextThemeLabel} theme appearance`.toLowerCase().includes(q)) {
      entries.push({
        id: "cmd:toggle-theme",
        group: "Workspace Actions",
        label: nextThemeLabel,
        subtitle: "Toggle interface appearance",
        icon: resolvedTheme === "dark" ? Sun : Moon,
        action: () => {
          setTheme(resolvedTheme === "dark" ? "light" : "dark");
          closeModal();
        },
      });
    }

    return entries;
  }, [
    query,
    effectiveUserType,
    profile?.role,
    shell,
    sidebarShortcutKeys,
    resolvedTheme,
    setTheme,
    navigate,
    closeModal,
  ]);

  const allSelectableEntries = useMemo<PaletteEntry[]>(() => {
    const items: PaletteEntry[] = [];

    if (results && query.trim().length >= 2) {
      if (effectiveUserType === "company") {
        (results.mandates || []).forEach((m) => {
          items.push({
            id: `mandate:${m.id}`,
            group: "Mandates",
            label: m.title,
            subtitle: [m.department, m.location, m.status].filter(Boolean).join(" · "),
            icon: Briefcase,
            action: () => navigate(`/mandates/${m.id}`),
          });
        });

        (results.candidates || []).forEach((c) => {
          const meta = [c.email, c.currentRole, c.currentCompany].filter(Boolean).join(" · ");
          items.push({
            id: `cand:${c.id}`,
            group: "Candidates",
            label: c.name,
            subtitle: meta,
            icon: Users,
            action: () => navigate(`/candidates?q=${encodeURIComponent(c.email || c.name)}`),
          });
        });

        if (PORTAL_LAUNCH_FLAGS.company.offers) {
          (results.offers || []).forEach((o) => {
            const candidateName = o.application?.candidate?.name || "Candidate Offer";
            const roleTitle =
              o.application?.mandate?.title || o.application?.hiringPlan?.title || "Offer";
            items.push({
              id: `offer:${o.id}`,
              group: "Offers",
              label: candidateName,
              subtitle: `${roleTitle} · ${o.status}`,
              icon: Receipt,
              action: () => navigate(`/offers/${o.id}`),
            });
          });
        }

        if (PORTAL_LAUNCH_FLAGS.company.assessments) {
          (results.assessments || []).forEach((a) => {
            items.push({
              id: `assess:${a.id}`,
              group: "Assessments",
              label: a.title,
              subtitle: `${a.type} · ${a.durationMinutes} min`,
              icon: Code2,
              action: () => navigate(`/assessments/${a.id}`),
            });
          });
        }

        if (PORTAL_LAUNCH_FLAGS.company.bgv) {
          (results.bgvProfiles || []).forEach((b) => {
            items.push({
              id: `bgv:${b.id}`,
              group: "BGV Verification",
              label: b.candidate?.name || "BGV Case",
              subtitle: [b.candidate?.email, b.status].filter(Boolean).join(" · "),
              icon: ShieldCheck,
              action: () => navigate(`/bgv/${b.id}`),
            });
          });
        }

        if (PORTAL_LAUNCH_FLAGS.company.hiringPlans) {
          (results.hiringPlans || []).forEach((p) => {
            items.push({
              id: `plan:${p.id}`,
              group: "Hiring Plans",
              label: p.title,
              subtitle: `${p.department} · ${p.status}`,
              icon: ClipboardList,
              action: () => navigate(`/hiring-plans/${p.id}`),
            });
          });
        }
      } else if (effectiveUserType === "recruiter") {
        (results.mandates || []).forEach((m) => {
          items.push({
            id: `rec-mandate:${m.id}`,
            group: "Marketplace Mandates",
            label: m.title,
            subtitle: [m.organization?.name, m.location || m.department]
              .filter(Boolean)
              .join(" · "),
            icon: Compass,
            action: () => navigate(`/recruiter/mandates/${m.id}`),
          });
        });

        (results.referrals || []).forEach((r) => {
          items.push({
            id: `rec-ref:${r.id}`,
            group: "My Referrals",
            label: `${r.candidateProfile?.name || "Candidate"} — ${r.mandate?.title || "Mandate"}`,
            subtitle: [r.mandate?.organization?.name, r.status].filter(Boolean).join(" · "),
            icon: Users,
            action: () => navigate("/recruiter/referrals"),
          });
        });
      } else if (effectiveUserType === "candidate") {
        (results.jobs || []).forEach((j) => {
          items.push({
            id: `cand-job:${j.id}`,
            group: "Open Jobs",
            label: j.title,
            subtitle: [j.organization?.name, j.location || j.workModel || "Direct Apply"]
              .filter(Boolean)
              .join(" · "),
            icon: Compass,
            action: () => navigate(`/candidate/jobs?q=${encodeURIComponent(j.title)}`),
          });
        });

        (results.applications || []).forEach((a) => {
          items.push({
            id: `cand-app:${a.id}`,
            group: "My Applications",
            label: a.mandate?.title || a.hiringPlan?.title || "Application",
            subtitle: [a.mandate?.organization?.name, a.status].filter(Boolean).join(" · "),
            icon: Briefcase,
            action: () => navigate("/candidate/applications"),
          });
        });

        (results.referrals || []).forEach((r) => {
          items.push({
            id: `cand-ref:${r.id}`,
            group: "Referral Requests",
            label: r.mandate?.title || "Referral Request",
            subtitle: [
              r.mandate?.organization?.name,
              r.recruiter?.name ? `Via ${r.recruiter.name}` : null,
              r.status,
            ]
              .filter(Boolean)
              .join(" · "),
            icon: Users,
            action: () => navigate("/candidate/referrals"),
          });
        });
      }
    }

    items.push(...navEntries);
    return items;
  }, [effectiveUserType, results, query, navEntries, navigate]);

  const groupedEntries = useMemo(() => {
    const map = new Map<string, { item: PaletteEntry; flatIdx: number }[]>();
    allSelectableEntries.forEach((item, idx) => {
      const existing = map.get(item.group) || [];
      existing.push({ item, flatIdx: idx });
      map.set(item.group, existing);
    });
    return Array.from(map.entries());
  }, [allSelectableEntries]);

  const handleModalKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" && modalRef.current) {
      const focusables = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
          return;
        }
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
          return;
        }
      }
    }
    if (allSelectableEntries.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % allSelectableEntries.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(
        (prev) => (prev - 1 + allSelectableEntries.length) % allSelectableEntries.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      allSelectableEntries[activeIndex]?.action();
    }
  };

  const triggerLabel =
    effectiveUserType === "company"
      ? "Search mandates, candidates, offers..."
      : effectiveUserType === "recruiter"
        ? "Search mandates, referrals, pages..."
        : "Search jobs, applications, referrals...";

  const inputPlaceholder =
    effectiveUserType === "company"
      ? "Search mandates, candidates, offers, assessments, or actions..."
      : effectiveUserType === "recruiter"
        ? "Search active mandates, your referrals, or jump to page..."
        : "Search open jobs, your applications, referrals, or pages...";

  return (
    <>
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open global search"
        className={cn(
          "group flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-slate-50/90 text-slate-500 shadow-2xs transition-all focus-visible:outline-none focus-visible:ring-2 sm:w-full sm:max-w-[440px] sm:justify-between sm:px-3.5 dark:border-slate-700/90 dark:bg-slate-800/75 dark:text-slate-400",
          accent.triggerHover,
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Search
            className={cn(
              "h-4 w-4 shrink-0 text-slate-400 transition-colors",
              accent.iconAccent,
            )}
          />
          <span className="hidden truncate text-[13px] text-slate-500 group-hover:text-slate-700 sm:inline dark:text-slate-400 dark:group-hover:text-slate-200">
            {triggerLabel}
          </span>
        </span>
        <ShortcutKeys keys={searchShortcutKeys} className="hidden shrink-0 sm:inline-flex" />
      </button>

      {/* Modal */}
      {open && (
        <>
          <div
            className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={closeModal}
          />
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label="Quick command palette"
            onKeyDown={handleModalKeyDown}
            className="fixed inset-x-4 top-[13%] z-50 mx-auto max-w-xl overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Search input */}
            <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 transition-colors focus-within:border-indigo-300 dark:border-slate-800 dark:focus-within:border-indigo-700">
              {loading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-500" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
              )}
              <input
                ref={inputRef}
                role="combobox"
                aria-expanded="true"
                aria-controls="global-search-listbox"
                aria-activedescendant={
                  allSelectableEntries[activeIndex]
                    ? `gs-opt-${allSelectableEntries[activeIndex].id}`
                    : undefined
                }
                value={query}
                onChange={(e) => handleInput(e.target.value)}
                placeholder={inputPlaceholder}
                className="cmdk-input flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => handleInput("")}
                  className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close search"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Results */}
            <div
              id="global-search-listbox"
              role="listbox"
              aria-label="Search results"
              className="max-h-96 overflow-y-auto p-2 scrollbar-thin"
            >
              {!loading && groupedEntries.length === 0 && (
                <div className="py-10 text-center text-sm text-slate-400">
                  No matching pages or records found for &ldquo;{query.trim()}&rdquo;
                </div>
              )}

              {groupedEntries.map(([groupName, items]) => (
                <div key={groupName} className="mb-2.5 last:mb-0">
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {groupName}
                  </p>
                  {items.map(({ item, flatIdx }) => {
                    const isSelected = flatIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        id={`gs-opt-${item.id}`}
                        role="option"
                        aria-selected={isSelected}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        onClick={item.action}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors",
                          isSelected
                            ? accent.activeRow
                            : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <item.icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              isSelected ? accent.activeIcon : "text-slate-400",
                            )}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{item.label}</p>
                            {item.subtitle && (
                              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                {item.subtitle}
                              </p>
                            )}
                          </div>
                        </div>
                        {item.shortcutKeys ? (
                          <ShortcutKeys keys={item.shortcutKeys} className="shrink-0" />
                        ) : (
                          <ArrowRight
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-opacity",
                              isSelected ? "opacity-100" : "opacity-0",
                            )}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Footer hint */}
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-400 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-500">
              <span>↑↓ Navigate · ↵ Open · Esc Close</span>
              <span className="inline-flex items-center gap-1.5">
                <ShortcutKeys keys={sidebarShortcutKeys} />
                <span>Toggle Sidebar</span>
              </span>
            </div>
          </div>
        </>
      )}
    </>
  );
}
