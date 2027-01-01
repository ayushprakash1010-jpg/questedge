"use client";

import * as React from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { cn } from "@/lib/utils";

/** Every dialog needs a name that screen readers can announce. */
type DialogName = { "aria-label": string } | { "aria-labelledby": string };

export type DialogProps = DialogName & {
  /** Called on Escape. Leave it out while saving, or when one of the buttons must be chosen. */
  onClose?: () => void;
  /** Also close on a click outside the panel. Leave it off when typed text would be lost. */
  closeOnBackdrop?: boolean;
  /** `alertdialog` is for a warning or question that needs an answer before going on. */
  role?: "dialog" | "alertdialog";
  "aria-describedby"?: string;
  /** Styles for the backdrop, which fills the screen and places the panel. */
  className?: string;
  /** The visible panel. */
  children: React.ReactNode;
};

/**
 * The shared modal dialog. Render it only while it is open. Focus moves in and stays in, Escape
 * closes it, and focus goes back to the button that opened it. Focus starts on the element with
 * `autoFocus` or `data-autofocus`, otherwise on the first one.
 */
export function Dialog({
  onClose,
  closeOnBackdrop = false,
  role = "dialog",
  className,
  children,
  ...names
}: DialogProps) {
  const dialogRef = useFocusTrap<HTMLDivElement>({ isOpen: true, onClose });
  const pressedBackdrop = React.useRef(false);

  return (
    <div
      ref={dialogRef}
      role={role}
      aria-modal="true"
      tabIndex={-1}
      onMouseDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // The press must start outside too: selecting text may end there
        const isBackdropClick = pressedBackdrop.current && event.target === event.currentTarget;
        if (closeOnBackdrop && isBackdropClick) onClose?.();
      }}
      className={cn(
        // m-0: a parent's space-y-* margin would leave a strip of the page uncovered
        "fixed inset-0 z-50 m-0 flex items-center justify-center bg-slate-900/40 p-4 outline-none backdrop-blur-sm",
        className
      )}
      {...names}
    >
      {children}
    </div>
  );
}
