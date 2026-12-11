"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/ui/brand-loader";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import { ArrowLeft, ArrowRight, CheckCircle2, ShieldCheck, AlertCircle } from "lucide-react";
import { readResponseError } from "@/lib/api";
import { toast } from "@/components/ui/toaster";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

interface ConsentView {
  id: string;
  status: string;
  retentionDays: number;
  vendor: string;
  organization: { name: string };
  candidate: { name: string; email: string; phone?: string };
  checks: Array<{ type: string }>;
}

type Step = "review" | "otp-sent" | "verified";

export default function BgvConsentPage() {
  const { token } = useParams<{ token: string }>();
  const shell = useOptionalWorkspaceShell();
  const backHref =
    shell?.userType === "company"
      ? "/bgv"
      : shell?.userType === "recruiter"
        ? "/recruiter/applications"
        : "/candidate/applications";
  const dashboardHref =
    shell?.userType === "company"
      ? "/dashboard"
      : shell?.userType === "recruiter"
        ? "/recruiter/dashboard"
        : "/candidate/dashboard";
  const backLabel =
    shell?.userType === "company"
      ? "Back to Background Checks"
      : "Back to Applications & Referrals";
  const [data, setData] = useState<ConsentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("review");
  const [otp, setOtp] = useState("");
  const [signedName, setSignedName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [otpChannel, setOtpChannel] = useState<string>("email");

  useEffect(() => {
    fetch(`${API_BASE}/api/v2/public/bgv/consent/${token}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(await readResponseError(r, "Consent record not found or has expired"));
        return r.json();
      })
      .then((j) => {
        setData(j);
        if (j.status !== "CONSENT_PENDING") setStep("verified");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Error"));
  }, [token]);

  async function sendOtp() {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/v2/public/bgv/consent/${token}/start`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Failed to send OTP"));
      const body = await res.json().catch(() => null);
      setOtpChannel(body?.channel || "email");
      setStep("otp-sent");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    if (otp.length < 4 || signedName.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/v2/public/bgv/consent/${token}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp, signedName }),
      });
      if (!res.ok) {
        throw new Error(await readResponseError(res, "OTP verification failed"));
      }
      setStep("verified");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className={shell ? "mx-auto max-w-md py-12" : "flex flex-1 items-center justify-center px-4 py-12"}>
        <Card className="w-full max-w-md">
          <CardContent className="p-8 text-center">
            <AlertCircle className="mx-auto mb-4 h-12 w-12 text-red-500" />
            <p className="text-lg font-medium text-slate-900 dark:text-slate-100">{error}</p>
            {shell && (
              <Link
                href={backHref}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLabel}
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }
  if (!data) {
    return <BrandLoader message="Loading verification request..." />;
  }

  if (step === "verified") {
    return (
      <div className={shell ? "mx-auto max-w-2xl space-y-6 pb-8" : "mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12 space-y-6"}>
        {shell && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Link>
        )}

        <Card>
          <CardContent className="p-8 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/60">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <Badge
              variant="outline"
              className="mb-3 border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            >
              DPDP Act 2023 · Consent Active
            </Badge>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Consent recorded</h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Thank you, {data.candidate.name}. {data.organization.name}&apos;s background verification will start
              shortly. You will be notified when it completes.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {shell ? (
                <>
                  <Link href={backHref}>
                    <Button size="sm">
                      <ArrowLeft className="h-3.5 w-3.5" />
                      {backLabel}
                    </Button>
                  </Link>
                  <Link href={dashboardHref}>
                    <Button variant="outline" size="sm">
                      Go to Dashboard
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </>
              ) : (
                <Link href="/candidate/dashboard">
                  <Button size="sm">
                    Open Candidate Portal
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Verification scope</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
              {data.checks.map((c) => (
                <li key={c.type} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  {humanise(c.type)}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Verification partner: <strong>{data.vendor}</strong> &middot; Data retained for{" "}
              <strong>{data.retentionDays} days</strong> after completion.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={shell ? "mx-auto max-w-2xl space-y-4 pb-8" : "mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12 space-y-4"}>
      <div>
        {shell && (
          <Link
            href={backHref}
            className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-emerald-700 dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Link>
        )}
        <header className="mb-2">
          <Badge
            variant="outline"
            className="mb-2 border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
          >
            DPDP Act 2023 compliant
          </Badge>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
            <ShieldCheck className="h-7 w-7 text-emerald-600 dark:text-emerald-400" /> Background verification consent
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {data.organization.name} would like your consent to verify the information you provided.
          </p>
        </header>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What we will verify</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
            {data.checks.map((c) => (
              <li key={c.type} className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> {humanise(c.type)}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            Verification is performed by <strong>{data.vendor}</strong>. Data is retained for{" "}
            <strong>{data.retentionDays} days</strong> after completion. You may withdraw consent at any time and
            request deletion of your data.
          </p>
        </CardContent>
      </Card>

      {step === "review" && (
        <Card>
          <CardContent className="space-y-4 p-6">
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-emerald-700"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>
                I, {data.candidate.name}, give my informed consent to {data.organization.name} to perform the
                background checks listed above. I confirm the information I provided is accurate.
              </span>
            </label>
            <Button onClick={sendOtp} disabled={!agreed || busy}>
              Continue — send OTP to {data.candidate.email}
            </Button>
          </CardContent>
        </Card>
      )}

      {step === "otp-sent" && (
        <Card>
          <CardContent className="space-y-3 p-6">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Enter the 6-digit OTP sent to{" "}
              <strong>{otpChannel === "console-dev" ? "the server console" : data.candidate.email}</strong>. Then
              type your full name as a digital signature.
            </p>
            <Input
              placeholder="6-digit OTP"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <Input
              placeholder="Type your full name"
              value={signedName}
              onChange={(e) => setSignedName(e.target.value)}
            />
            <div className="flex gap-2">
              <Button onClick={verifyOtp} disabled={busy || otp.length < 4 || signedName.trim().length < 2}>
                Submit consent
              </Button>
              <Button variant="outline" onClick={sendOtp} disabled={busy}>
                Resend OTP
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function humanise(type: string): string {
  return type
    .toLowerCase()
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}
