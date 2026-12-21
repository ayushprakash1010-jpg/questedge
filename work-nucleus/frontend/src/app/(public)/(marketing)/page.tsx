import type { Metadata } from "next";
import { ThreeStoriesSection } from "@/components/landing/home/three-stories-section";
import { FeaturedOpportunities } from "@/components/landing/candidate/featured-opportunities";
import { getPublicMandatesPreview } from "@/components/landing/shared/public-mandates";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "One Job. Three Stories. — Consent-First Referral Hiring",
  description:
    "See how candidates, independent talent scouts, and hiring teams come together around one role on QuestEdge. Search live openings or explore your portal.",
};

export default async function HomePage() {
  const liveMandates = await getPublicMandatesPreview(3);

  return (
    <>
      <ThreeStoriesSection />
      <FeaturedOpportunities liveMandates={liveMandates} id="jobs" showSearch />
    </>
  );
}
