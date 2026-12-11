"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  Bell,
  Check,
  CheckCheck,
  RefreshCw,
  Target,
  Briefcase,
  Gift,
  Clock,
  ArrowRight,
  Sparkles,
  FileText,
  ClipboardCheck,
  ShieldCheck,
} from "lucide-react";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import { MarketplaceEmptyState } from "@/components/ui/marketplace-empty-state";
import { ErrorBanner } from "@/components/ui/error-state";

interface NotificationItem {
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

const DEFAULT_CATEGORY_TABS = [
  { id: "ALL", label: "All Notifications" },
  { id: "UNREAD", label: "Unread" },
  { id: "REFERRALS", label: "Referrals & Consents" },
  { id: "MANDATES", label: "Mandates & Pipeline" },
  { id: "REWARDS", label: "Rewards & Escrow" },
];

export default function NotificationsPage() {
  const shell = useOptionalWorkspaceShell();
  const isCandidatePortal = shell?.userType === "candidate";
  const categoryTabs = isCandidatePortal
    ? DEFAULT_CATEGORY_TABS.filter((tab) => tab.id !== "REWARDS")
    : DEFAULT_CATEGORY_TABS;
  const [activeTab, setActiveTab] = useState("ALL");
  const hasSeededFromShell = Boolean(
    shell?.notificationsLoaded && shell.recentNotifications.length > 0,
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    hasSeededFromShell ? shell!.recentNotifications.slice(0, 15) : [],
  );
  const [unreadCount, setUnreadCount] = useState(() =>
    shell ? shell.unreadCount : 0,
  );
  const [loading, setLoading] = useState(() => !hasSeededFromShell);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const shellSetUnreadCount = shell?.setUnreadCount;
  const shellSetRecentNotifications = shell?.setRecentNotifications;

  const syncUnreadCount = useCallback(
    (next: number | ((prev: number) => number)) => {
      setUnreadCount(next);
      shellSetUnreadCount?.(next);
    },
    [shellSetUnreadCount],
  );

  const fetchNotifications = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent && (notificationsRef.current.length === 0 || activeTab !== "ALL" || page !== 1)) {
        setLoading(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("limit", "15");

        if (activeTab === "UNREAD") {
          params.set("unreadOnly", "true");
        } else if (activeTab !== "ALL") {
          params.set("category", activeTab);
        }

        const res = await fetch(`/api/notifications?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`Failed to load notifications (${res.status})`);
        }
        const data = await res.json();
        const items: NotificationItem[] = data.data || [];
        setNotifications(items);
        if (data.meta) {
          setTotalPages(data.meta.totalPages || 1);
          setTotalItems(data.meta.total || 0);
          if (typeof data.meta.unreadCount === "number") {
            syncUnreadCount(data.meta.unreadCount);
          }
        }
        if (activeTab === "ALL" && page === 1 && shellSetRecentNotifications) {
          shellSetRecentNotifications((prev) => {
            if (prev.length <= 15) return items;
            const itemIds = new Set(items.map((item) => item.id));
            return [...items, ...prev.filter((item) => !itemIds.has(item.id))];
          });
        }
      } catch (err: any) {
        console.error("Failed to load notifications:", err);
        setError(err?.message || "Failed to load notifications. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [activeTab, page, syncUnreadCount, shellSetRecentNotifications],
  );

  useEffect(() => {
    const currentShell = shellRef.current;
    const canShowSeeded =
      activeTab === "ALL" &&
      page === 1 &&
      Boolean(currentShell?.notificationsLoaded && currentShell.recentNotifications.length > 0);
    if (canShowSeeded) {
      setNotifications(currentShell!.recentNotifications.slice(0, 15));
      setUnreadCount(currentShell!.unreadCount);
      setLoading(false);
    }
    void fetchNotifications({ silent: canShowSeeded });
  }, [activeTab, page, fetchNotifications]);

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    setPage(1);
  };

  const handleMarkAllRead = async () => {
    if (markingAllRead) return;
    setMarkingAllRead(true);
    setError(null);
    try {
      const res = await fetch("/api/notifications?action=mark-all-read", {
        method: "POST",
        cache: "no-store",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || errData?.message || `Failed to mark notifications read (${res.status})`);
      }
      syncUnreadCount(0);
      setNotifications((prev) =>
        activeTab === "UNREAD" ? [] : prev.map((n) => ({ ...n, read: true })),
      );
      if (shell) {
        shell.setRecentNotifications((prev) =>
          prev.map((n) => ({ ...n, read: true })),
        );
      }
      window.dispatchEvent(new Event("questedge:refresh-counts"));
    } catch (err: any) {
      console.error("Failed to mark all read:", err);
      setError(err?.message || "Failed to mark all notifications as read.");
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleMarkRead = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch("/api/notifications?action=mark-read", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id] }),
      });
      if (!res.ok) {
        throw new Error(`Failed to mark notification read (${res.status})`);
      }
      setNotifications((prev) =>
        activeTab === "UNREAD"
          ? prev.filter((n) => n.id !== id)
          : prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
      );
      if (shell) {
        shell.setRecentNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
        );
      }
      syncUnreadCount((c) => Math.max(0, c - 1));
    } catch (err: any) {
      console.error("Failed to mark notification read:", err);
      setError(err?.message || "Failed to mark notification as read.");
    }
  };

  const handleItemClick = async (n: NotificationItem) => {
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
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
      );
      if (shell) {
        shell.setRecentNotifications((prev) =>
          prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)),
        );
      }
      syncUnreadCount((c) => Math.max(0, c - 1));
    }
    if (n.actionUrl) {
      window.location.href = n.actionUrl;
    }
  };

  const getCategoryDetails = (type: string) => {
    const t = (type || "").toUpperCase();
    if (t.includes("REFERRAL") || t.includes("CONSENT")) {
      return {
        label: "Referral",
        icon: Target,
        badgeBg: "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800",
        iconBg: "bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300",
      };
    }
    if (t.includes("DECISION")) {
      return {
        label: "Decision",
        icon: Sparkles,
        badgeBg: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800",
        iconBg: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400",
      };
    }
    if (t.includes("OFFER")) {
      return {
        label: "Offer",
        icon: FileText,
        badgeBg: "bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800",
        iconBg: "bg-teal-100 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400",
      };
    }
    if (t.includes("ASSESSMENT")) {
      return {
        label: "Assessment",
        icon: ClipboardCheck,
        badgeBg: "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800",
        iconBg: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400",
      };
    }
    if (t.includes("JOINING")) {
      return {
        label: "Onboarding",
        icon: Check,
        badgeBg: "bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800",
        iconBg: "bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300",
      };
    }
    if (t.includes("BGV")) {
      return {
        label: "Verification",
        icon: ShieldCheck,
        badgeBg: "bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300 border-forest-200 dark:border-emerald-800",
        iconBg: "bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300",
      };
    }
    if (t.includes("PIPELINE") || t.includes("STAGE") || t.includes("MANDATE")) {
      return {
        label: t.includes("PIPELINE") || t.includes("STAGE") ? "Pipeline" : "Mandate",
        icon: Briefcase,
        badgeBg: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800",
        iconBg: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400",
      };
    }
    if (t.includes("REWARD")) {
      return {
        label: "Reward",
        icon: Gift,
        badgeBg: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800",
        iconBg: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400",
      };
    }
    if (t.includes("CLAIM")) {
      return {
        label: "Claim Scope",
        icon: Clock,
        badgeBg: "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800",
        iconBg: "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400",
      };
    }
    if (t.includes("BYPASS") || t.includes("HIRE")) {
      return {
        label: "Hire Check",
        icon: ShieldCheck,
        badgeBg: "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800",
        iconBg: "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400",
      };
    }
    return {
      label: "System",
      icon: Bell,
      badgeBg: "bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
      iconBg: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400",
    };
  };

  const formatTimestamp = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins} minutes ago`;
    if (diffHours < 24) return `${diffHours} hours ago`;
    return date.toLocaleDateString("en-IN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-md shadow-emerald-700/20">
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Notification Center
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isCandidatePortal
                  ? "Live activity feed for referral invitations, pipeline stages, assessments, and offers."
                  : shell?.userType === "company"
                    ? "Live activity feed for candidate referrals, pipeline stages, offers, BGV, and rewards."
                    : "Live activity feed for mandates, candidate referral consents, and bounty rewards."}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllRead}
              disabled={markingAllRead}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 shadow-xs hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 disabled:opacity-60 transition-colors"
            >
              <CheckCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              {markingAllRead ? "Marking..." : `Mark all read (${unreadCount})`}
            </button>
          )}

