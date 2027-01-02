import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Auth0Provider } from "@auth0/nextjs-auth0/client";
import { Monitoring } from "@/components/providers/monitoring";
import { PostHogProvider } from "@/components/providers/posthog-provider";
import { ProfileProvider } from "@/components/providers/profile-provider";
import { Toaster } from "@/components/ui/toaster";
import "./globals.css";

const inter = localFont({
  src: "./fonts/InterVariable.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-sans",
  display: "swap",
  fallback: [
    "system-ui",
    "-apple-system",
    "BlinkMacSystemFont",
    "Segoe UI",
    "sans-serif",
  ],
});

const plusJakarta = localFont({
  src: "./fonts/PlusJakartaSans-Variable.woff2",
  weight: "200 800",
  style: "normal",
  variable: "--font-display",
  display: "swap",
  fallback: ["var(--font-sans)"],
});

const jetbrainsMono = localFont({
  src: "./fonts/JetBrainsMono-Variable.woff2",
  weight: "100 800",
  style: "normal",
  variable: "--font-mono",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  fallback: [
    "ui-monospace",
    "SFMono-Regular",
    "Menlo",
    "Monaco",
    "Consolas",
    "monospace",
  ],
});

export const metadata: Metadata = {
  title: {
    default: "QuestEdge — AI-Powered Referral Hiring Marketplace",
    template: "%s | QuestEdge",
  },
  description:
    "QuestEdge connects high-growth companies with independent talent scouts. Publish mandates with referral rewards, screen talent with QuestEdge AI, and secure candidate consent. Zero retainers.",
  keywords: [
    "referral hiring",
    "recruitment marketplace",
    "AI candidate screening",
    "referral reward",
    "talent scouts",
    "independent talent scouts",
    "headhunter marketplace",
    "DPDP compliance hiring",
    "AI recruiting platform",
  ],
  authors: [{ name: "QuestEdge Technologies" }],
  creator: "QuestEdge",
  metadataBase: new URL(process.env.APP_BASE_URL || "https://questedge.in"),
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://questedge.in",
    title: "QuestEdge — AI-Powered Referral Hiring Marketplace",
    description:
      "Zero retainers. Trusted referrals. Pay referral rewards only on verified candidate tenure completion.",
    siteName: "QuestEdge",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "QuestEdge — AI-Powered Referral Hiring Marketplace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "QuestEdge — AI-Powered Referral Hiring Marketplace",
    description:
      "Zero retainers. Trusted referrals. Pay referral rewards only on verified candidate tenure completion.",
    images: ["/opengraph-image"],
    creator: "@questedge",
  },
  icons: {
    icon: [
      { url: "/icon.png?v=3", sizes: "32x32", type: "image/png" },
      { url: "/icon-512.png?v=3", sizes: "512x512", type: "image/png" },
      { url: "/favicon.ico?v=3", sizes: "any" },
    ],
    shortcut: "/favicon.ico?v=3",
    apple: "/apple-touch-icon.png?v=3",
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "QuestEdge",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  themeColor: "#0F4D2A",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body>
        <Monitoring />
        <Auth0Provider>
          <PostHogProvider>
            <ProfileProvider>{children}</ProfileProvider>
            <Toaster />
          </PostHogProvider>
        </Auth0Provider>
      </body>
    </html>
  );
}
