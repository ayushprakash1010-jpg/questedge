import { useEffect, useRef } from "react";

/** Same as the analytics API's cache lifetime: polling faster only returns the same data. */
export const AUTO_REFRESH_INTERVAL_MS = 60_000;

/**
 * useAutoRefresh – polls a callback while the tab is visible.
 * Stops when the component unmounts, `enabled` is false or the tab is hidden, and
 * refreshes once when the tab is visible again. The wait starts when the previous
 * call finishes, so calls never overlap.
 *
 * @param callback  The async function to call on each tick.
 * @param interval  Wait between calls in milliseconds (default 60 000).
 * @param enabled   Set to false to pause (default true).
 */
export function useAutoRefresh(
  callback: () => void | Promise<void>,
  interval = AUTO_REFRESH_INTERVAL_MS,
  enabled = true,
) {
  const savedCallback = useRef(callback);
  const inFlight = useRef(false);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      clearTimeout(timer);
      if (active && document.visibilityState === "visible") {
        timer = setTimeout(run, interval);
      }
    };

    const run = async () => {
      if (!inFlight.current) {
        inFlight.current = true;
        try {
          await savedCallback.current();
        } catch {
          // The callback reports its own errors; one failure must not stop polling.
        } finally {
          inFlight.current = false;
        }
      }
      schedule();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void run();
      else clearTimeout(timer);
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [interval, enabled]);
}
