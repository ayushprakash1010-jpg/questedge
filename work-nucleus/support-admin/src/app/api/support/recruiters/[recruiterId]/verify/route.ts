import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function PATCH(
  _req: NextRequest,
  { params }: { params: Promise<{ recruiterId: string }> | { recruiterId: string } },
) {
  const { recruiterId } = await Promise.resolve(params);
  return proxySupportJson(
    `/api/v1/support/recruiters/${encodeURIComponent(recruiterId)}/verify`,
    {
      method: "PATCH",
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to verify talent scout",
    },
  );
}
