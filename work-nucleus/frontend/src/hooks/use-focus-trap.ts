import { useEffect, useRef } from "react";

interface UseFocusTrapOptions {
  isOpen: boolean;
  onClose?: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  lockScroll?: boolean;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "button:not([disabled])",
  "iframe",
  "object",
  "embed",
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable]",
].join(", ");

/** Open dialogs, the newest last. Only that one answers the keyboard. */
const openDialogs: object[] = [];

let scrollLocks = 0;
let unlockScroll = () => {};

/** Stops the page behind from scrolling until every open dialog has closed. */
function lockBodyScroll() {
  scrollLocks += 1;
  if (scrollLocks === 1) {
    const { style } = document.body;
    const { overflow, paddingRight } = style;
    // Hiding the scrollbar would otherwise move the page sideways
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    style.overflow = "hidden";
    if (scrollbarWidth > 0) style.paddingRight = `${scrollbarWidth}px`;
    unlockScroll = () => {
      style.overflow = overflow;
      style.paddingRight = paddingRight;
    };
  }
  return () => {
    scrollLocks -= 1;
    if (scrollLocks === 0) unlockScroll();
  };
}

/**
 * Keeps the keyboard inside an open dialog: Tab and Shift+Tab go round, Escape calls `onClose`,
 * and focus returns to where it was on close. Most dialogs should use `Dialog` instead.
 */
export function useFocusTrap<T extends HTMLElement = HTMLDivElement>({
  isOpen,
  onClose,
  initialFocusRef,
  lockScroll = true,
}: UseFocusTrapOptions) {
  const containerRef = useRef<T | null>(null);

  // Kept in a ref so that a new function on each render does not restart the trap, which would
  // pull focus out of the field someone is typing in
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // A field with autoFocus takes focus before the effect below runs, so note the opener here
  const openerRef = useRef<Element | null>(null);
  const wasOpenRef = useRef(false);
  if (isOpen && !wasOpenRef.current && typeof document !== "undefined") {
    openerRef.current = document.activeElement;
  }
  wasOpenRef.current = isOpen;

  useEffect(() => {
    if (!isOpen) return;

    const container = containerRef.current;
    const dialog = {};
    openDialogs.push(dialog);

    const focusedNow = document.activeElement;
    const returnFocusTo = container?.contains(focusedNow) ? openerRef.current : focusedNow;
    const unlock = lockScroll ? lockBodyScroll() : undefined;

    const getFocusable = () =>
      Array.from(container?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter(
        (element) => element.getClientRects().length > 0, // only visible elements
      );

    const frameId = requestAnimationFrame(() => {
      if (container?.contains(document.activeElement)) return;
      const target =
        initialFocusRef?.current ??
        container?.querySelector<HTMLElement>("[data-autofocus]") ??
        getFocusable()[0] ??
        container;
      target?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      // Already used by something inside, such as an open list of suggestions
      if (event.defaultPrevented || event.isComposing) return;

      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }

      // A hidden dialog, such as the mobile menu on a widened window, must not hold the keyboard
      if (event.key !== "Tab" || !container || container.getClientRects().length === 0) return;

      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const isOutside = active === container || !container.contains(active);

      if (event.shiftKey && (active === first || isOutside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || isOutside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener("keydown", handleKeyDown);
      openDialogs.splice(openDialogs.indexOf(dialog), 1);
      unlock?.();
      if (returnFocusTo instanceof HTMLElement) returnFocusTo.focus();
    };
  }, [isOpen, initialFocusRef, lockScroll]);

  return containerRef;
}
