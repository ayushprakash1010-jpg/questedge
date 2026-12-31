"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { BrandLoader } from "@/components/ui/brand-loader";
import { toast } from "@/components/ui/toaster";
import { useOptionalWorkspaceShell } from "@/components/workspace-shell-context";
import { readResponseError } from "@/lib/api";
import { ArrowLeft, CheckCircle2, Eye, FileText, XCircle, MessageSquare } from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

interface OfferView {
  id: string;
  status: string;
  expiresAt: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  customBody?: string | null;
  organization: { name: string };
  compensation: {
    fixedAnnual: string;
    variableAnnual: string;
    joiningBonus: string;
    retentionBonus: string;
    currency: string;
  } | null;
  application: {
    candidate: { name: string; email: string };
    hiringPlan: { designation: string; department: string };
  };
  signatureRequest: { status: string; sentAt: string | null; signedAt: string | null } | null;
}

type Action = "idle" | "accepting" | "declining" | "negotiating";

export default function PublicOfferPage() {
  return (
    <Suspense fallback={<BrandLoader message="Loading offer letter..." />}>
      <PublicOfferContent />
    </Suspense>
  );
}

function PublicOfferContent() {
  const { token } = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "1";
  const shell = useOptionalWorkspaceShell();
  const backHref =
    shell?.userType === "company"
      ? "/offers"
      : shell?.userType === "recruiter"
        ? "/recruiter/applications"
        : "/candidate/applications";
  const backLabel =
    shell?.userType === "company" ? "Back to Offers" : "Back to Applications & Referrals";
  const [offer, setOffer] = useState<OfferView | null>(null);
  const [hasLetter, setHasLetter] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<Action>("idle");
  const [signerName, setSignerName] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [negotiateMsg, setNegotiateMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/v2/public/offers/${token}`);
        if (!res.ok) throw new Error("Offer not found or has expired");
        const data: OfferView = await res.json();
        if (cancelled) return;
        setOffer(data);
        if (!isPreview) {
          await fetch(`${API_BASE}/api/v2/public/offers/${token}/viewed`, { method: "POST" });
        }
        const docRes = await fetch(`${API_BASE}/api/v2/public/offers/${token}/document`);
        if (docRes.ok) {
          const d = await docRes.json();
          setHasLetter(Boolean(d.url));
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load offer");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, isPreview]);

  async function requestCode() {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/v2/public/offers/${token}/accept-code`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Couldn't send the code"));
      const data = await res.json();
      setCodeSentTo(data.sentTo);
      setCode("");
      toast.success(`Code sent to ${data.sentTo}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send the code");
    } finally {
      setBusy(false);
    }
  }

  async function submitAccept() {
    if (signerName.trim().length < 2 || !agreedToTerms || code.length !== 6) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/v2/public/offers/${token}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signerName: signerName.trim(),
          agreedToTerms: true,
          code,
        }),
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Failed to accept offer"));
      const data = await res.json();
      setOffer((prev) => (prev ? { ...prev, status: data.status, acceptedAt: data.acceptedAt } : prev));
      setAction("idle");
      toast.success("Offer accepted and signed!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error accepting offer");
    } finally {
      setBusy(false);
    }
  }

  async function submitDecline() {
    if (declineReason.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/v2/public/offers/${token}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: declineReason }),
      });
      if (!res.ok) throw new Error("Failed to record decline");
      const data = await res.json();
      setOffer((prev) => (prev ? { ...prev, status: data.status, declinedAt: data.declinedAt } : prev));
      setAction("idle");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function submitNegotiate() {
    if (negotiateMsg.trim().length < 5) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/v2/public/offers/${token}/negotiate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: negotiateMsg }),
      });
      if (!res.ok) throw new Error("Failed to send counter-proposal");
      setNegotiateMsg("");
      setAction("idle");
      toast.success("Your counter has been sent to the HR team.");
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
            <XCircle className="mx-auto mb-4 h-12 w-12 text-red-500" />
            <p className="text-lg font-medium">{error}</p>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">If you believe this is wrong, contact your hiring manager.</p>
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

  if (!offer) {
    return <BrandLoader message="Loading offer letter..." />;
  }

  const accepted = offer.status === "ACCEPTED";
  const declined = offer.status === "DECLINED";
  const closed = accepted || declined || offer.status === "REVOKED" || offer.status === "EXPIRED";
  const comp = offer.compensation;
  const statusBadgeClass = accepted
    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
    : declined || offer.status === "REVOKED" || offer.status === "EXPIRED"
      ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
      : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300";

  return (
    <div className={shell ? "mx-auto max-w-4xl space-y-6 pb-8" : "mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12 space-y-6"}>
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
        {isPreview && (
          <div className="mb-6 flex items-center gap-3 rounded-xl border border-forest-200 dark:border-emerald-800 bg-forest-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-forest-900 dark:text-emerald-300">
            <Eye className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <div>
              <span className="font-semibold">HR Preview Mode (Read Only):</span>{" "}
              View tracking and candidate signature/response actions are disabled. Use{" "}
              <span className="font-medium">Resend to candidate</span> on the offer page to email the live link.
            </div>
          </div>
        )}
        <header>
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Offer of employment
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">{offer.organization.name}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            For {offer.application.candidate.name} — {offer.application.hiringPlan.designation},{" "}
            {offer.application.hiringPlan.department}
          </p>
        </header>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>Compensation summary</span>
            <Badge variant="outline" className={statusBadgeClass}>{offer.status}</Badge>
          </CardTitle>
        </CardHeader>
          <CardContent>
            {comp ? (
              <div className="grid sm:grid-cols-2 gap-4">
                <CompRow label="Fixed (annual)" value={`${comp.currency} ${formatINR(comp.fixedAnnual)}`} />
                {Number(comp.variableAnnual) > 0 && (
                  <CompRow label="Variable (annual)" value={`${comp.currency} ${formatINR(comp.variableAnnual)}`} />
                )}
                {Number(comp.joiningBonus) > 0 && (
                  <CompRow label="Joining bonus" value={`${comp.currency} ${formatINR(comp.joiningBonus)}`} />
                )}
                {Number(comp.retentionBonus) > 0 && (
                  <CompRow label="Retention bonus" value={`${comp.currency} ${formatINR(comp.retentionBonus)}`} />
                )}
                <CompRow
                  label={
                    Number(comp.joiningBonus) > 0 || Number(comp.retentionBonus) > 0
                      ? "Total compensation"
                      : "Total annual CTC"
                  }
                  value={`${comp.currency} ${formatINR(
                    String(
                      Number(comp.fixedAnnual || 0) +
                        Number(comp.variableAnnual || 0) +
                        Number(comp.joiningBonus || 0) +
                        Number(comp.retentionBonus || 0)
                    )
                  )}`}
                />
              </div>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">Compensation details will be shared in the formal letter.</p>
            )}
          </CardContent>
        </Card>

        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Offer letter
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {offer.customBody && (
              <div className="space-y-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {offer.customBody
                  .split(/\n{2,}/)
                  .map((p) => p.trim())
                  .filter(Boolean)
                  .map((p, idx) => (
                    <p key={idx} className="whitespace-pre-line">
                      {p}
                    </p>
                  ))}
              </div>
            )}
            {hasLetter ? (
              <a
                className="text-emerald-700 dark:text-emerald-400 underline"
                href={`${API_BASE}/api/v2/public/offers/${token}/document/open`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View the full offer letter
              </a>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">The formal letter will be available shortly.</p>
            )}
          </CardContent>
        </Card>

        {!closed && isPreview && (
          <Card className="border-slate-200 dark:border-slate-800 bg-slate-100/70">
            <CardContent className="flex items-center gap-2.5 p-5 text-sm text-slate-600 dark:text-slate-400">
              <Eye className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>
                Candidate response actions (<strong>Accept &amp; e-sign</strong>,{" "}
                <strong>Negotiate</strong>, <strong>Decline</strong>) are disabled in HR Preview Mode.
              </span>
            </CardContent>
          </Card>
        )}

        {!closed && !isPreview && (
          <Card>
            <CardHeader>
              <CardTitle>Your decision</CardTitle>
            </CardHeader>
            <CardContent>
              {action === "idle" && (
                <div className="flex flex-wrap gap-3">
                  <Button onClick={() => setAction("accepting")} className="bg-emerald-600 hover:bg-emerald-700">
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    Accept &amp; e-sign
                  </Button>
                  <Button variant="outline" onClick={() => setAction("negotiating")}>
                    <MessageSquare className="w-4 h-4 mr-2" />
                    Negotiate
                  </Button>
                  <Button variant="outline" onClick={() => setAction("declining")}>
                    <XCircle className="w-4 h-4 mr-2" />
                    Decline
                  </Button>
                </div>
              )}
              {action === "accepting" && (
                <div className="space-y-4">
                  {offer.signatureRequest ? (
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      To accept, sign the letter electronically via the signature invitation sent to{" "}
                      <strong>{offer.application.candidate.email}</strong> (status:{" "}
                      <span className="font-medium">{offer.signatureRequest.status}</span>). Once signed, this offer is binding.
                    </p>
                  ) : offer.status === "SENT" || offer.status === "VIEWED" ? (
                    <div className="space-y-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 p-4">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        Electronic Signature &amp; Offer Acceptance
                      </p>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Type Full Legal Name *
                        </label>
                        <Input
                          placeholder={offer.application.candidate.name}
                          value={signerName}
                          onChange={(e) => setSignerName(e.target.value)}
                        />
                      </div>
                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 accent-emerald-700"
                          checked={agreedToTerms}
                          onChange={(e) => setAgreedToTerms(e.target.checked)}
                        />
                        <span>
                          I confirm that I have reviewed the compensation and terms and electronically sign to accept this offer of employment.
                        </span>
                      </label>
                      {codeSentTo && (
                        <div>
                          <label
                            htmlFor="offer-code"
                            className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
                          >
                            Confirmation code *
                          </label>
                          <Input
                            id="offer-code"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            placeholder="6-digit code"
                            className="max-w-[12rem] tracking-widest tabular-nums"
                            value={code}
                            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          />
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            We emailed a code to {codeSentTo}. It works for 10 minutes.{" "}
                            <button
                              type="button"
                              onClick={requestCode}
                              disabled={busy}
                              className="font-medium text-emerald-700 underline disabled:opacity-50 dark:text-emerald-400"
                            >
                              Send a new code
                            </button>
                          </p>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {codeSentTo ? (
                          <Button
                            onClick={submitAccept}
                            disabled={
                              busy ||
                              signerName.trim().length < 2 ||
                              !agreedToTerms ||
                              code.length !== 6
                            }
                            className="bg-emerald-600 hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                            {busy ? "Please wait..." : "Confirm & Accept Offer"}
                          </Button>
                        ) : (
                          <Button
                            onClick={requestCode}
                            disabled={busy || signerName.trim().length < 2 || !agreedToTerms}
                            className="bg-emerald-600 hover:bg-emerald-700"
                          >
                            {busy ? "Sending..." : "Email me a confirmation code"}
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          onClick={() => setAction("idle")}
                          disabled={busy}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-amber-700 dark:text-amber-400">
                        This offer has not been dispatched to the candidate yet. Please click <strong>Send Offer</strong> on the offer page first.
                      </p>
                      <Button variant="outline" onClick={() => setAction("idle")}>Back</Button>
                    </>
                  )}
                  {offer.signatureRequest && (
                    <Button variant="outline" onClick={() => setAction("idle")}>Back</Button>
                  )}
                </div>
              )}
              {action === "declining" && (
                <div className="space-y-3">
                  <Textarea
                    placeholder="Please share a brief reason for declining (the team values your feedback)…"
                    value={declineReason}
                    onChange={(e) => setDeclineReason(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button onClick={submitDecline} disabled={busy || declineReason.trim().length < 2}>
                      Submit decline
                    </Button>
                    <Button variant="outline" onClick={() => setAction("idle")} disabled={busy}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
              {action === "negotiating" && (
                <div className="space-y-3">
                  <Textarea
                    placeholder="Share what you'd like to discuss — comp, role, joining date…"
                    value={negotiateMsg}
                    onChange={(e) => setNegotiateMsg(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button onClick={submitNegotiate} disabled={busy || negotiateMsg.trim().length < 5}>
                      Send to HR
                    </Button>
                    <Button variant="outline" onClick={() => setAction("idle")} disabled={busy}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {closed && (
          <Card>
            <CardContent className="p-6 text-center text-slate-700 dark:text-slate-300">
              {accepted && "You've accepted this offer. Welcome aboard! Onboarding details will follow."}
              {declined && "You've declined this offer. We appreciate your time."}
              {offer.status === "EXPIRED" && "This offer has expired."}
              {offer.status === "REVOKED" && "This offer has been withdrawn. Please contact your talent scout."}
            </CardContent>
          </Card>
        )}
    </div>
  );
}

function CompRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-2 text-sm">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="font-medium text-slate-900 dark:text-slate-100">{value}</span>
    </div>
  );
}

function formatINR(value: string) {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return n.toLocaleString("en-IN");
}
