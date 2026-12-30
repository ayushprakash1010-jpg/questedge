"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  Share2,
  Copy,
  Check,
  X,
  Mail,
  MessageCircle,
  ExternalLink,
  AlertCircle,
  Lock,
  Sparkles,
  QrCode,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  formatMandateRewardLabel,
  getMandateShareUrl,
} from "@/lib/marketplace-api";
import {
  formatRequiredExperience,
  getMandateDeadlineState,
  joinDistinct,
  resolveMandateDisplayCompany,
} from "@/lib/mandate-utils";
import {
  buildUtmShareUrl,
  trackAnalyticsEvent,
  type ShareChannel,
} from "@/lib/analytics-events";
import { cn } from "@/lib/utils";

export interface ShareableMandateInfo {
  id: string;
  publicSlug?: string | null;
  title: string;
  department?: string | null;
  location?: string | null;
  workModel?: string | null;
  requiredExperience?: string | null;
  mandatorySkills?: string[];
  referralRewardAmount?: number | string | null;
  referralRewardType?: string | null;
  currency?: string | null;
  status?: string;
  participationType?: string;
  acceptsDirectApply?: boolean;
  acceptsReferrals?: boolean;
  applicationDeadline?: string | null;
  organization?: { name?: string | null; isConfidential?: boolean | null } | string | null;
  clientCompany?: { name?: string | null } | null;
  clientCompanyId?: string | null;
  hideClientIdentity?: boolean | null;
  displayCompanyName?: string | null;
}

interface ShareMandateButtonProps {
  mandate: ShareableMandateInfo;
  variant?: "icon" | "outline" | "subtle";
  label?: string;
  className?: string;
  onStopPropagation?: boolean;
  shareContext?: "company" | "recruiter" | "candidate" | "public";
}

