"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import {
  getPendingConsents,
  getRecruiterDashboard,
} from "@/lib/marketplace-api";

export type PortalRole = "company" | "recruiter" | "candidate";

export interface WorkspaceNotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  entityType?: string | null;
  entityId?: string | null;
  actionUrl?: string | null;
  createdAt: string;
}

export const SIDEBAR_EXPANDED_WIDTH = 240;
export const SIDEBAR_COLLAPSED_WIDTH = 68;

const STORAGE_COLLAPSED_KEY = "questedge.sidebar.collapsed";
const STORAGE_SECTIONS_KEY = "questedge.sidebar.sections";
const STORAGE_AUTO_PEEK_KEY = "questedge.sidebar.autopeek";

const IS_MOCK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_DATA === "true";

interface WorkspaceShellContextValue {
  userType: PortalRole;
  isCollapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
  autoPeek: boolean;
  setAutoPeek: (enabled: boolean) => void;
  toggleAutoPeek: () => void;
  isMobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  toggleMobileOpen: () => void;
  isSectionCollapsed: (sectionTitle: string) => boolean;
  toggleSection: (sectionTitle: string) => void;
  unreadCount: number;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  refreshUnreadCount: () => Promise<void>;
  recentNotifications: WorkspaceNotificationItem[];
  setRecentNotifications: React.Dispatch<
    React.SetStateAction<WorkspaceNotificationItem[]>
  >;
  notificationsLoaded: boolean;
  notificationsLoading: boolean;
  refreshNotifications: (opts?: {
    force?: boolean;
    minAgeMs?: number;
  }) => Promise<void>;
  actionBadges: Record<string, number>;
  refreshActionBadges: () => Promise<void>;
  hydrated: boolean;
}

const WorkspaceShellContext = createContext<WorkspaceShellContextValue | null>(
  null
);

/** The number on the bell, without loading the notifications. Null when it is not known. */
export async function fetchUnreadCount(): Promise<number | null> {
  try {
    const res = await fetch("/api/notifications?type=unread-count", { cache: "no-store" });
    if (!res.ok) return null;
    const count = (await res.json())?.unreadCount;
    return typeof count === "number" ? count : null;
  } catch {
    return null;
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('.monaco-editor, [contenteditable="true"]'));
}

