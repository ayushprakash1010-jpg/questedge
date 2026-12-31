"use client";

import { startTransition, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendRequest } from "@/lib/request";

/** Shown when the server did not answer in time. Opens the role by itself once it does. */
export default function JobLoadError({ reset }: { reset: () => void }) {
  const router = useRouter();
  const { slug } = useParams<{ slug: string }>();
  const [isWaiting, setIsWaiting] = useState(true);

  const waitForServer = useCallback(
    async (signal?: AbortSignal) => {
      setIsWaiting(true);
      try {
        await sendRequest(
          `/api/public/jobs/${encodeURIComponent(slug)}`,
          { cache: "no-store", signal },
          async (res) => {
            // "Not found" is an answer too, and the page has a message for it.
            if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
          },
          { shouldRetry: (res) => res.status >= 500 },
        );
        startTransition(() => {
          router.refresh();
          reset();
        });
      } catch {
        if (!signal?.aborted) setIsWaiting(false);
      }
    },
    [slug, router, reset],
  );

  useEffect(() => {
    const controller = new AbortController();
    void waitForServer(controller.signal);
    return () => controller.abort();
    // Once per visit. The button covers later tries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <div role="status" className="space-y-3">
        {isWaiting && <Loader2 className="mx-auto h-7 w-7 animate-spin text-emerald-700" />}
        <h1 className="text-xl font-semibold text-slate-900">
          {isWaiting ? "This role is taking a little longer to load" : "We could not load this role"}
        </h1>
        <p className="text-sm text-slate-600">
          {isWaiting
            ? "Our server is starting up. The role will open here by itself, usually within a minute."
            : "The role is probably still open. Please try again in a moment."}
        </p>
      </div>
      {!isWaiting && <Button onClick={() => void waitForServer()}>Try again</Button>}
      <Link href="/jobs" className="text-sm font-medium text-emerald-800 underline underline-offset-4">
        See all open roles
      </Link>
    </div>
  );
}
