import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { AuthMessageCard } from "@/components/auth-message-card";

export const metadata: Metadata = {
  title: "Sign-in did not finish",
  robots: { index: false, follow: false, noarchive: true },
};

export default function SignInErrorPage() {
  return (
    <AuthMessageCard icon={ShieldAlert} title="We could not sign you in">
      <p>The sign-in was cancelled, expired or not allowed. Please try again.</p>
      <p>
        If it keeps happening,{" "}
        <a href="/contact" className="font-medium text-emerald-800 underline underline-offset-4">
          contact us
        </a>{" "}
        and we will help.
      </p>
    </AuthMessageCard>
  );
}
