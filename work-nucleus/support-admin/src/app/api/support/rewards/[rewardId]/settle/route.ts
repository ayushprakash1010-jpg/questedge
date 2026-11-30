import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ rewardId: string }> | { rewardId: string } },
) {
  const { rewardId } = await Promise.resolve(params);
  const body = await req.json().catch(() => ({}));
  return proxySupportJson(
    `/api/v1/support/rewards/${encodeURIComponent(rewardId)}/settle`,
    {
      method: "PATCH",
      body,
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to settle reward",
    },
  );
}
