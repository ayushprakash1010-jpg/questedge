import { apiClient } from "@/lib/api";

export type ClientCompanyKind = "CLIENT_COMPANY" | "PARTNER_AGENCY";

export interface ClientCompany {
  id: string;
  orgId: string;
  kind: ClientCompanyKind;
  parentId?: string | null;
  name: string;
  industry?: string | null;
  description?: string | null;
  website?: string | null;
  location?: string | null;
  companySize?: string | null;
  internalCode?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  internalNotes?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  parent?: { id: string; name: string; kind: ClientCompanyKind } | null;
  _count?: { clientMandates: number; agencyMandates: number };
}

export interface CreateClientCompanyPayload {
  kind?: ClientCompanyKind;
  parentId?: string | null;
  name: string;
  industry?: string | null;
  description?: string | null;
  website?: string | null;
  location?: string | null;
  companySize?: string | null;
  internalCode?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  internalNotes?: string | null;
}

export async function listClientCompanies(
  token: string,
  params?: {
    kind?: ClientCompanyKind;
    parentId?: string;
    includeInactive?: boolean;
  },
): Promise<ClientCompany[]> {
  const query = new URLSearchParams();
  if (params?.kind) query.set("kind", params.kind);
  if (params?.parentId) query.set("parentId", params.parentId);
  if (params?.includeInactive) query.set("includeInactive", "true");
  const qs = query.toString();
  return apiClient<ClientCompany[]>(`/api/v1/client-companies${qs ? `?${qs}` : ""}`, {
    token,
  });
}

export async function createClientCompany(
  token: string,
  payload: CreateClientCompanyPayload,
): Promise<ClientCompany> {
  return apiClient<ClientCompany>("/api/v1/client-companies", {
    token,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateClientCompany(
  token: string,
  id: string,
  payload: Partial<CreateClientCompanyPayload> & { isActive?: boolean },
): Promise<ClientCompany> {
  return apiClient<ClientCompany>(`/api/v1/client-companies/${id}`, {
    token,
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deactivateClientCompany(
  token: string,
  id: string,
): Promise<ClientCompany> {
  return apiClient<ClientCompany>(`/api/v1/client-companies/${id}`, {
    token,
    method: "DELETE",
  });
}
