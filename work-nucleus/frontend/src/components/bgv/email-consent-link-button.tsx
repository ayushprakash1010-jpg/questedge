"use client";

import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { readResponseError } from "@/lib/api";

/**
 * Emails the candidate their private background check consent link. The link itself is never shown
 * to company staff: whoever has it can open the consent form as the candidate.
 */
export function EmailConsentLinkButton({
  profileId,
  className,
  variant,
  disabled,
}: {
  profileId: string;
  className?: string;
  variant?: "default" | "outline";
  disabled?: boolean;
}) {
  const [sending, setSending] = useState(false);

  async function send() {
    setSending(true);
    try {
      const res = await fetch(`/api/v2/bgv/${encodeURIComponent(profileId)}/send-link`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await readResponseError(res, "Couldn't email the consent link"));
      const { sentTo } = await res.json();
      toast.success(`Consent link emailed to ${sentTo}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't email the consent link");
    } finally {
      setSending(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      className={className}
      onClick={send}
      disabled={disabled || sending}
    >
      {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
      {sending ? "Sending..." : "Email consent link"}
    </Button>
  );
}
