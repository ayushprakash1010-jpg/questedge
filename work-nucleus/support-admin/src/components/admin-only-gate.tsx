"use client";

import Link from "next/link";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { useProfile } from "@/hooks/use-profile";
import { getEffectiveSupportRole, isSupportAdminProfile } from "@/lib/support-role";

export function AdminOnlyGate({ children }: { children: React.ReactNode }) {
  const { profile, isLoading } = useProfile();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!isSupportAdminProfile(profile)) {
    const currentSupportRole = getEffectiveSupportRole(profile);
    return (
      <div className="mx-auto max-w-md py-16">
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold">Support Admin Privileges Required</h1>
          <p className="text-sm text-muted-foreground">
            Your current role (<span className="font-mono">{currentSupportRole || profile?.role || "SUPPORT_REP"}</span>) has read/ticket support access. This section requires <span className="font-mono font-semibold">SUPPORT_ADMIN</span>.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium hover:bg-accent transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Overview
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
