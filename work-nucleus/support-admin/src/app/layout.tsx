import type { Metadata } from "next";
import localFont from "next/font/local";
import { Auth0Provider } from "@auth0/nextjs-auth0/client";
import { Toaster } from "@/components/toaster";
import "./globals.css";

// Kept in the project, so that a build does not have to download it from Google. This is the main
// app's InterVariable.woff2 with only Latin letters and common symbols such as ₹, a third of the size.
const inter = localFont({
  src: "./fonts/InterVariable-latin.woff2",
  weight: "100 900",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: "QuestEdge — Support Admin",
  description: "Internal support administration portal",
  icons: {
    icon: [
      { url: "/icon.png?v=3", sizes: "32x32", type: "image/png" },
      { url: "/icon-512.png?v=3", sizes: "512x512", type: "image/png" },
      { url: "/favicon.ico?v=3", sizes: "any" },
    ],
    shortcut: "/favicon.ico?v=3",
    apple: "/apple-touch-icon.png?v=3",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <Auth0Provider>{children}</Auth0Provider>
        <Toaster />
      </body>
    </html>
  );
}
