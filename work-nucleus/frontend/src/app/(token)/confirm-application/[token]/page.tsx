"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowRight, CheckCircle2, Clock, Loader2, MailCheck } from "lucide-react";
import { BrandLoader } from "@/components/ui/brand-loader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { extractApiErrorMessage, getClientApiUrl } from "@/lib/api";

interface Confirmation {
  status: "PENDING" | "CONFIRMED" | "NOT_NEEDED";
  roleTitle: string;
  companyName: string;
  message: string;
}

type View =
  | { kind: "loading" }
  | { kind: "ready"; application: Confirmation }
  | { kind: "expired"; message: string }
  | { kind: "resent"; message: string }
  | { kind: "invalid"; message: string };

const TRY_AGAIN = "Something went wrong. Please check your connection and try again.";

/**
 * Opened from the email we send when someone applies without signing in and their email belongs to
 * an account. Opening the page changes nothing: some email apps open links by themselves.
 */
export default function ConfirmApplicationPage() {
  const { token } = useParams<{ token: string }>();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = useCallback(
    async (method: "GET" | "POST", action = "") => {
      const res = await fetch(
        `${getClientApiUrl()}/api/v1/mandates/public/applications/confirm/${encodeURIComponent(token)}${action}`,
        { method },
      );
      const body = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, body, message: extractApiErrorMessage(body, TRY_AGAIN) };
    },
    [token],
  );

  useEffect(() => {
    let cancelled = false;
    call("GET")
      .then(({ ok, status, body, message }) => {
        if (cancelled) return;
        if (ok) setView({ kind: "ready", application: body });
        else setView({ kind: status === 410 ? "expired" : "invalid", message });
      })
      .catch(() => !cancelled && setView({ kind: "invalid", message: TRY_AGAIN }));
    return () => {
      cancelled = true;
    };
  }, [call]);

  async function run(action: "" | "/resend") {
    setBusy(true);
    setError(null);
    try {
      const { ok, status, body, message } = await call("POST", action);
      if (ok && action) setView({ kind: "resent", message: body.message });
      else if (ok) setView({ kind: "ready", application: body });
      else if (status === 410) setView({ kind: "expired", message });
      else setError(message);
    } catch {
      setError(TRY_AGAIN);
    } finally {
      setBusy(false);
    }
  }

  if (view.kind === "loading") return <BrandLoader message="Loading your application..." />;

  const pending = view.kind === "ready" && view.application.status === "PENDING";
  const { Icon, title } = {
    ready: pending
      ? { Icon: MailCheck, title: "Confirm your application" }
      : { Icon: CheckCircle2, title: "You're all set" },
    expired: { Icon: Clock, title: "Get a new link" },
    resent: { Icon: MailCheck, title: "Check your inbox" },
    invalid: { Icon: AlertCircle, title: "Link unavailable" },
  }[view.kind];

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardContent className="p-8 text-center">
          <Icon
            className={`mx-auto mb-4 h-12 w-12 ${
              view.kind === "invalid" || view.kind === "expired"
                ? "text-amber-600 dark:text-amber-400"
                : "text-emerald-600 dark:text-emerald-400"
            }`}
          />
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{title}</h1>
          {view.kind === "ready" && (
            <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              {view.application.roleTitle} at {view.application.companyName}
            </p>
          )}
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {view.kind === "ready" ? view.application.message : view.message}
          </p>
          {pending && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Didn&apos;t send it? Close this page, and nothing will be added to your account.
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}

          {(pending || view.kind === "expired") && (
            <Button className="mt-6" onClick={() => run(pending ? "" : "/resend")} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {pending ? "Yes, I sent this application" : "Email me a new link"}
            </Button>
          )}
          {view.kind === "ready" && !pending && (
            <Link href="/candidate/applications" className="mt-6 inline-block">
              <Button>
                View my applications <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
