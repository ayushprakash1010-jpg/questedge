"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { readResponseError } from "@/lib/api";
import {
  COMPANY_SIZE_OPTIONS,
  getOrganizationIndustryOptions,
  getSafeExternalUrl,
  type PublicOrganizationProfile,
} from "@/lib/organization-utils";

export interface OrganizationProfileFormValues {
  name: string;
  industry: string;
  website: string;
  location: string;
  companySize: string;
  description: string;
}

export function orgToFormValues(
  org?: PublicOrganizationProfile | null,
): OrganizationProfileFormValues {
  return {
    name: org?.name ?? "",
    industry: org?.industry?.trim() ?? "",
    website: org?.website ?? "",
    location: org?.location ?? "",
    companySize: org?.companySize ?? "",
    description: org?.description ?? "",
  };
}

/**
 * Validates form fields and persists organization profile edits through the admin BFF.
 */
export async function saveOrganizationProfile(
  values: Partial<OrganizationProfileFormValues>,
): Promise<PublicOrganizationProfile> {
  if (values.name !== undefined && !values.name.trim()) {
    throw new Error("Organization name cannot be empty.");
  }
  if (values.website?.trim() && !getSafeExternalUrl(values.website)) {
    throw new Error("Please enter a valid website URL (e.g. https://acme.com).");
  }

  const res = await fetch("/api/admin/organization", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(values),
  });
  if (!res.ok) {
    throw new Error(
      await readResponseError(res, "Failed to update organization profile"),
    );
  }
  return res.json();
}

interface OrganizationProfileFieldsProps {
  values: OrganizationProfileFormValues;
  onChange: (next: OrganizationProfileFormValues) => void;
  showName?: boolean;
  showIndustry?: boolean;
  idPrefix?: string;
}

export function OrganizationProfileFields({
  values,
  onChange,
  showName = true,
  showIndustry = true,
  idPrefix = "org",
}: OrganizationProfileFieldsProps) {
  const update = (key: keyof OrganizationProfileFormValues, val: string) =>
    onChange({ ...values, [key]: val });

  const industryOptions = getOrganizationIndustryOptions(values.industry);

  return (
    <div className="space-y-4">
      {(showName || showIndustry) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {showName && (
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-name`} className="text-xs font-semibold text-slate-700">
                Organization Name
              </Label>
              <Input
                id={`${idPrefix}-name`}
                value={values.name}
                maxLength={160}
                placeholder="e.g. Acme Technologies"
                onChange={(e) => update("name", e.target.value)}
              />
            </div>
          )}
          {showIndustry && (
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-industry`} className="text-xs font-semibold text-slate-700">
                Industry
              </Label>
              <Select
                id={`${idPrefix}-industry`}
                value={values.industry.trim()}
                onChange={(e) => update("industry", e.target.value)}
              >
                <option value="">Select industry</option>
                {industryOptions.map((industry) => (
                  <option key={industry} value={industry}>
                    {industry}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-website`} className="text-xs font-semibold text-slate-700">
          Company Website <span className="font-normal text-slate-400">(Optional)</span>
        </Label>
        <Input
          id={`${idPrefix}-website`}
          value={values.website}
          maxLength={300}
          placeholder="e.g. https://acme.com"
          onChange={(e) => update("website", e.target.value)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-size`} className="text-xs font-semibold text-slate-700">
            Company Size <span className="font-normal text-slate-400">(Optional)</span>
          </Label>
          <Select
            id={`${idPrefix}-size`}
            value={values.companySize}
            onChange={(e) => update("companySize", e.target.value)}
          >
            <option value="">Select company size</option>
            {COMPANY_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-location`} className="text-xs font-semibold text-slate-700">
            Headquarters <span className="font-normal text-slate-400">(Optional)</span>
          </Label>
          <Input
            id={`${idPrefix}-location`}
            value={values.location}
            maxLength={160}
            placeholder="e.g. Bengaluru, India"
            onChange={(e) => update("location", e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${idPrefix}-description`} className="text-xs font-semibold text-slate-700">
            About Organization <span className="font-normal text-slate-400">(Visible to Candidates &amp; Talent Scouts)</span>
          </Label>
          <span className="text-[11px] text-slate-400 tabular-nums">
            {values.description.length}/2000
          </span>
        </div>
        <Textarea
          id={`${idPrefix}-description`}
          rows={4}
          maxLength={2000}
          value={values.description}
          placeholder="Describe what your organization builds, your mission, team culture, and why candidates should join..."
          onChange={(e) => update("description", e.target.value)}
        />
      </div>
    </div>
  );
}
