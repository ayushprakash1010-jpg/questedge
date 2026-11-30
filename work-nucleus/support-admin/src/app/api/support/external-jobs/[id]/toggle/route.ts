import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  const { id } = await Promise.resolve(params);
  const body = await req.json().catch(() => ({}));
  return proxySupportJson(
    `/api/v1/support/external-jobs/${encodeURIComponent(id)}/toggle`,
    {
      method: "PATCH",
      body,
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to toggle job status",
    },
  );
}
