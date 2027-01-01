import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { ListChecks, Lock } from "lucide-react";
import {
  CenteredJourneyHero,
  type JourneyStepData,
} from "@/components/landing/shared/journey-grid";
import { CompanySafeguards } from "@/components/landing/companies/company-safeguards";
import { CompanySavingsSection } from "@/components/landing/companies/company-savings-section";
import { CompanyWorkspaceCard } from "@/components/landing/companies/company-workspace-card";
import { DarkFeatureBand } from "@/components/landing/shared/dark-feature-band";
import styles from "@/components/landing/landing-marketing.module.css";

const CompanyInteractiveDemos = dynamic(
  () =>
    import("@/components/landing/companies/company-interactive-demos").then(
      (m) => m.CompanyInteractiveDemos,
    ),
);

export const metadata: Metadata = {
  title: "Zero-Retainer Referral Hiring for Companies",
  description:
    "Publish structured mandates, review AI-scored referrals across 100+ parameters with verified candidate consent, and pay referral rewards only after company-confirmed tenure.",
};

const COMPANY_STEPS: JourneyStepData[] = [
  {
    kind: "comp-brief",
    title: "Start with a clear brief.",
    body: "Describe the work and the skills it takes. QuestEdge AI drafts a job description your team can refine before publishing.",
  },
  {
    kind: "comp-reach",
    title: "Expand your reach.",
    body: "Welcome direct applicants and reach people through Talent Scouts who can vouch for their work.",
  },
  {
    kind: "comp-screen",
    title: "Screen with AI assistance.",
    body: "See how each résumé compares with your brief across 100+ parameters. Review relevant experience and spot questions worth asking.",
  },
  {
    kind: "comp-dash",
    title: "One dashboard. One shared view.",
    body: "See who’s applied, which interviews are coming up and where your team needs to give feedback.",
  },
  {
    kind: "comp-feedback",
    title: "Compare perspectives.",
    body: "Read each interviewer’s notes alongside the role requirements. Discuss where you agree and what still needs a closer look.",
  },
  {
    kind: "comp-offer",
    title: "From offer to first day.",
    body: "Manage verification, send offers and track joining dates in the same place your team reviewed applications.",
  },
];

export default function CompaniesLandingPage() {
  return (
    <>
      <CenteredJourneyHero
        id="company"
        title="Untangle your hiring."
        voice="Who’s applied? Who’s interviewed? Who’s waiting for an offer?"
        point={
          <>
            One dashboard. A 360° view for your entire team. AI-assisted.{" "}
            <span className={styles.keyPhrase}>Human-led.</span>
          </>
        }
        primaryCta={{
          label: "Start hiring",
          href: "/auth/login?returnTo=/dashboard",
          externalAuth: true,
        }}
        secondaryCta={{
          label: "Explore how it works",
          href: "#screening",
        }}
        journeyLabel="Your hiring journey"
        steps={COMPANY_STEPS}
      />
      <CompanyInteractiveDemos />
      <CompanySafeguards />
      <CompanySavingsSection />
      <DarkFeatureBand
        headingPrefix="Bring your hiring together"
        headingAccent="in one workspace."
        description="Mandates, consented referrals, interview feedback, background checks, and offers stay together for your whole hiring team."
        pills={[
          {
            icon: <ListChecks className="h-4 w-4" aria-hidden="true" />,
            label: "Structured interview loops",
          },
          {
            icon: <Lock className="h-4 w-4" aria-hidden="true" />,
            label: "Tenure-gated referral reward payouts",
          },
        ]}
        ctaLabel="Start hiring"
        ctaHref="/auth/login?returnTo=/dashboard"
        tone="forest"
      >
        <CompanyWorkspaceCard />
      </DarkFeatureBand>
    </>
  );
}
