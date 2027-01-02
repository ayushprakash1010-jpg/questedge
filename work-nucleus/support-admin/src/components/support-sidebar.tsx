"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Building2,
  Ticket,
  BarChart3,
  Wrench,
  Headset,
  LogOut,
  Users,
  Store,
  Bot,
  Shield,
  HeartPulse,
  FileText,
  ScrollText,
  Briefcase,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useProfile } from "@/hooks/use-profile";
import { getEffectiveSupportRole, isSupportAdminProfile } from "@/lib/support-role";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  adminOnly?: boolean;
}

interface NavGroup {
  label?: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    items: [{ label: "Overview", href: "/", icon: LayoutDashboard }],
  },
  {
    label: "Organization",
    items: [
      { label: "Organizations", href: "/organizations", icon: Building2 },
      { label: "Users", href: "/users", icon: Users },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Tickets", href: "/tickets", icon: Ticket },
      { label: "Marketplace", href: "/marketplace", icon: Store },
      { label: "External Jobs", href: "/external-jobs", icon: Briefcase },
    ],
  },
  {
    label: "Platform",
    items: [
      { label: "AI Operations", href: "/ai-operations", icon: Bot, adminOnly: true },
      { label: "Metrics", href: "/metrics", icon: BarChart3 },
      { label: "Security", href: "/security", icon: Shield, adminOnly: true },
      { label: "Audit Logs", href: "/audit-logs", icon: ScrollText, adminOnly: true },
      { label: "Tools", href: "/tools", icon: Wrench },
      { label: "System Health", href: "/system-health", icon: HeartPulse, adminOnly: true },
    ],
  },
];

const MAIN_APP_URL = process.env.NEXT_PUBLIC_MAIN_APP_URL || "https://www.questedge.in";

interface SupportSidebarProps {
  mobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
}

/** Always visible from `lg` up. Below that it is a menu that slides over the page. */
export function SupportSidebar({ mobileMenuOpen, onCloseMobileMenu }: SupportSidebarProps) {
  const pathname = usePathname();
  const { profile } = useProfile();
  const isAdmin = isSupportAdminProfile(profile);
  const effectiveSupportRole = getEffectiveSupportRole(profile);

  const drawerRef = useFocusTrap({ isOpen: mobileMenuOpen, onClose: onCloseMobileMenu });

  const brand = (
    <Link href="/" onClick={onCloseMobileMenu} className="flex items-center gap-2">
      <Headset className="h-5 w-5 text-primary" />
      <span className="whitespace-nowrap text-lg font-bold lg:text-xl">QuestEdge Admin</span>
    </Link>
  );

  const menu = (
    <>
      <nav className="min-h-0 flex-1 overflow-y-auto p-3 space-y-4">
        {navGroups.map((group) => (
          <div key={group.label ?? "root"}>
            {group.label && (
              <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items
                .filter((item) => !item.adminOnly || isAdmin)
                .map((item) => {
                  const isActive =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onCloseMobileMenu}
                      className={cn(
                        "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                      )}
                    >
                      <item.icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </Link>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-1.5 border-t p-3">
        {profile && (
          <div className="mb-2 px-1 text-xs text-muted-foreground">
            <p className="font-medium text-foreground truncate">{profile.name}</p>
            <p className="truncate">{effectiveSupportRole || profile.role}</p>
          </div>
        )}
        <a
          href={MAIN_APP_URL}
          className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
        >
          ← Back to Main App
        </a>
        <a
          href="/auth/logout"
          className="flex items-center gap-2 text-xs text-muted-foreground hover:text-red-500"
        >
          <LogOut className="h-3 w-3" />
          Sign Out
        </a>
      </div>
    </>
  );

  return (
    <>
      <aside className="hidden h-full w-64 shrink-0 flex-col overflow-hidden border-r bg-card lg:flex">
        <div className="flex h-14 shrink-0 items-center border-b px-6">{brand}</div>
        {menu}
      </aside>

      {mobileMenuOpen && (
        <div className="lg:hidden">
          <div
            aria-hidden="true"
            onClick={onCloseMobileMenu}
            className="fixed inset-0 z-40 bg-slate-900/50"
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            className="fixed inset-y-0 left-0 z-50 flex w-64 max-w-[85vw] flex-col overflow-hidden border-r bg-card shadow-2xl outline-none"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b pl-4 pr-2">
              {brand}
              <button
                type="button"
                data-autofocus
                onClick={onCloseMobileMenu}
                aria-label="Close navigation menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {menu}
          </div>
        </div>
      )}
    </>
  );
}