export function ShareMandateButton({
  mandate,
  variant = "outline",
  label = "Share",
  className,
  onStopPropagation = true,
  shareContext = "public",
}: ShareMandateButtonProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"share" | "qr">("share");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedLinkedinUrl, setCopiedLinkedinUrl] = useState(false);
  const [copiedPost, setCopiedPost] = useState(false);
  const [mounted, setMounted] = useState(false);
  const modalRef = useFocusTrap<HTMLDivElement>({
    isOpen: open,
    onClose: () => setOpen(false),
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setActiveTab("share");
    }
  }, [open]);

  const isInviteOnly = mandate.participationType === "INVITE_ONLY";
  const isDraft = mandate.status === "DRAFT";
  const { isDeadlinePassed } = getMandateDeadlineState(
    mandate.applicationDeadline,
  );
  const isInactiveStatus =
    Boolean(mandate.status && mandate.status !== "ACTIVE" && !isDraft) ||
    isDeadlinePassed;

  const orgName = resolveMandateDisplayCompany(mandate, "QuestEdge");
  const shareUrl = getMandateShareUrl(mandate);
  const shareSlug = mandate.publicSlug || mandate.id;
  const qrShareUrl = buildUtmShareUrl(shareUrl, "qr_download");

  useEffect(() => {
    if (!open || activeTab !== "qr") return;
    let cancelled = false;
    setQrError(false);

    QRCode.toDataURL(qrShareUrl, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0F172A",
        light: "#FFFFFF",
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeTab, qrShareUrl]);

  const trackShare = (channel: ShareChannel) => {
    trackAnalyticsEvent("mandate_shared", {
      mandateId: mandate.id,
      slug: shareSlug,
      title: mandate.title,
      organization: orgName,
      channel,
      status: mandate.status || "ACTIVE",
    });
  };

  const rewardLabel = formatMandateRewardLabel(
    mandate.referralRewardAmount,
    mandate.referralRewardType,
    mandate.currency,
  );

  const formattedExperience = formatRequiredExperience(mandate.requiredExperience);

  const metaLine = joinDistinct([mandate.location, mandate.workModel, formattedExperience]);

  const skillsLine =
    mandate.mandatorySkills && mandate.mandatorySkills.length > 0
      ? `Key skills: ${mandate.mandatorySkills.slice(0, 5).join(", ")}`
      : "";

  const ctaLine =
    shareContext === "candidate"
      ? mandate.acceptsDirectApply === false
        ? `Know a great fit for this team? View role details:`
        : `Check out this open role or apply directly:`
      : mandate.acceptsDirectApply === false
      ? `Refer a trusted candidate${rewardLabel ? ` (Bounty: ${rewardLabel})` : ""}:`
      : mandate.acceptsReferrals !== false && rewardLabel
      ? `Apply directly or refer someone great (Scout bounty: ${rewardLabel}):`
      : `View role details & apply directly:`;

  const buildAnnouncement = (targetUrl: string) =>
    [
      `We're hiring: ${mandate.title} at ${orgName}`,
      metaLine ? metaLine : null,
      skillsLine ? skillsLine : null,
      "",
      `${ctaLine}`,
      targetUrl,
    ]
      .filter((line) => line !== null)
      .join("\n");

  const postAnnouncement = buildAnnouncement(shareUrl);

  const handleTriggerClick = (e: React.MouseEvent) => {
    if (onStopPropagation) {
      e.stopPropagation();
    }
    if (isInviteOnly) {
      toast.info("Invite-only mandates are hidden from public sharing.");
      return;
    }
    setOpen(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      trackShare("copy_link");
      toast.success("Public job link copied!");
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      toast.error("Could not copy link");
    }
  };

  const handleCopyPost = async () => {
    try {
      await navigator.clipboard.writeText(postAnnouncement);
      setCopiedPost(true);
      trackShare("copy_post");
      toast.success("Post announcement copied!");
      setTimeout(() => setCopiedPost(false), 2000);
    } catch {
      toast.error("Could not copy post text");
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === "undefined" || !navigator.share) return;
    try {
      await navigator.share({
        title: `${mandate.title} — ${orgName}`,
        text: `${mandate.title} at ${orgName}${metaLine ? ` (${metaLine})` : ""}`,
        url: buildUtmShareUrl(shareUrl, "native_share"),
      });
      trackShare("native_share");
    } catch {
      // User dismissed native share sheet
    }
  };

  const canNativeShare =
    mounted &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function";

  const linkedinUrl = (() => {
    const base = buildUtmShareUrl(shareUrl, "linkedin");
    return base.includes("#") ? base : `${base}#apply-form`;
  })();
  const whatsappUrl = buildUtmShareUrl(shareUrl, "whatsapp");
  const xUrl = buildUtmShareUrl(shareUrl, "x");
  const emailUrl = buildUtmShareUrl(shareUrl, "email");

  const handleCopyLinkedinUrl = async () => {
    try {
      await navigator.clipboard.writeText(linkedinUrl);
      setCopiedLinkedinUrl(true);
      trackShare("linkedin");
      toast.success("LinkedIn Quick Apply link copied!");
      setTimeout(() => setCopiedLinkedinUrl(false), 2000);
    } catch {
      toast.error("Could not copy LinkedIn link");
    }
  };

  const linkedinHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(
    linkedinUrl,
  )}`;
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    buildAnnouncement(whatsappUrl),
  )}`;
  const xHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    `${mandate.title} at ${orgName}${metaLine ? ` (${metaLine})` : ""}`,
  )}&url=${encodeURIComponent(xUrl)}`;
  const emailHref = `mailto:?subject=${encodeURIComponent(
    `${mandate.title} opening at ${orgName}`,
  )}&body=${encodeURIComponent(buildAnnouncement(emailUrl))}`;

  const qrFileName = `questedge-${shareSlug.replace(/[^a-zA-Z0-9_-]/g, "-")}-qr.png`;

  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          onClick={handleTriggerClick}
          aria-label={`Share ${mandate.title}`}
          title={
            isInviteOnly
              ? "Invite-only mandates cannot be shared publicly"
              : isDraft
              ? "Publish mandate to activate share link"
              : "Share public job link"
          }
          className={cn(
            "inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors",
            isInviteOnly
              ? "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-300 cursor-not-allowed"
              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:border-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-800 dark:hover:text-emerald-300",
            className,
          )}
        >
          {isInviteOnly ? (
            <Lock className="h-3.5 w-3.5" />
          ) : (
            <Share2 className="h-3.5 w-3.5" />
          )}
        </button>
      ) : variant === "subtle" ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleTriggerClick}
          disabled={isInviteOnly}
          title={
            isInviteOnly
              ? "Invite-only mandates cannot be shared publicly"
              : "Share job posting"
          }
          className={cn("gap-1.5 text-slate-600 dark:text-slate-400 hover:text-emerald-800 dark:hover:text-emerald-300", className)}
        >
          <Share2 className="h-3.5 w-3.5" />
          {label}
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleTriggerClick}
          disabled={isInviteOnly}
          title={
            isInviteOnly
              ? "Invite-only mandates cannot be shared publicly"
              : "Share public job link"
          }
          className={cn("gap-1.5", className)}
        >
          {isInviteOnly ? (
            <Lock className="h-3.5 w-3.5" />
          ) : (
            <Share2 className="h-3.5 w-3.5" />
          )}
          {label}
        </Button>
      )}

      {mounted &&
        open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="share-mandate-dialog-title"
              className="relative w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 px-6 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    <Share2 className="h-3.5 w-3.5" />
                    Share Job Posting
                  </div>
                  <h3
                    id="share-mandate-dialog-title"
                    className="mt-1 truncate text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    {mandate.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {orgName}
                    {metaLine ? ` · ${metaLine}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close share modal"
                  className="rounded-lg p-1.5 text-slate-400 dark:text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-700 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-5 p-6">
                {/* Mode switcher */}
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab("share")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all",
                      activeTab === "share"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300",
                    )}
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Link &amp; Social
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("qr")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all",
                      activeTab === "qr"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300",
                    )}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    QR Code Poster
                  </button>
                </div>

                {isDraft && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      This mandate is currently a <strong>Draft</strong>. Publish it before sharing externally — draft links stay hidden to the public.
                    </span>
                  </div>
                )}

                {!isDraft && isInactiveStatus && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      This role is currently{" "}
                      <strong>
                        {isDeadlinePassed ? "past deadline" : mandate.status?.toLowerCase()}
                      </strong>
                      . External visitors opening this link will see a notice that applications are closed.
                    </span>
                  </div>
                )}

                {activeTab === "share" ? (
                  <>
                    {/* Link copy box */}
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Public Job Link
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300 focus:border-emerald-300 focus:outline-none"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleCopyUrl}
                          className={cn(
                            "shrink-0 gap-1.5",
                            copiedUrl
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                              : "bg-emerald-700 hover:bg-emerald-800 text-white",
                          )}
                        >
                          {copiedUrl ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy Link
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* LinkedIn external-apply URL shortcut */}
                    {mandate.acceptsDirectApply !== false && (
                      <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/50 bg-sky-50/70 dark:bg-sky-950/30 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                              LinkedIn Quick Apply Link (UTM + #apply-form)
                            </p>
                            <p className="mt-0.5 text-[11px] leading-snug text-sky-800/80 dark:text-sky-300/80">
                              Paste into LinkedIn&apos;s <strong>&ldquo;At an external website&rdquo;</strong> field so visitors land straight on the 3-field Quick Apply form.
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={handleCopyLinkedinUrl}
                            className="shrink-0 gap-1.5 border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/40"
                          >
                            {copiedLinkedinUrl ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Copy LinkedIn URL
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Social & Messaging shortcuts */}
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Share Via (UTM-tracked)
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <a
                          href={linkedinHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => trackShare("linkedin")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-[#0A66C2]"
                          >
                            <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77Z" />
                          </svg>
                          LinkedIn
                        </a>
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => trackShare("whatsapp")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          WhatsApp
                        </a>
                        <a
                          href={xHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => trackShare("x")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          X / Post
                        </a>
                        <a
                          href={emailHref}
                          onClick={() => trackShare("email")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors"
                        >
                          <Mail className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                          Email
                        </a>
                      </div>

                      {canNativeShare && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleNativeShare}
                          className="mt-2 w-full gap-1.5 text-xs"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          More Sharing Apps...
                        </Button>
                      )}
                    </div>

                    {/* Ready-to-paste announcement */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          <Sparkles className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          Ready-to-Post Blurb
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyPost}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300"
                        >
                          {copiedPost ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copied post!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy text + link
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 font-sans text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {postAnnouncement}
                      </pre>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-6 text-center">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-xs">
                      {qrError ? (
                        <div className="flex h-44 w-44 items-center justify-center text-xs text-red-600 dark:text-red-400">
                          Could not generate QR code.
                        </div>
                      ) : qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`QR code for ${mandate.title}`}
                          className="h-44 w-44 rounded-lg"
                        />
                      ) : (
                        <div className="flex h-44 w-44 items-center justify-center text-xs text-slate-400 dark:text-slate-500">
                          Generating QR...
                        </div>
                      )}
                    </div>

                    <p className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {mandate.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Scan with any phone camera to open &amp; apply (tagged{" "}
                      <code className="rounded bg-slate-200/70 dark:bg-slate-700 px-1 py-0.5 text-[11px]">
                        utm_source=qr_code
                      </code>
                      ).
                    </p>

                    {qrDataUrl && (
                      <a
                        href={qrDataUrl}
                        download={qrFileName}
                        onClick={() => {
                          trackShare("qr_download");
                          toast.success("QR code PNG downloaded!");
                        }}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download QR PNG
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
