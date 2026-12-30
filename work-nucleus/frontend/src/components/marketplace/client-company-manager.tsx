"use client";

import { useState, type ReactNode } from "react";
import { Building2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import {
  createClientCompany,
  deactivateClientCompany,
  updateClientCompany,
  type ClientCompany,
  type ClientCompanyKind,
} from "@/lib/client-companies-api";
import type { EmployerRecord } from "@/hooks/use-client-companies";
import { COMPANY_SIZE_OPTIONS, getOrganizationIndustryOptions } from "@/lib/organization-utils";

export const EMPLOYER_SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600";

const TEXTAREA_CLASS =
  "w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-y";

const EDITABLE_FIELDS = [
  "name",
  "internalCode",
  "industry",
  "location",
  "website",
  "companySize",
  "description",
  "contactName",
  "contactPhone",
  "contactEmail",
  "internalNotes",
] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];

async function fetchToken(): Promise<string> {
  const res = await fetch("/api/auth/token");
  const json = await res.json();
  return json.accessToken;
}

function LabelledField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
        {label}
      </span>
      {children}
    </label>
  );
}

interface ClientCompanyFormProps {
  kind: ClientCompanyKind;
  /** The record to edit. Leave out to add a new one. */
  record?: EmployerRecord;
  /** Values to start a new record with. The user can change them before saving. */
  initial?: Partial<Record<EditableField, string>>;
  /** Partner agency a new client belongs to. */
  parentId?: string | null;
  onSaved: (record: ClientCompany) => void;
  onCancel: () => void;
}

