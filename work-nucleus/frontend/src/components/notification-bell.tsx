"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  fetchUnreadCount,
  useOptionalWorkspaceShell,
  type WorkspaceNotificationItem,
} from "@/components/workspace-shell-context";
import {
  Bell,
  Check,
  ArrowRight,
  Target,
  Briefcase,
  Gift,
  Clock,
  Sparkles,
  FileText,
  ClipboardCheck,
  ShieldCheck,
} from "lucide-react";

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  actionUrl: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const shell = useOptionalWorkspaceShell();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL");
  const [localNotifications, setLocalNotifications] = useState<Notification[]>([]);
  const [localUnreadCount, setLocalUnreadCount] = useState(0);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [localLoading, setLocalLoading] = useState(false);
  const [extraUnread, setExtraUnread] = useState<Notification[] | null>(null);
  const [loadingExtraUnread, setLoadingExtraUnread] = useState(false);

  const unreadCount = shell ? shell.unreadCount : localUnreadCount;
  const setUnreadCount = shell ? shell.setUnreadCount : setLocalUnreadCount;
  const allNotifications: Notification[] = shell
    ? (shell.recentNotifications as Notification[])
    : localNotifications;
  const hasLoaded = shell ? shell.notificationsLoaded : localLoaded;
  const isFetchingAll = shell ? shell.notificationsLoading : localLoading;
  const hasShell = Boolean(shell);
  const refreshShell = shell?.refreshNotifications;
  const setShellRecent = shell?.setRecentNotifications;

  const setAllNotifications = useCallback(
    (updater: React.SetStateAction<Notification[]>) => {
      if (setShellRecent) {
        setShellRecent(
          updater as React.SetStateAction<WorkspaceNotificationItem[]>,
        );
      } else {
        setLocalNotifications(updater);
      }
    },
    [setShellRecent],
  );

  const fetchAllAndCount = useCallback(async () => {
    if (refreshShell) {
      await refreshShell({ force: true });
      return;
    }
    setLocalLoading(true);
    try {
      const res = await fetch("/api/notifications?limit=25", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const items: Notification[] = Array.isArray(data?.data) ? data.data : [];
        const nextUnread =
          typeof data?.meta?.unreadCount === "number"
            ? data.meta.unreadCount
            : items.filter((n) => !n.read).length;
        setLocalNotifications(items);
        setLocalUnreadCount(nextUnread);
        setLocalLoaded(true);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLocalLoading(false);
    }
  }, [refreshShell]);

  useEffect(() => {
    if (hasShell) return;
    const refreshCount = async () => {
      const count = await fetchUnreadCount();
      if (count !== null) setLocalUnreadCount(count);
    };
    void refreshCount();
    const interval = setInterval(refreshCount, 30000);
    return () => clearInterval(interval);
  }, [hasShell]);

  // Also when the count changes while the bell is open, so a new item shows up in the list
  useEffect(() => {
    if (!open) return;
    if (refreshShell) {
      void refreshShell({ force: true, minAgeMs: 10_000 });
    } else {
      void fetchAllAndCount();
    }
  }, [open, unreadCount, refreshShell, fetchAllAndCount]);

  const unreadFromRecent = allNotifications.filter((n) => !n.read);

  // If user switches to "Unread only" and some unread items fall past the newest 25, fetch them once without wiping current items
  useEffect(() => {
    if (!open || filter !== "UNREAD") {
      setExtraUnread(null);
      return;
    }
    if (!hasLoaded || unreadCount <= unreadFromRecent.length || allNotifications.length < 25) {
      setExtraUnread(null);
      return;
    }
    let cancelled = false;
    setLoadingExtraUnread(true);
    fetch("/api/notifications?unreadOnly=true&limit=15", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.data)) {
          setExtraUnread(data.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingExtraUnread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, filter, hasLoaded, unreadCount, unreadFromRecent.length, allNotifications.length]);

  const visibleNotifications =
    filter === "UNREAD"
      ? (extraUnread ?? unreadFromRecent).slice(0, 15)
      : allNotifications.slice(0, 15);
  const showSkeleton =
    visibleNotifications.length === 0 &&
    (!hasLoaded || isFetchingAll || (filter === "UNREAD" && loadingExtraUnread));

  const handleMarkAllRead = async () => {
    try {
      const res = await fetch("/api/notifications?action=mark-all-read", {
        method: "POST",
        cache: "no-store",
      });
      if (!res.ok) return;
      setUnreadCount(0);
      setAllNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setExtraUnread([]);
      window.dispatchEvent(new Event("questedge:refresh-counts"));
    } catch {
      // Keep current unread state intact on failure
    }
  };

  const handleClick = async (n: Notification) => {
    if (!n.read) {
      try {
        await fetch("/api/notifications?action=mark-read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: [n.id] }),
        });
      } catch {
        // Proceed with navigation even if mark-read fails transiently
      }
      setAllNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
      );
      setExtraUnread((prev) => (prev ? prev.filter((item) => item.id !== n.id) : prev));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (n.actionUrl) {
      window.location.href = n.actionUrl;
      setOpen(false);
    }
  };

  const timeAgo = (date: string) => {
    const mins = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  };

  const getCategoryIcon = (type: string) => {
    const t = (type || "").toUpperCase();
    if (t.includes("REFERRAL") || t.includes("CONSENT")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
          <Target className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("DECISION")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
          <Sparkles className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("OFFER")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
          <FileText className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("ASSESSMENT")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <ClipboardCheck className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("JOINING")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-900 dark:bg-emerald-950/70 dark:text-emerald-300">
          <Check className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("BGV")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <ShieldCheck className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("PIPELINE") || t.includes("STAGE") || t.includes("MANDATE")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-forest-50 text-forest-900 dark:bg-emerald-950/70 dark:text-emerald-300">
          <Briefcase className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("REWARD")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
          <Gift className="h-4 w-4" />
        </div>
      );
    }
    if (t.includes("CLAIM")) {
      return (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
          <Clock className="h-4 w-4" />
        </div>
      );
    }
    return (
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <Bell className="h-4 w-4" />
      </div>
    );
  };

  // Handle Escape key to close popover
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        onMouseEnter={() => {
          if (!hasLoaded && !isFetchingAll) {
            void fetchAllAndCount();
          }
        }}
        onFocus={() => {
          if (!hasLoaded && !isFetchingAll) {
            void fetchAllAndCount();
          }
        }}
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-live="polite"
            aria-atomic="true"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-white dark:bg-emerald-600 dark:ring-slate-900"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
            <span className="sr-only">unread notifications</span>
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="region"
            aria-label="Notification inbox"
            className="absolute right-0 z-50 mt-2 w-88 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 outline-none dark:border-slate-700 dark:bg-slate-900"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Notifications</h3>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 border border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800">
                    {unreadCount} unread
                  </span>
                )}
              </div>
              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded"
                >
                  Mark all read
                </button>
              )}
            </div>

            {/* Filter Toggle */}
            <div role="tablist" aria-label="Notification filter" className="flex border-b border-slate-100 px-4 py-1.5 bg-white gap-2 dark:border-slate-800 dark:bg-slate-900">
              <button
                role="tab"
                aria-selected={filter === "ALL"}
                onClick={() => setFilter("ALL")}
                className={cn(
                  "px-3 py-1 text-xs font-medium rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600",
                  filter === "ALL"
                    ? "bg-emerald-50 text-emerald-800 font-semibold dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                All
              </button>
              <button
                role="tab"
                aria-selected={filter === "UNREAD"}
                onClick={() => setFilter("UNREAD")}
                className={cn(
                  "px-3 py-1 text-xs font-medium rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600",
                  filter === "UNREAD"
                    ? "bg-emerald-50 text-emerald-800 font-semibold dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                Unread only
              </button>
            </div>

            {/* List */}
            <div className="max-h-80 overflow-y-auto scrollbar-thin divide-y divide-slate-100 dark:divide-slate-800">
              {showSkeleton ? (
                <div className="p-3 space-y-3" aria-busy="true" aria-label="Loading notifications">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="flex items-start gap-3 p-1 animate-pulse">
                      <div className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800" />
                        <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleNotifications.length === 0 ? (
                <div className="py-10 text-center">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500 mb-2">
                    <Check className="h-5 w-5" />
                  </div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">You're all caught up!</p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                    {filter === "UNREAD" ? "No unread notifications" : "No notifications to display"}
                  </p>
                </div>
              ) : (
                visibleNotifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleClick(n)}
                    className={cn(
                      "flex w-full items-start gap-3 p-3.5 text-left transition-colors cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/70 focus:outline-none focus-visible:bg-slate-50 dark:focus-visible:bg-slate-800/70",
                      !n.read ? "bg-mint-50 dark:bg-emerald-950/25" : "bg-white dark:bg-slate-900"
                    )}
                  >
                    {getCategoryIcon(n.type)}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <p
                          className={cn(
                            "text-xs leading-snug truncate",
                            !n.read ? "font-bold text-slate-900 dark:text-slate-100" : "font-medium text-slate-700 dark:text-slate-300"
                          )}
                        >
                          {n.title}
                        </p>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                          {timeAgo(n.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {n.body}
                      </p>
                    </div>
                    {!n.read && (
                      <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                    )}
                  </button>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-slate-100 p-2.5 bg-slate-50 text-center dark:border-slate-800 dark:bg-slate-950/60">
              <Link
                href="/notifications"
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-300 transition-colors"
              >
                View full notification center
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
