"use client";

import { useState } from "react";
import { EyeOff, Lock, Pencil, Plus } from "lucide-react";
import { FieldIssues, fieldElementId } from "@/components/marketplace/mandate-authoring-notices";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import type { ClientCompanyKind } from "@/lib/client-companies-api";
import type { ClientCompaniesStatus, EmployerRecord } from "@/hooks/use-client-companies";
import {
  ClientCompanyForm,
  ClientCompanyList,
  EMPLOYER_SELECT_CLASS,
} from "@/components/marketplace/client-company-manager";

export interface MandateEmployerFormValues {
  clientCompanyId: string;
  partnerAgencyId: string;
  hideClientIdentity: boolean;
  displayCompanyName: string;
  displayCompanyDescription: string;
  showPostedVia: boolean;
  internalRefCode: string;
  internalNotes: string;
}

interface MandateEmployerSectionProps {
  values: MandateEmployerFormValues;
  onChange: <K extends keyof MandateEmployerFormValues>(
    field: K,
    value: MandateEmployerFormValues[K],
  ) => void;
  records: EmployerRecord[];
  status: ClientCompaniesStatus;
  onReload: () => void;
  /** A client or agency was added, edited, deactivated or reactivated. */
  onRecordSaved: (record: EmployerRecord) => void;
  /** What must be removed from a field before the job can be public. */
  issuesOf: (field: keyof MandateEmployerFormValues) => string[];
}

/** What is open under the two dropdowns. */
type OpenPanel =
  | { type: "create"; kind: ClientCompanyKind }
  | { type: "manage" }
  | { type: "edit"; id: string };

