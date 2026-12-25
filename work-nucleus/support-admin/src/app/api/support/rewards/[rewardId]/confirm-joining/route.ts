import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ rewardId: string }> | { rewardId: string } },
) {
  const { rewardId } = await Promise.resolve(params);
  const body = await req.json().catch(() => ({}));
  return proxySupportJson(
    `/api/v1/rewards/${encodeURIComponent(rewardId)}/confirm-joining`,
    {
      method: "POST",
      body,
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to save the joining date",
    },
  );
}
