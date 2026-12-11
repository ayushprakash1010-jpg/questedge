"use client";

import Link from "next/link";
import { ArrowRight, ClipboardCheck, FileText, ShieldCheck } from "lucide-react";

export interface CandidateJoiningSummary {
  id: string;
  status: string;
  candidateToken: string;
  joinDate?: string | null;
}

export interface CandidateBgvSummary {
  id: string;
  status: string;
  vendor?: string;
  consentToken: string;
  consentedAt?: string | null;
  retentionDays?: number;
}

export interface CandidateOfferSummary {
  id: string;
  status: string;
  candidateToken: string | null;
  expiresAt?: string | null;
  acceptedAt?: string | null;
  joining?: CandidateJoiningSummary | null;
  bgv?: CandidateBgvSummary | null;
}

/**
 * Renders candidate action buttons for released offers, onboarding checklists, and BGV consent.
 */
export function CandidateOfferActions({
  offer,
}: {
  offer?: CandidateOfferSummary | null;
}) {
  if (!offer?.candidateToken && !offer?.joining?.candidateToken && !offer?.bgv?.consentToken) {
    return null;
  }

  const isOfferPending = offer?.status === "SENT" || offer?.status === "VIEWED";
  const isJoiningPending =
    offer?.joining?.status === "PENDING" || offer?.joining?.status === "IN_PROGRESS";
  const isBgvPendingConsent = offer?.bgv?.status === "CONSENT_PENDING";

  return (
    <>
      {offer?.bgv?.consentToken && (
        <Link
          href={`/bgv/consent/${offer.bgv.consentToken}`}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            isBgvPendingConsent
              ? "bg-teal-700 hover:bg-teal-800 text-white"
              : "border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50"
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {isBgvPendingConsent ? "Give BGV Consent" : "View BGV Status"}
          <ArrowRight className="h-3 w-3" />
        </Link>
      )}
      {offer?.joining?.candidateToken && (
        <Link
          href={`/joining/${offer.joining.candidateToken}`}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            isJoiningPending
              ? "bg-forest-900 hover:bg-emerald-900 text-white"
              : "border border-forest-200 dark:border-emerald-800 bg-forest-50 dark:bg-emerald-950/40 text-forest-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          }`}
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          {isJoiningPending ? "Upload Joining Documents" : "View Joining Checklist"}
          <ArrowRight className="h-3 w-3" />
        </Link>
      )}
      {offer?.candidateToken && (
        <Link
          href={`/offer/${offer.candidateToken}`}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            isOfferPending
              ? "bg-emerald-700 hover:bg-emerald-800 text-white"
              : "border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          {isOfferPending
            ? "Review & Sign Offer"
            : offer.status === "ACCEPTED"
            ? "View Accepted Offer"
            : "View Offer"}
          <ArrowRight className="h-3 w-3" />
        </Link>
      )}
    </>
  );
}