/** Adds or edits one client company or partner agency. */
export function ClientCompanyForm({
  kind,
  record,
  initial,
  parentId,
  onSaved,
  onCancel,
}: ClientCompanyFormProps) {
  const [values, setValues] = useState(
    () =>
      Object.fromEntries(
        EDITABLE_FIELDS.map((field) => [field, record?.[field] ?? initial?.[field] ?? ""]),
      ) as Record<EditableField, string>,
  );
  const [saving, setSaving] = useState(false);

  const isAgency = kind === "PARTNER_AGENCY";
  const kindLabel = isAgency ? "Partner Agency" : "Hiring Client Company";
  // Only what changed is sent, so an edit can't overwrite a field someone else just updated.
  const changes = Object.fromEntries(
    EDITABLE_FIELDS.filter(
      (field) => values[field].trim() !== (record?.[field] ?? "").trim(),
    ).map((field) => [field, values[field].trim() || null]),
  );

  const bind = (field: EditableField) => ({
    value: values[field],
    onChange: (e: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [field]: e.target.value })),
  });
  const sizeOptions: string[] = [...COMPANY_SIZE_OPTIONS];
  if (record?.companySize && !sizeOptions.includes(record.companySize)) {
    sizeOptions.unshift(record.companySize);
  }

  const handleSave = async () => {
    const name = values.name.trim();
    if (!name) {
      toast.error(isAgency ? "Enter a partner agency name." : "Enter a client company name.");
      return;
    }
    setSaving(true);
    try {
      const token = await fetchToken();
      const saved = record
        ? await updateClientCompany(token, record.id, changes)
        : await createClientCompany(token, { kind, parentId: parentId || null, ...changes, name });
      toast.success(
        record
          ? `Saved "${saved.name}".`
          : `Added ${isAgency ? "partner agency" : "client company"} "${saved.name}".`,
      );
      onSaved(saved);
    } catch (err: any) {
      toast.error(err?.message || "Could not save company profile.");
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/30 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
          <Building2 className="h-3.5 w-3.5" />
          {record ? "Edit" : "New"} {kindLabel}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          aria-label={record ? "Cancel editing company" : "Cancel creating company"}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {record && (
        <p className="text-[11px] text-slate-600 dark:text-slate-400">
          {isAgency
            ? "Candidates and scouts only see the name, on jobs with the “Posted via” badge."
            : "Live jobs that don’t hide this client are updated as soon as you save."}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <LabelledField label="Name">
          <Input
            {...bind("name")}
            placeholder={isAgency ? "e.g. DENSi Nexus / FundsIndia / Vismay" : "e.g. Morag Finserve"}
          />
        </LabelledField>
        <LabelledField label="Internal code (hidden)">
          <Input {...bind("internalCode")} placeholder="e.g. CLT-0004" />
        </LabelledField>
        {(record || !isAgency) && (
          <>
            <LabelledField label="Industry">
              <select {...bind("industry")} className={EMPLOYER_SELECT_CLASS}>
                <option value="">Not set</option>
                {getOrganizationIndustryOptions(record?.industry).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </LabelledField>
            <LabelledField label="Headquarters">
              <Input {...bind("location")} placeholder="e.g. Mumbai" />
            </LabelledField>
            <LabelledField label="Website">
              <Input {...bind("website")} placeholder="https://..." />
            </LabelledField>
            <LabelledField label="Company size">
              <select {...bind("companySize")} className={EMPLOYER_SELECT_CLASS}>
                <option value="">Not set</option>
                {sizeOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </LabelledField>
            <div className="md:col-span-2">
              <LabelledField label="About this company">
                <textarea
                  {...bind("description")}
                  rows={2}
                  placeholder={
                    isAgency
                      ? undefined
                      : "Public-safe description (hidden automatically when 'Hide client identity' is on)"
                  }
                  className={TEXTAREA_CLASS}
                />
              </LabelledField>
            </div>
          </>
        )}
        <LabelledField label="SPOC name (hidden)">
          <Input {...bind("contactName")} />
        </LabelledField>
        <LabelledField label="SPOC phone (hidden)">
          <Input {...bind("contactPhone")} />
        </LabelledField>
        <LabelledField label="SPOC email (hidden)">
          <Input {...bind("contactEmail")} type="email" />
        </LabelledField>
        <div className="md:col-span-2">
          <LabelledField label="Internal notes (hidden)">
            <textarea {...bind("internalNotes")} rows={2} className={TEXTAREA_CLASS} />
          </LabelledField>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving || (Boolean(record) && Object.keys(changes).length === 0)}
          onClick={handleSave}
          className="bg-emerald-700 hover:bg-emerald-800 text-white"
        >
          {saving ? "Saving..." : record ? "Save changes" : "Save & Select"}
        </Button>
      </div>
    </div>
  );
}

interface ClientCompanyListProps {
  records: EmployerRecord[];
  onEdit: (record: EmployerRecord) => void;
  onChanged: (record: ClientCompany) => void;
}

/** Every client and agency, with edit and deactivate / reactivate. */
export function ClientCompanyList({ records, onEdit, onChanged }: ClientCompanyListProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggleActive = async (record: EmployerRecord) => {
    setBusyId(record.id);
    try {
      const token = await fetchToken();
      const reactivating = record.isActive === false;
      onChanged(
        reactivating
          ? await updateClientCompany(token, record.id, { isActive: true })
          : await deactivateClientCompany(token, record.id),
      );
      toast.success(
        reactivating
          ? `Reactivated ${record.name}.`
          : `Deactivated ${record.name}. Jobs already using it stay as they are.`,
      );
    } catch (err: any) {
      toast.error(err?.message || `Could not update ${record.name}.`);
    } finally {
      setBusyId(null);
    }
  };

  const describe = (record: EmployerRecord) => {
    const isAgency = record.kind === "PARTNER_AGENCY";
    const jobs = isAgency ? record._count?.agencyMandates : record._count?.clientMandates;
    return [
      isAgency ? "Agency" : "Client",
      records.find((other) => other.id === record.parentId)?.name,
      record.internalCode,
      jobs ? `${jobs} job${jobs === 1 ? "" : "s"}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <ul
      aria-label="Clients and agencies"
      className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800"
    >
      {records.map((record) => (
        <li key={record.id} className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">
              {record.name}
              {record.isActive === false && (
                <span className="ml-2 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Inactive
                </span>
              )}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {describe(record)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => onEdit(record)}
              aria-label={`Edit ${record.name}`}
              className="text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => toggleActive(record)}
              disabled={busyId !== null}
              aria-label={`${record.isActive === false ? "Reactivate" : "Deactivate"} ${record.name}`}
              className="text-slate-600 dark:text-slate-400 hover:underline disabled:opacity-50"
            >
              {record.isActive === false ? "Reactivate" : "Deactivate"}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
