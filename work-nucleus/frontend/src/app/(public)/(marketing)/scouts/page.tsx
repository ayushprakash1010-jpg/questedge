import type { Metadata } from "next";
import { Lock, ShieldCheck } from "lucide-react";
import { ScoutHero } from "@/components/landing/scouts/scout-hero";
import { ScoutActiveMandates } from "@/components/landing/scouts/scout-active-mandates";
import { StepsStrip, type StepItem } from "@/components/landing/shared/steps-strip";
import { DarkFeatureBand } from "@/components/landing/shared/dark-feature-band";
import { TimelineStatusCard, type TimelineStage } from "@/components/landing/shared/timeline-card";
import { getPublicMandatesPreview } from "@/components/landing/shared/public-mandates";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Earn Referral Bounties as a Talent Scout",
  description:
    "Browse open hiring mandates with transparent rewards, verify candidate consent via private invite link, and protect referral ownership with SHA-256 hashing.",
};

const SCOUT_STEPS: StepItem[] = [
  {
    number: "01",
    title: "Pick a mandate",
    description:
      "Browse open roles with the reward, location, and role details shown before you refer anyone.",
  },
  {
    number: "02",
    title: "Request candidate consent",
    description:
      "Submit a referral and the candidate gets a private link. Unused links expire after 7 days and release the ownership lock.",
  },
  {
    number: "03",
    title: "Track and earn rewards",
    description:
      "Follow each stage in your dashboard. On hire, your reward moves to pending approval and is settled by QuestEdge Finance after company approval.",
  },
];

const SCOUT_REFERRAL_STAGES: TimelineStage[] = [
  {
    title: "Duplicate shield active",
    subtitle: "Ownership locked to 12 Apr 2027",
    date: "14 Oct",
    status: "done",
  },
  {
    title: "Consent approved",
    subtitle: "Candidate approved via private link",
    date: "15 Oct",
    status: "done",
  },
  {
    title: "Reward pending tenure approval",
    subtitle: "Hired · awaiting company approval",
    date: "28 Nov",
    status: "pending-amber",
  },
  {
    title: "Reward paid",
    subtitle: "Settled after company approval",
    date: "—",
    status: "upcoming",
  },
];

export default async function ScoutsLandingPage() {
  const liveMandates = await getPublicMandatesPreview(3);

  return (
    <>
      <ScoutHero />
      <ScoutActiveMandates liveMandates={liveMandates} />
      <StepsStrip
        eyebrow="How scouting works"
        heading="From mandate to payout in three steps."
        variant="surface"
        steps={SCOUT_STEPS}
      />
      <DarkFeatureBand
        headingPrefix="Your introductions protected"
        headingAccent="from day one."
        description="Duplicates are blocked by email hash, and your first valid referral holds the candidate for the configured lock period on that mandate."
        pills={[
          {
            icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
            label: "SHA-256 duplicate shield",
          },
          {
            icon: <Lock className="h-4 w-4" aria-hidden="true" />,
            label: "180-day ownership lock",
          },
        ]}
        ctaLabel="Start referring"
        ctaHref="/auth/login?returnTo=/recruiter/discover"
        reverse
      >
        <TimelineStatusCard
          title="Senior Data Engineer"
          subtitle="Your referral · Hyderabad · Hybrid"
          refCode="REF-3107"
          stages={SCOUT_REFERRAL_STAGES}
          footerNote={{
            label: "Reward on this mandate",
            value: "₹1,50,000",
          }}
        />
      </DarkFeatureBand>
    </>
  );
}
