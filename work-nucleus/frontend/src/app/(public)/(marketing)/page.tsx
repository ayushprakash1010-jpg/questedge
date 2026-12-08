import type { Metadata } from "next";
import { Clock, ShieldCheck } from "lucide-react";
import { CandidateHero } from "@/components/landing/candidate/candidate-hero";
import { SyncedSourcesStrip } from "@/components/landing/candidate/synced-sources-strip";
import { FeaturedOpportunities } from "@/components/landing/candidate/featured-opportunities";
import { DarkFeatureBand } from "@/components/landing/shared/dark-feature-band";
import { TimelineStatusCard, type TimelineStage } from "@/components/landing/shared/timeline-card";
import { getPublicMandatesPreview } from "@/components/landing/shared/public-mandates";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Find Trusted Roles & Consent-First Referrals",
  description:
    "Search open company roles, approve every scout referral before your profile is shared, and track interviews to offer.",
};

const CANDIDATE_PIPELINE_STAGES: TimelineStage[] = [
  {
    title: "You approved the referral",
    subtitle: "CV, work history, contact details",
    date: "02 Dec",
    status: "done",
  },
  {
    title: "Profile shared with hiring team",
    subtitle: "Recruiter shortlisted you",
    date: "04 Dec",
    status: "done",
  },
  {
    title: "Technical interview",
    subtitle: "Scheduled · Round 2 of 3",
    date: "12 Dec",
    status: "active",
  },
  {
    title: "Offer",
    subtitle: "Up next after final round",
    date: "—",
    status: "upcoming",
  },
];

export default async function CandidateLandingPage() {
  const liveMandates = await getPublicMandatesPreview(3);

  return (
    <>
      <CandidateHero />
      <SyncedSourcesStrip />
      <FeaturedOpportunities liveMandates={liveMandates} />
      <DarkFeatureBand
        headingPrefix="Track every referral from"
        headingAccent="consent to offer."
        description="One profile shows who asked to refer you, what you approved, and where each application stands."
        pills={[
          {
            icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
            label: "Consent log for every share",
          },
          {
            icon: <Clock className="h-4 w-4" aria-hidden="true" />,
            label: "Live interview status",
          },
        ]}
        ctaLabel="Create candidate profile"
        ctaHref="/auth/login?returnTo=/candidate/dashboard"
        externalAuth
      >
        <TimelineStatusCard
          title="Staff Backend Engineer"
          subtitle="Bengaluru · Hybrid"
          refCode="REF-2041"
          stages={CANDIDATE_PIPELINE_STAGES}
        />
      </DarkFeatureBand>
    </>
  );
}
