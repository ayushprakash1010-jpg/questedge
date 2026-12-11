"use client";

import React from "react";
import { Sidebar } from "@/components/sidebar";
import { TopBar } from "@/components/top-bar";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import {
  WorkspaceShellProvider,
  PortalRole,
} from "@/components/workspace-shell-context";

/**
 * Standard authenticated workspace layout frame (Sidebar + TopBar + MobileBottomNav).
 * Shared by ProtectedLayout and authenticated views of candidate token routes.
 */
export function WorkspaceShell({
  userType,
  banner,
  children,
}: {
  userType: PortalRole;
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <WorkspaceShellProvider userType={userType}>
      <div className="flex h-screen print:h-auto print:block print:overflow-visible">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 z-50 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-lg ring-2 ring-white ring-offset-2 ring-offset-emerald-700 outline-none transition-all"
        >
          Skip to main content
        </a>
        <div className="print:hidden shrink-0">
          <Sidebar userType={userType} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden print:h-auto print:block print:overflow-visible">
          <div className="print:hidden">
            <TopBar />
          </div>
          <main
            id="main-content"
            tabIndex={-1}
            role="main"
            aria-label="Main Content"
            className="flex-1 overflow-y-auto bg-background p-4 pb-20 sm:p-6 md:pb-6 outline-none print:h-auto print:block print:overflow-visible print:p-0 print:bg-white"
          >
            {banner}
            {children}
          </main>
        </div>
        <MobileBottomNav userType={userType} />
      </div>
    </WorkspaceShellProvider>
  );
}
