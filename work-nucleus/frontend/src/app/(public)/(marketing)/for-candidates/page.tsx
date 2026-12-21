import type { Metadata } from "next";
import { Clock, ShieldCheck } from "lucide-react";
import {
  CenteredJourneyHero,
  type JourneyStepData,
} from "@/components/landing/shared/journey-grid";
import { CandidateConsentSection } from "@/components/landing/candidate/candidate-consent-section";
import { SyncedSourcesStrip } from "@/components/landing/candidate/synced-sources-strip";
import { FeaturedOpportunities } from "@/components/landing/candidate/featured-opportunities";
import { DarkFeatureBand } from "@/components/landing/shared/dark-feature-band";
import {
  TimelineStatusCard,
  type TimelineStage,
} from "@/components/landing/shared/timeline-card";
import { getPublicMandatesPreview } from "@/components/landing/shared/public-mandates";
import styles from "@/components/landing/landing-marketing.module.css";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "For Candidates — Find a Role That Is Truly You",
  description:
    "Search open company roles, approve every scout referral before your profile is shared, and track interviews to offer.",
};

const CANDIDATE_STEPS: JourneyStepData[] = [
  {
    kind: "cand-profile",
    title: "Tell your professional story.",
    body: "Bring your skills, experience and achievements together in one profile. Add your latest résumé so hiring teams can get to know you.",
  },
  {
    kind: "cand-search",
    title: "Find a role that fits.",
    body: "Search by role, skill or location. Check what you’ll work on and what the team is looking for before you apply.",
  },
  {
    kind: "cand-invite",
    title: "Let your network open doors.",
    body: "A Talent Scout who’s seen your work firsthand can vouch for your skills and recommend you for a role that fits.",
  },
  {
    kind: "cand-consent",
    title: "You decide who sees your profile.",
    body: "Apply directly or review a Scout’s invitation. For a referral, the company receives your profile only when you accept.",
  },
  {
    kind: "cand-interview",
    title: "Meet your future team.",
    body: "When you get an interview invitation, check the time and round details so you know what to prepare.",
  },
  {
    kind: "cand-progress",
    title: "Know where you stand.",
    body: "Follow each application in one place. See hiring updates, keep track of interviews and review offers as they come in.",
  },
];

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

export default async function ForCandidatesLandingPage() {
  const liveMandates = await getPublicMandatesPreview(3);

  return (
    <>
      <CenteredJourneyHero
        id="candidate"
        title="Find a role that is truly you."
        voice="Your résumé tells your story. So can the people you’ve worked with."
        point={
          <>
            Apply directly or{" "}
            <span className={styles.keyPhrase}>get referred</span> by someone
            who can vouch for you.
          </>
        }
        primaryCta={{
          label: "Create your profile",
          href: "/auth/login?returnTo=/candidate/dashboard",
          externalAuth: true,
        }}
        secondaryCta={{
          label: "Explore jobs",
          href: "#jobs",
        }}
        journeyLabel="Your journey with QuestEdge"
        steps={CANDIDATE_STEPS}
      />
      <CandidateConsentSection />
      <SyncedSourcesStrip />
      <FeaturedOpportunities liveMandates={liveMandates} id="jobs" showSearch />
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
        ctaLabel="Create your profile"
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
