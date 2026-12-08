import type { Metadata } from "next";
import { ListChecks, Lock } from "lucide-react";
import { CompanyHero } from "@/components/landing/companies/company-hero";
import { CompanySafeguards } from "@/components/landing/companies/company-safeguards";
import { CompanyWorkspaceCard } from "@/components/landing/companies/company-workspace-card";
import { StepsStrip, type StepItem } from "@/components/landing/shared/steps-strip";
import { DarkFeatureBand } from "@/components/landing/shared/dark-feature-band";

export const metadata: Metadata = {
  title: "Zero-Retainer Referral Hiring for Companies",
  description:
    "Publish structured mandates, review AI-scored referrals with verified candidate consent, and pay bounties only after company-confirmed tenure.",
};

const COMPANY_STEPS: StepItem[] = [
  {
    number: "01",
    title: "Define role and bounty",
    description:
      "Publish a structured mandate with skills, CTC band, interview loop, and a referral bounty such as 8.33% of CTC.",
  },
  {
    number: "02",
    title: "Scouts refer and candidates consent",
    description:
      "Talent scouts submit referrals. Each candidate approves sharing their profile before it reaches your team.",
  },
  {
    number: "03",
    title: "Review, verify BGV, and extend offer",
    description:
      "Compare AI fit scores, run OTP-consented background checks, and send offers for e-signature.",
  },
];

export default function CompaniesLandingPage() {
  return (
    <>
      <CompanyHero />
      <StepsStrip
        eyebrow="How hiring works"
        heading="Three steps. No retainers."
        variant="canvas"
        borderTop
        steps={COMPANY_STEPS}
      />
      <CompanySafeguards />
      <DarkFeatureBand
        headingPrefix="From hiring brief to signed offer"
        headingAccent="in one workspace."
        description="Mandates, consented referrals, interview feedback, background checks, and offers stay together for your whole hiring team."
        pills={[
          {
            icon: <ListChecks className="h-4 w-4" aria-hidden="true" />,
            label: "Structured interview loops",
          },
          {
            icon: <Lock className="h-4 w-4" aria-hidden="true" />,
            label: "Tenure-gated bounty payouts",
          },
        ]}
        ctaLabel="Post a role"
        ctaHref="/auth/login?returnTo=/dashboard"
        tone="forest"
      >
        <CompanyWorkspaceCard />
      </DarkFeatureBand>
    </>
  );
}