          <button
            onClick={() => {
              void fetchNotifications();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 shadow-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            title="Refresh feed"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin text-emerald-700 dark:text-emerald-400")} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-2">
        {categoryTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              className={cn(
                "whitespace-nowrap px-4 py-2 text-xs font-semibold rounded-xl transition-all",
                isActive
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300"
              )}
            >
              {tab.label}
              {tab.id === "UNREAD" && unreadCount > 0 && (
                <span className="ml-1.5 rounded-full bg-rose-500 text-white px-1.5 py-0.2 text-[10px] font-bold">
                  {unreadCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Error state */}
      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void fetchNotifications()}
          onReset={() => {
            setActiveTab("ALL");
            setPage(1);
          }}
        />
      )}

      {/* Notification Stream */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 animate-pulse flex items-start gap-4"
            >
              <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-1/3" />
                <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-3/4" />
              </div>
            </div>
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <MarketplaceEmptyState
          preset="notifications"
          title={activeTab === "UNREAD" ? "No Unread Notifications" : "All Caught Up!"}
          description={
            activeTab === "UNREAD"
              ? isCandidatePortal
                ? "You have zero unread notifications. Updates will appear here as your applications progress."
                : "You have zero unread notifications. New alerts will show up here as candidates advance."
              : isCandidatePortal
                ? "No activity records found in this category. Check back later or review your applications."
                : "No activity records found in this category. Check back later or review your active mandates."
          }
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const cat = getCategoryDetails(n.type);
            const Icon = cat.icon;

            return (
              <div
                key={n.id}
                role={n.actionUrl ? "button" : undefined}
                tabIndex={n.actionUrl ? 0 : undefined}
                onClick={() => handleItemClick(n)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    void handleItemClick(n);
                  }
                }}
                className={cn(
                  "group relative flex items-start gap-4 p-5 rounded-2xl border transition-all cursor-pointer shadow-xs dark:border-slate-800 dark:bg-slate-900",
                  !n.read
                    ? "bg-white dark:bg-slate-900 border-emerald-200 hover:border-emerald-300 hover:shadow-md ring-1 ring-emerald-50 dark:border-emerald-800 dark:ring-emerald-950/60"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 hover:shadow-sm"
                )}
              >
                {/* Unread pulse dot */}
                {!n.read && (
                  <div className="absolute top-5 right-5 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-700 animate-pulse" />
                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">New</span>
                  </div>
                )}

                {/* Category Icon */}
                <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", cat.iconBg)}>
                  <Icon className="h-5 w-5" />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0 pr-12">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className={cn("px-2 py-0.5 rounded-md text-[10px] font-bold border", cat.badgeBg)}>
                      {cat.label}
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-500">
                      {formatTimestamp(n.createdAt)}
                    </span>
                  </div>

                  <h4
                    className={cn(
                      "text-sm font-semibold tracking-tight",
                      !n.read ? "text-slate-900 dark:text-slate-100 font-bold" : "text-slate-800 dark:text-slate-200"
                    )}
                  >
                    {n.title}
                  </h4>

                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {n.body}
                  </p>

                  {/* Actions Bar */}
                  <div className="mt-3 flex items-center gap-4">
                    {n.actionUrl && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 group-hover:text-emerald-800 dark:group-hover:text-emerald-300 transition-colors">
                        View details
                        <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    )}

                    {!n.read && (
                      <button
                        onClick={(e) => handleMarkRead(n.id, e)}
                        className="text-[11px] font-medium text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Showing Page <span className="font-semibold text-slate-900 dark:text-slate-100">{page}</span> of{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">{totalPages}</span> ({totalItems} total)
          </p>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
