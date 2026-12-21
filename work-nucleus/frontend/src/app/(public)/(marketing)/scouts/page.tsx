import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { Lock, ShieldCheck } from "lucide-react";
import {
  CenteredJourneyHero,
  type JourneyStepData,
} from "@/components/landing/shared/journey-grid";
import { ScoutActiveMandates } from "@/components/landing/scouts/scout-active-mandates";
import { ScoutEarningsSection } from "@/components/landing/scouts/scout-earnings-section";
import { DarkFeatureBand } from "@/components/landing/shared/dark-feature-band";
import {
  TimelineStatusCard,
  type TimelineStage,
} from "@/components/landing/shared/timeline-card";
import { getPublicMandatesPreview } from "@/components/landing/shared/public-mandates";
import styles from "@/components/landing/landing-marketing.module.css";

const ScoutInteractiveDemos = dynamic(
  () =>
    import("@/components/landing/scouts/scout-interactive-demos").then(
      (m) => m.ScoutInteractiveDemos,
    ),
);

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Earn Referral Bounties as a Talent Scout",
  description:
    "Browse open hiring mandates with transparent rewards, verify candidate consent via private invite link, and protect referral ownership with SHA-256 hashing.",
};

const SCOUT_STEPS: JourneyStepData[] = [
  {
    kind: "scout-intro",
    title: "Introduce yourself.",
    body: "Share your background, the industries you know and the kinds of roles you’re comfortable recommending people for.",
  },
  {
    kind: "scout-roles",
    title: "Explore open roles.",
    body: "See what each team needs, how much a successful referral could earn and when the reward becomes payable.",
  },
  {
    kind: "scout-trust",
    title: "Think of someone you trust.",
    body: "Think back to a project you worked on together. Whose work would you be proud to recommend?",
  },
  {
    kind: "scout-invite",
    title: "Make the introduction.",
    body: "Send a private invite. The candidate reviews the role and decides whether to share their profile with the company.",
  },
  {
    kind: "scout-track",
    title: "Follow each referral.",
    body: "See when your invitation is accepted, follow interview updates and check the hiring decision in your dashboard.",
  },
  {
    kind: "scout-paid",
    title: "Get rewarded.",
    body: "When a placement meets the role’s reward conditions, track your payment from approval to payout.",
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
      <CenteredJourneyHero
        id="scout"
        titleCompact
        title={
          <>
            You know someone great.
            <br />
            We know who’s hiring.
          </>
        }
        voice={
          <>
            Ever come across a job and think,
            <span className={styles.voiceQuote}>
              “I know exactly who’d be perfect for this”?
            </span>
          </>
        }
        point={
          <>
            Make that introduction. Help someone get hired.{" "}
            <span className={styles.keyPhrase}>Get rewarded.</span>
          </>
        }
        primaryCta={{
          label: "Become a Talent Scout",
          href: "/auth/login?returnTo=/recruiter/discover",
          externalAuth: true,
        }}
        secondaryCta={{
          label: "Explore opportunities",
          href: "#referrals",
        }}
        journeyLabel="Your journey as a Talent Scout"
        steps={SCOUT_STEPS}
      />
      <ScoutInteractiveDemos />
      <ScoutActiveMandates liveMandates={liveMandates} />
      <ScoutEarningsSection />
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
        ctaLabel="Become a Talent Scout"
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