export function MandateEmployerSection({
  values,
  onChange,
  records,
  status,
  onReload,
  onRecordSaved,
  issuesOf,
}: MandateEmployerSectionProps) {
  const [panel, setPanel] = useState<OpenPanel | null>(null);

  const loading = status === "idle" || status === "loading";
  const agencies = records.filter((r) => r.kind === "PARTNER_AGENCY");
  const clients = records.filter((r) => r.kind === "CLIENT_COMPANY");
  const selectedClient = clients.find((c) => c.id === values.clientCompanyId);
  const selectedAgency = agencies.find((a) => a.id === values.partnerAgencyId);
  const editing =
    panel?.type === "edit" ? records.find((record) => record.id === panel.id) : undefined;

  // The saved selection is always listed, so the dropdown never shows something else.
  const agencyOptions = agencies.filter(
    (a) => a.isActive !== false || a.id === values.partnerAgencyId,
  );
  const clientOptions = clients.filter(
    (c) =>
      c.id === values.clientCompanyId ||
      (c.isActive !== false &&
        (!values.partnerAgencyId || !c.parentId || c.parentId === values.partnerAgencyId)),
  );
  const inactiveNames = [selectedAgency, selectedClient]
    .filter((record) => record?.isActive === false)
    .map((record) => record!.name);

  const selectAgency = (agencyId: string) => {
    onChange("partnerAgencyId", agencyId);
    if (selectedClient?.parentId && selectedClient.parentId !== agencyId) {
      onChange("clientCompanyId", "");
      toast.info(
        `Removed ${selectedClient.name} because it belongs to a different agency. Choose the client again.`,
      );
    }
  };

  const selectClient = (client: EmployerRecord | undefined) => {
    onChange("clientCompanyId", client?.id ?? "");
    if (client?.parentId && client.parentId !== values.partnerAgencyId) {
      onChange("partnerAgencyId", client.parentId);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Partner Agency (optional — for single-login multi-agency setups like Ignova) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Partner Agency <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <button
              type="button"
              onClick={() => setPanel({ type: "create", kind: "PARTNER_AGENCY" })}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Plus className="h-3 w-3" /> Add agency
            </button>
          </div>
          <select
            value={values.partnerAgencyId}
            onChange={(e) => selectAgency(e.target.value)}
            disabled={loading}
            className={EMPLOYER_SELECT_CLASS}
          >
            <option value="">None / Direct account</option>
            {values.partnerAgencyId && !selectedAgency && (
              <option value={values.partnerAgencyId}>
                {loading ? "Loading agency..." : "Selected agency (name unavailable)"}
              </option>
            )}
            {agencyOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.internalCode ? ` (${a.internalCode})` : ""}
                {a.isActive === false ? " – inactive" : ""}
              </option>
            ))}
          </select>
        </div>

        {/* Client Company */}
        <div className="space-y-1.5" id={fieldElementId("clientCompanyId")}>
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Hiring Client Company <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <button
              type="button"
              onClick={() => setPanel({ type: "create", kind: "CLIENT_COMPANY" })}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Plus className="h-3 w-3" /> Add client
            </button>
          </div>
          <select
            value={values.clientCompanyId}
            onChange={(e) => selectClient(clients.find((c) => c.id === e.target.value))}
            disabled={loading}
            className={EMPLOYER_SELECT_CLASS}
          >
            <option value="">Use my organization profile</option>
            {values.clientCompanyId && !selectedClient && (
              <option value={values.clientCompanyId}>
                {loading ? "Loading client..." : "Selected client (name unavailable)"}
              </option>
            )}
            {clientOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.internalCode ? ` (${c.internalCode})` : ""}
                {c.isActive === false ? " – inactive" : ""}
              </option>
            ))}
          </select>
          <FieldIssues messages={issuesOf("clientCompanyId")} />
        </div>
      </div>

      {status === "error" && (
        <p className="text-xs text-amber-800 dark:text-amber-300">
          Couldn&apos;t load your clients and agencies.{" "}
          <button type="button" onClick={onReload} className="font-semibold underline">
            Try again
          </button>
        </p>
      )}
      {inactiveNames.length > 0 && (
        <p className="text-xs text-amber-800 dark:text-amber-300">
          {inactiveNames.join(" and ")} {inactiveNames.length > 1 ? "are" : "is"} inactive. A
          mandate already using an inactive company can keep it, but a new one can&apos;t.
        </p>
      )}

      {status === "ready" && records.length > 0 && (
        <button
          type="button"
          onClick={() => setPanel(panel?.type === "manage" ? null : { type: "manage" })}
          aria-expanded={panel?.type === "manage"}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
        >
          <Pencil className="h-3 w-3" /> Manage clients &amp; agencies
        </button>
      )}

      {panel?.type === "manage" && (
        <ClientCompanyList
          records={records}
          onEdit={(record) => setPanel({ type: "edit", id: record.id })}
          onChanged={onRecordSaved}
          onMerged={(kept, duplicateId) => {
            onRecordSaved(kept);
            // The server already moved saved jobs. This keeps the open form in step with it
            if (values.partnerAgencyId === duplicateId) onChange("partnerAgencyId", kept.id);
            if (values.clientCompanyId === duplicateId) selectClient(kept);
            onReload();
          }}
        />
      )}
      {panel?.type === "create" && (
        <ClientCompanyForm
          key={panel.kind}
          kind={panel.kind}
          parentId={panel.kind === "CLIENT_COMPANY" ? values.partnerAgencyId : null}
          onSaved={(created) => {
            onRecordSaved(created);
            if (created.kind === "PARTNER_AGENCY") selectAgency(created.id);
            else selectClient(created);
            setPanel(null);
          }}
          onCancel={() => setPanel(null)}
        />
      )}
      {editing && (
        <ClientCompanyForm
          key={editing.id}
          kind={editing.kind}
          record={editing}
          onSaved={(saved) => {
            onRecordSaved(saved);
            setPanel({ type: "manage" });
          }}
          onCancel={() => setPanel({ type: "manage" })}
        />
      )}

      {/* Visibility & Confidentiality controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 p-3.5">
        <label className="flex items-start gap-2.5 cursor-pointer text-xs">
          <input
            type="checkbox"
            checked={values.hideClientIdentity}
            onChange={(e) => onChange("hideClientIdentity", e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span>
            <span className="flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
              <EyeOff className="h-3.5 w-3.5 text-amber-600" />
              Hide client identity from candidates &amp; scouts
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              Masks real client name, website, HQ, and size everywhere outside your company portal.
              Hiring manager and team details are hidden too.
            </span>
          </span>
        </label>

        <label
          id={fieldElementId("showPostedVia")}
          className="flex items-start gap-2.5 cursor-pointer text-xs"
        >
          <input
            type="checkbox"
            checked={values.showPostedVia}
            onChange={(e) => onChange("showPostedVia", e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span>
            <span className="block font-semibold text-slate-800 dark:text-slate-200">
              Show “Posted via …” badge publicly
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
              Displays the partner agency name (or your organization name) as a subtle tag.
            </span>
            <FieldIssues messages={issuesOf("showPostedVia")} />
          </span>
        </label>
      </div>

      {/* Public Display Name & Description Override */}
      <div className="grid grid-cols-1 gap-3">
        <div className="space-y-1" id={fieldElementId("displayCompanyName")}>
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            {values.hideClientIdentity
              ? "Public Masked Name (shown instead of real client)"
              : "Display Name Override (optional)"}
          </label>
          <Input
            value={values.displayCompanyName}
            onChange={(e) => onChange("displayCompanyName", e.target.value)}
            placeholder={
              values.hideClientIdentity
                ? "e.g. Confidential BFSI Client"
                : selectedClient
                  ? `Leave blank to show "${selectedClient.name}"`
                  : "Optional custom public name"
            }
          />
          <FieldIssues messages={issuesOf("displayCompanyName")} />
        </div>
        <div className="space-y-1" id={fieldElementId("displayCompanyDescription")}>
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            {values.hideClientIdentity
              ? "Public “About the Organisation” Description (safe blind copy)"
              : "Per-Mandate Company Description Override (optional)"}
          </label>
          <textarea
            value={values.displayCompanyDescription}
            onChange={(e) => onChange("displayCompanyDescription", e.target.value)}
            rows={2}
            placeholder={
              values.hideClientIdentity
                ? "e.g. An AI-powered global B2B trade platform across agro commodities & FMCG..."
                : selectedClient && values.displayCompanyName.trim()
                  ? "Shown with the display name above. The client's saved description stays private."
                  : "Leave blank to use the selected client company's saved description."
            }
            className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-y"
          />
          <FieldIssues messages={issuesOf("displayCompanyDescription")} />
        </div>
      </div>

      {/* Internal-only fields */}
      <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-3">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
          <Lock className="h-3.5 w-3.5" />
          Internal only — never shown to candidates or talent scouts
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="space-y-1 sm:col-span-4">
            <label className="block text-[11px] font-medium text-amber-900 dark:text-amber-200">
              Job / Client Ref Code
            </label>
            <Input
              value={values.internalRefCode}
              onChange={(e) => onChange("internalRefCode", e.target.value)}
              placeholder="e.g. DNSYN278"
              className="bg-white dark:bg-slate-900"
            />
          </div>
          <div className="space-y-1 sm:col-span-8">
            <label className="block text-[11px] font-medium text-amber-900 dark:text-amber-200">
              Internal Remarks &amp; Sourcing Notes
            </label>
            <textarea
              value={values.internalNotes}
              onChange={(e) => onChange("internalNotes", e.target.value)}
              rows={2}
              placeholder="Vendor remarks, Boolean string, screening questions..."
              className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-y"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