export function WorkspaceShellProvider({
  userType,
  children,
}: {
  userType: PortalRole;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsedState] = useState(true);
  const [autoPeek, setAutoPeekState] = useState(true);
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >({});
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [recentNotifications, setRecentNotifications] = useState<
    WorkspaceNotificationItem[]
  >([]);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [actionBadges, setActionBadges] = useState<Record<string, number>>({});
  const [hydrated, setHydrated] = useState(false);
  const inFlightNotifRef = useRef<Promise<void> | null>(null);
  const lastNotifFetchedAtRef = useRef(0);
  const portalVersionRef = useRef(0);

  // Hydrate persisted sidebar preferences safely after mount to avoid SSR mismatch
  useEffect(() => {
    try {
      const savedCollapsed = window.localStorage.getItem(STORAGE_COLLAPSED_KEY);
      if (savedCollapsed !== null) {
        setIsCollapsedState(savedCollapsed === "true");
      }
      const savedPeek = window.localStorage.getItem(STORAGE_AUTO_PEEK_KEY);
      if (savedPeek !== null) {
        setAutoPeekState(savedPeek === "true");
      }
      const savedSections = window.localStorage.getItem(STORAGE_SECTIONS_KEY);
      if (savedSections) {
        const parsed = JSON.parse(savedSections);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          setCollapsedSections(parsed as Record<string, boolean>);
        }
      }
    } catch {
      // Ignore storage access errors (e.g. private browsing restrictions)
    } finally {
      setHydrated(true);
    }
  }, []);

  const setCollapsed = useCallback((collapsed: boolean) => {
    setIsCollapsedState(collapsed);
    try {
      window.localStorage.setItem(STORAGE_COLLAPSED_KEY, String(collapsed));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setIsCollapsedState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_COLLAPSED_KEY, String(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const setAutoPeek = useCallback((enabled: boolean) => {
    setAutoPeekState(enabled);
    try {
      window.localStorage.setItem(STORAGE_AUTO_PEEK_KEY, String(enabled));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleAutoPeek = useCallback(() => {
    setAutoPeekState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_AUTO_PEEK_KEY, String(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const toggleMobileOpen = useCallback(() => {
    setIsMobileOpen((prev) => !prev);
  }, []);

  const sectionKey = useCallback(
    (sectionTitle: string) => `${userType}:${sectionTitle}`,
    [userType]
  );

  const isSectionCollapsed = useCallback(
    (sectionTitle: string) => Boolean(collapsedSections[sectionKey(sectionTitle)]),
    [collapsedSections, sectionKey]
  );

  const toggleSection = useCallback(
    (sectionTitle: string) => {
      const key = sectionKey(sectionTitle);
      setCollapsedSections((prev) => {
        const next = { ...prev, [key]: !prev[key] };
        try {
          window.localStorage.setItem(STORAGE_SECTIONS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage write errors
        }
        return next;
      });
    },
    [sectionKey]
  );

  // Close mobile drawer automatically on route changes
  useEffect(() => {
    setIsMobileOpen(false);
  }, [pathname]);

  // Keyboard shortcuts: Cmd/Ctrl+B toggles sidebar (or mobile drawer below lg), Escape closes drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isMobileOpen) {
        setIsMobileOpen(false);
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "b" &&
        !e.shiftKey &&
        !e.altKey &&
        !e.repeat
      ) {
        if (isEditableElement(e.target)) return;
        e.preventDefault();
        if (window.innerWidth < 1024) {
          toggleMobileOpen();
        } else {
          toggleCollapsed();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileOpen, toggleCollapsed, toggleMobileOpen]);

  // The list, for the TopBar bell and the Notification Center. Loaded when someone looks at it.
  const refreshNotifications = useCallback(
    async (opts?: { force?: boolean; minAgeMs?: number }) => {
      if (IS_MOCK) return;
      if (
        !opts?.force &&
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      if (
        opts?.minAgeMs &&
        lastNotifFetchedAtRef.current > 0 &&
        Date.now() - lastNotifFetchedAtRef.current < opts.minAgeMs &&
        !inFlightNotifRef.current
      ) {
        return;
      }
      if (inFlightNotifRef.current) {
        return inFlightNotifRef.current;
      }

      const fetchVersion = portalVersionRef.current;
      let run: Promise<void> | null = null;
      run = (async () => {
        setNotificationsLoading(true);
        try {
          const res = await fetch("/api/notifications?limit=25", {
            cache: "no-store",
          });
          if (!res.ok) return;
          const data = await res.json();
          if (portalVersionRef.current !== fetchVersion) return;

          const items: WorkspaceNotificationItem[] = Array.isArray(data?.data)
            ? data.data
            : [];
          const nextUnread =
            typeof data?.meta?.unreadCount === "number"
              ? data.meta.unreadCount
              : items.filter((n) => !n.read).length;

          setRecentNotifications(items);
          setUnreadCount(nextUnread);
          setNotificationsLoaded(true);
          lastNotifFetchedAtRef.current = Date.now();
        } catch {
          // Ignore transient network errors
        } finally {
          if (portalVersionRef.current === fetchVersion) {
            setNotificationsLoading(false);
          }
          if (inFlightNotifRef.current === run) {
            inFlightNotifRef.current = null;
          }
        }
      })();

      inFlightNotifRef.current = run;
      return run;
    },
    []
  );

  // Only the number, because every open tab keeps asking for it.
  const refreshUnreadCount = useCallback(async () => {
    if (IS_MOCK || document.visibilityState === "hidden") return;
    const fetchVersion = portalVersionRef.current;
    const count = await fetchUnreadCount();
    if (count !== null && portalVersionRef.current === fetchVersion) setUnreadCount(count);
  }, []);

  // Lightweight role-specific actionable counters (pending reviews, referrals, consent requests)
  const refreshActionBadges = useCallback(async () => {
    if (IS_MOCK) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    try {
      if (userType === "company") {
        const res = await fetch("/api/analytics?type=overview");
        if (res.ok) {
          const data = await res.json();
          const pendingReviews = Number(data?.pendingReferrals) || 0;
          setActionBadges({ "/candidates": pendingReviews });
        }
        return;
      }

      const tokenRes = await fetch("/api/auth/token");
      if (!tokenRes.ok) return;
      const { accessToken } = await tokenRes.json();
      if (!accessToken) return;

      if (userType === "recruiter") {
        const dash = await getRecruiterDashboard(accessToken);
        const activeReferrals =
          (Number(dash?.stats?.activePipeline) || 0) +
          (Number(dash?.stats?.pendingConsents) || 0);
        setActionBadges({ "/recruiter/referrals": activeReferrals });
      } else if (userType === "candidate") {
        const consents = await getPendingConsents(accessToken);
        const pendingConsents = Array.isArray(consents) ? consents.length : 0;
        setActionBadges({ "/candidate/referrals": pendingConsents });
      }
    } catch {
      // Ignore unprovisioned profiles or transient network errors
    }
  }, [userType]);

  // Reset role-specific badges and cached notifications immediately on role switch so stale data never flashes
  useEffect(() => {
    portalVersionRef.current += 1;
    inFlightNotifRef.current = null;
    lastNotifFetchedAtRef.current = 0;
    setActionBadges({});
    setRecentNotifications([]);
    setNotificationsLoaded(false);
    setUnreadCount(0);
    void refreshActionBadges();
    void refreshUnreadCount();
  }, [userType, refreshActionBadges, refreshUnreadCount]);

  useEffect(() => {
    const unreadTimer = setInterval(() => {
      void refreshUnreadCount();
    }, 30000);
    const badgeTimer = setInterval(() => {
      void refreshActionBadges();
    }, 90000);
    const handleCustomRefresh = () => {
      lastNotifFetchedAtRef.current = 0; // The list is out of date too, so load it on the next look.
      void refreshUnreadCount();
      void refreshActionBadges();
    };
    window.addEventListener("questedge:refresh-counts", handleCustomRefresh);
    return () => {
      clearInterval(unreadTimer);
      clearInterval(badgeTimer);
      window.removeEventListener("questedge:refresh-counts", handleCustomRefresh);
    };
  }, [refreshUnreadCount, refreshActionBadges]);

  const value = useMemo<WorkspaceShellContextValue>(
    () => ({
      userType,
      isCollapsed,
      setCollapsed,
      toggleCollapsed,
      autoPeek,
      setAutoPeek,
      toggleAutoPeek,
      isMobileOpen,
      setMobileOpen: setIsMobileOpen,
      toggleMobileOpen,
      isSectionCollapsed,
      toggleSection,
      unreadCount,
      setUnreadCount,
      refreshUnreadCount,
      recentNotifications,
      setRecentNotifications,
      notificationsLoaded,
      notificationsLoading,
      refreshNotifications,
      actionBadges,
      refreshActionBadges,
      hydrated,
    }),
    [
      userType,
      isCollapsed,
      setCollapsed,
      toggleCollapsed,
      autoPeek,
      setAutoPeek,
      toggleAutoPeek,
      isMobileOpen,
      toggleMobileOpen,
      isSectionCollapsed,
      toggleSection,
      unreadCount,
      refreshUnreadCount,
      recentNotifications,
      notificationsLoaded,
      notificationsLoading,
      refreshNotifications,
      actionBadges,
      refreshActionBadges,
      hydrated,
    ]
  );

  return (
    <WorkspaceShellContext.Provider value={value}>
      {children}
    </WorkspaceShellContext.Provider>
  );
}

export function useWorkspaceShell(): WorkspaceShellContextValue {
  const ctx = useContext(WorkspaceShellContext);
  if (!ctx) {
    throw new Error(
      "useWorkspaceShell must be used inside a WorkspaceShellProvider"
    );
  }
  return ctx;
}

export function useOptionalWorkspaceShell(): WorkspaceShellContextValue | null {
  return useContext(WorkspaceShellContext);
}
