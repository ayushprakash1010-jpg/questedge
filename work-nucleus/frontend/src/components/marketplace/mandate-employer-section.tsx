"use client";

import { useState } from "react";
import { Building2, EyeOff, Lock, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import {
  createClientCompany,
  type ClientCompanyKind,
} from "@/lib/client-companies-api";
import type { ClientCompaniesStatus, EmployerRecord } from "@/hooks/use-client-companies";
import {
  COMPANY_SIZE_OPTIONS,
  ORGANIZATION_INDUSTRY_OPTIONS,
} from "@/lib/organization-utils";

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
  onRecordCreated: (record: EmployerRecord) => void;
}

const SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600";

export function MandateEmployerSection({
  values,
  onChange,
  records,
  status,
  onReload,
  onRecordCreated,
}: MandateEmployerSectionProps) {
  const [creatingKind, setCreatingKind] = useState<ClientCompanyKind | null>(null);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  const [newIndustry, setNewIndustry] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newWebsite, setNewWebsite] = useState("");
  const [newCompanySize, setNewCompanySize] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newInternalCode, setNewInternalCode] = useState("");
  const [newContactName, setNewContactName] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");

  const fetchToken = async () => {
    const res = await fetch("/api/auth/token");
    const json = await res.json();
    return json.accessToken as string;
  };

  const loading = status === "idle" || status === "loading";
  const agencies = records.filter((r) => r.kind === "PARTNER_AGENCY");
  const clients = records.filter((r) => r.kind === "CLIENT_COMPANY");
  const selectedClient = clients.find((c) => c.id === values.clientCompanyId);
  const selectedAgency = agencies.find((a) => a.id === values.partnerAgencyId);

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

  const resetCreateForm = () => {
    setCreatingKind(null);
    setNewName("");
    setNewIndustry("");
    setNewLocation("");
    setNewWebsite("");
    setNewCompanySize("");
    setNewDescription("");
    setNewInternalCode("");
    setNewContactName("");
    setNewContactPhone("");
  };

  const handleSaveNew = async () => {
    if (!creatingKind) return;
    if (!newName.trim()) {
      toast.error(
        creatingKind === "PARTNER_AGENCY"
          ? "Enter a partner agency name."
          : "Enter a client company name.",
      );
      return;
    }

    setSaving(true);
    try {
      const token = await fetchToken();
      const created = await createClientCompany(token, {
        kind: creatingKind,
        parentId:
          creatingKind === "CLIENT_COMPANY" && values.partnerAgencyId
            ? values.partnerAgencyId
            : null,
        name: newName.trim(),
        industry: newIndustry.trim() || null,
        location: newLocation.trim() || null,
        website: newWebsite.trim() || null,
        companySize: newCompanySize.trim() || null,
        description: newDescription.trim() || null,
        internalCode: newInternalCode.trim() || null,
        contactName: newContactName.trim() || null,
        contactPhone: newContactPhone.trim() || null,
      });
      onRecordCreated(created);
      if (creatingKind === "PARTNER_AGENCY") {
        selectAgency(created.id);
      } else {
        selectClient(created);
      }
      toast.success(
        creatingKind === "PARTNER_AGENCY"
          ? `Added partner agency "${created.name}".`
          : `Added client company "${created.name}".`,
      );
      resetCreateForm();
    } catch (err: any) {
      toast.error(err?.message || "Could not save company profile.");
    } finally {
      setSaving(false);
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
              onClick={() => setCreatingKind("PARTNER_AGENCY")}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Plus className="h-3 w-3" /> Add agency
            </button>
          </div>
          <select
            value={values.partnerAgencyId}
            onChange={(e) => selectAgency(e.target.value)}
            disabled={loading}
            className={SELECT_CLASS}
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
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Hiring Client Company <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <button
              type="button"
              onClick={() => setCreatingKind("CLIENT_COMPANY")}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Plus className="h-3 w-3" /> Add client
            </button>
          </div>
          <select
            value={values.clientCompanyId}
            onChange={(e) => selectClient(clients.find((c) => c.id === e.target.value))}
            disabled={loading}
            className={SELECT_CLASS}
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

      {/* Inline quick-create panel */}
      {creatingKind && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/30 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              <Building2 className="h-3.5 w-3.5" />
              New {creatingKind === "PARTNER_AGENCY" ? "Partner Agency" : "Hiring Client Company"}
            </span>
            <button
              type="button"
              onClick={resetCreateForm}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              aria-label="Cancel creating company"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={
                creatingKind === "PARTNER_AGENCY"
                  ? "e.g. DENSi Nexus / FundsIndia / Vismay"
                  : "e.g. Morag Finserve"
              }
            />
            <Input
              value={newInternalCode}
              onChange={(e) => setNewInternalCode(e.target.value)}
              placeholder="Internal code (hidden), e.g. CLT-0004"
            />
            {creatingKind === "CLIENT_COMPANY" && (
              <>
                <select
                  value={newIndustry}
                  onChange={(e) => setNewIndustry(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Industry (optional)</option>
                  {ORGANIZATION_INDUSTRY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                <Input
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Headquarters (optional), e.g. Mumbai"
                />
                <Input
                  value={newWebsite}
                  onChange={(e) => setNewWebsite(e.target.value)}
                  placeholder="Website (optional), e.g. https://..."
                />
                <select
                  value={newCompanySize}
                  onChange={(e) => setNewCompanySize(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Company size (optional)</option>
                  {COMPANY_SIZE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </>
            )}
            <Input
              value={newContactName}
              onChange={(e) => setNewContactName(e.target.value)}
              placeholder="Internal SPOC name (hidden)"
            />
            <Input
              value={newContactPhone}
              onChange={(e) => setNewContactPhone(e.target.value)}
              placeholder="Internal SPOC phone (hidden)"
            />
          </div>

          {creatingKind === "CLIENT_COMPANY" && (
            <textarea
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              rows={2}
              placeholder="Public-safe About this company description (hidden automatically when 'Hide client identity' is on)"
              className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-y"
            />
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={resetCreateForm}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={handleSaveNew}
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {saving ? "Saving..." : "Save & Select"}
            </Button>
          </div>
        </div>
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

        <label className="flex items-start gap-2.5 cursor-pointer text-xs">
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
          </span>
        </label>
      </div>

      {/* Public Display Name & Description Override */}
      <div className="grid grid-cols-1 gap-3">
        <div className="space-y-1">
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
        </div>
        <div className="space-y-1">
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
                : "Leave blank to use the selected client company's saved description."
            }
            className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-y"
          />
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
