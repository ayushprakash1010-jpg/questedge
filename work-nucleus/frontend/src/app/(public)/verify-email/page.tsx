import type { Metadata } from "next";
import { MailCheck } from "lucide-react";
import { AuthMessageCard } from "@/components/auth-message-card";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false, noarchive: true },
};

export default function VerifyEmailPage() {
  return (
    <AuthMessageCard icon={MailCheck} title="Verify your email to continue">
      <p>Check your inbox or Spam folder for your verification link.</p>
      <p>Open the link, then come back here and sign in.</p>
    </AuthMessageCard>
  );
}
