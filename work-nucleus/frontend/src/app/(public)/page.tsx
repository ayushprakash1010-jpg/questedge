import { Hero } from "@/components/landing/hero";
import { MarketplaceStats } from "@/components/landing/marketplace-stats";
import { ExternalJobMarket } from "@/components/landing/external-job-market";
import { HowItWorks } from "@/components/landing/how-it-works";
import { AIAgents } from "@/components/landing/ai-agents";
import { RoiCalculator } from "@/components/landing/roi-calculator";
import { FAQ } from "@/components/landing/faq";
import { CTABanner } from "@/components/landing/cta-banner";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <MarketplaceStats />
      <HowItWorks />
      <ExternalJobMarket />
      <RoiCalculator />
      <AIAgents />
      <FAQ />
      <CTABanner />
    </>
  );
}
