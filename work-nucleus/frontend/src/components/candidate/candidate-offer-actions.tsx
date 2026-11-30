"use client";

import Link from "next/link";
import { ArrowRight, ClipboardCheck, FileText } from "lucide-react";

export interface CandidateJoiningSummary {
  id: string;
  status: string;
  candidateToken: string;
  joinDate?: string | null;
}

export interface CandidateOfferSummary {
  id: string;
  status: string;
  candidateToken: string | null;
  expiresAt?: string | null;
  acceptedAt?: string | null;
  joining?: CandidateJoiningSummary | null;
}

/**
 * Renders candidate action buttons for released offers and post-acceptance onboarding checklists.
 */
export function CandidateOfferActions({
  offer,
}: {
  offer?: CandidateOfferSummary | null;
}) {
  if (!offer?.candidateToken && !offer?.joining?.candidateToken) {
    return null;
  }

  const isOfferPending = offer?.status === "SENT" || offer?.status === "VIEWED";
  const isJoiningPending =
    offer?.joining?.status === "PENDING" || offer?.joining?.status === "IN_PROGRESS";

  return (
    <>
      {offer?.joining?.candidateToken && (
        <Link
          href={`/joining/${offer.joining.candidateToken}`}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            isJoiningPending
              ? "bg-indigo-600 hover:bg-indigo-700 text-white"
              : "border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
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
              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
              : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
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
