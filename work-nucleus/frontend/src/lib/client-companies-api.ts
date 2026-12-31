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

/** A saved company with the same name as another, however it is typed. */
export type SimilarClientCompany = Pick<
  ClientCompany,
  "id" | "kind" | "parentId" | "name" | "location" | "internalCode" | "isActive" | "parent" | "_count"
>;

/** What saving returns. The list is missing until the API is updated. */
export type SavedClientCompany = ClientCompany & { possibleDuplicates?: SimilarClientCompany[] };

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

/** Saved companies with this name, including inactive ones. */
export async function findSimilarClientCompanies(
  token: string,
  params: { name: string; kind: ClientCompanyKind; excludeId?: string },
): Promise<SimilarClientCompany[]> {
  const query = new URLSearchParams({ name: params.name, kind: params.kind });
  if (params.excludeId) query.set("excludeId", params.excludeId);
  return apiClient<SimilarClientCompany[]>(`/api/v1/client-companies/similar?${query}`, { token });
}

/** Moves the duplicate's jobs and notes to the kept company, then deactivates the duplicate. */
export async function mergeClientCompany(
  token: string,
  keptId: string,
  duplicateId: string,
): Promise<ClientCompany & { mergedId: string; movedJobs: number }> {
  return apiClient(`/api/v1/client-companies/${keptId}/merge`, {
    token,
    method: "POST",
    body: JSON.stringify({ duplicateId }),
  });
}

export async function createClientCompany(
  token: string,
  payload: CreateClientCompanyPayload,
): Promise<SavedClientCompany> {
  return apiClient<SavedClientCompany>("/api/v1/client-companies", {
    token,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateClientCompany(
  token: string,
  id: string,
  payload: Partial<CreateClientCompanyPayload> & { isActive?: boolean },
): Promise<SavedClientCompany> {
  return apiClient<SavedClientCompany>(`/api/v1/client-companies/${id}`, {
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
