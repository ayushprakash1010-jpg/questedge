"use client";

import { useState } from "react";
import { Building2, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClientCompanyForm } from "@/components/marketplace/client-company-manager";
import type { ClientCompaniesStatus, EmployerRecord } from "@/hooks/use-client-companies";
import type { EmployerHints, EmployerMatch } from "@/lib/employer-suggestion";

interface EmployerSuggestionBannerProps {
  hints: EmployerHints;
  match: EmployerMatch;
  /** The saved clients and agencies, needed before a match can be trusted. */
  status: ClientCompaniesStatus;
  records: EmployerRecord[];
  linkedClient?: EmployerRecord;
  partnerAgencyId: string;
  hideClientIdentity: boolean;
  /** The mandate has no internal reference code yet, so the JD's code can be offered. */
  canUseCode: boolean;
  onLink: (client: EmployerRecord) => void;
  onUseCode: () => void;
  onIgnore: () => void;
  onReload: () => void;
  onManageClients: () => void;
}

/** Offers the employer found in an uploaded JD. Nothing is applied until the user clicks. */
export function EmployerSuggestionBanner({
  hints,
  match,
  status,
  records,
  linkedClient,
  partnerAgencyId,
  hideClientIdentity,
  canUseCode,
  onLink,
  onUseCode,
  onIgnore,
  onReload,
  onManageClients,
}: EmployerSuggestionBannerProps) {
  const [isAdding, setIsAdding] = useState(false);

  const name = hints.employerName || hints.employerWebsite;
  const code = canUseCode ? hints.internalRefCode : "";
  const agencyOf = (client: EmployerRecord) =>
    records.find((record) => record.id === client.parentId)?.name;
  const linkLabel = linkedClient ? "Switch" : "Link";

  const ignoreButton = (
    <Button type="button" size="sm" variant="ghost" onClick={onIgnore}>
      Ignore
    </Button>
  );
  const consequences = [
    linkedClient && `This replaces ${linkedClient.name}, the client chosen now.`,
    match.type === "exact" &&
      match.client.parentId &&
      match.client.parentId !== partnerAgencyId &&
      `The partner agency will be set to ${agencyOf(match.client) ?? "this client's agency"}.`,
    code && `Job code ${code} will be saved as the internal reference.`,
    hideClientIdentity
      ? "Candidates won't see the name."
      : "Candidates will see the name unless you hide it.",
  ]
    .filter(Boolean)
    .join(" ");

  if (match.type === "none" || match.type === "own" || match.type === "linked") {
    if (!code) return null;
    return (
      <Shell title={`Found job code ${code}`} detail="Only your team can see it.">
        <Button type="button" size="sm" onClick={onUseCode}>
          Use as internal reference
        </Button>
        {ignoreButton}
      </Shell>
    );
  }

  if (status === "error") {
    return (
      <Shell
        title={`Detected client: ${name}`}
        detail="Couldn't load your saved clients, so we can't tell if it's already there."
      >
        <Button type="button" size="sm" onClick={onReload}>
          Try again
        </Button>
        {ignoreButton}
      </Shell>
    );
  }
  if (status !== "ready") {
    return (
      <Shell title={`Detected client: ${name}`} detail="Checking your saved clients...">
        <Loader2 className="h-4 w-4 animate-spin text-sky-700 dark:text-sky-300" />
      </Shell>
    );
  }

  if (match.type === "exact") {
    return (
      <Shell title={`Looks like this is for ${match.client.name}`} detail={consequences}>
        <Button type="button" size="sm" onClick={() => onLink(match.client)}>
          {linkLabel}
        </Button>
        {ignoreButton}
      </Shell>
    );
  }

  if (match.type === "ambiguous") {
    return (
      <Shell
        title={`More than one saved client fits ${name}. Which one is it?`}
        detail={consequences}
      >
        {match.clients.map((client) => (
          <Button
            key={client.id}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onLink(client)}
          >
            {[client.name, agencyOf(client) ?? "no agency", client.internalCode]
              .filter(Boolean)
              .join(" · ")}
          </Button>
        ))}
        {ignoreButton}
      </Shell>
    );
  }

  if (match.type === "inactive") {
    return (
      <Shell
        title={`Detected client: ${match.client.name}`}
        detail="It is saved but inactive. Reactivate it before linking it to this job."
      >
        <Button type="button" size="sm" onClick={onManageClients}>
          Manage clients
        </Button>
        {ignoreButton}
      </Shell>
    );
  }

  if (isAdding) {
    return (
      <ClientCompanyForm
        kind="CLIENT_COMPANY"
        parentId={partnerAgencyId}
        initial={{
          name: hints.employerName,
          website: hints.employerWebsite,
          location: hints.employerLocation,
          description: hints.employerDescription,
        }}
        onSaved={onLink}
        onCancel={() => setIsAdding(false)}
      />
    );
  }
  return (
    <Shell title={`Detected client: ${name}`} detail={`Not in your saved clients. ${consequences}`}>
      <Button type="button" size="sm" onClick={() => setIsAdding(true)}>
        Add client
      </Button>
      {ignoreButton}
    </Shell>
  );
}

/** Says that a JD turned "Hide client identity" on. Only the user can turn it off again. */
export function HiddenClientNotice({ onShowName }: { onShowName: () => void }) {
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
    >
      <p>
        <EyeOff className="mr-1.5 inline h-3.5 w-3.5" />
        <strong>&quot;Hide client identity&quot; was turned on.</strong> This job description
        doesn&apos;t say openly who the employer is, so candidates won&apos;t see it either.
      </p>
      <button type="button" onClick={onShowName} className="shrink-0 font-semibold underline">
        Don&apos;t hide it
      </button>
    </div>
  );
}

function Shell({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/80 dark:bg-sky-950/40 px-4 py-3 text-xs text-sky-950 dark:text-sky-100"
    >
      <div>
        <p className="font-semibold">
          <Building2 className="mr-1.5 inline h-3.5 w-3.5" />
          {title}
        </p>
        <p className="mt-0.5">{detail}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
