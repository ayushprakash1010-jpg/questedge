"use client";

import { Toaster as SonnerToaster } from "sonner";

/** Short messages in the corner. Mounted once, in the root layout; call `toast` from `sonner`. */
export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: "rounded-xl border bg-card p-3.5 text-sm text-foreground shadow-lg",
          success: "[&>[data-icon]]:text-emerald-600",
          error: "[&>[data-icon]]:text-red-600",
        },
      }}
    />
  );
}
