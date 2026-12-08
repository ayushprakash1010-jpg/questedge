import { IBM_Plex_Sans } from "next/font/google";
import { LandingHeader } from "@/components/landing/header";
import { LandingFooter } from "@/components/landing/footer";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex",
  display: "swap",
});

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://questedge.in/#organization",
      name: "QuestEdge Technologies",
      url: "https://questedge.in",
      logo: "https://questedge.in/icon-512.png",
      sameAs: ["https://www.linkedin.com/company/145508519"],
      description:
        "Consent-first referral hiring marketplace connecting candidates, companies, and independent talent scouts.",
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://questedge.in/#application",
      name: "QuestEdge",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "INR",
      },
    },
  ],
};

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className={`${ibmPlexSans.variable} flex min-h-screen flex-col`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <LandingHeader />
      <main className="flex flex-1 flex-col">{children}</main>
      <LandingFooter />
    </div>
  );
}
