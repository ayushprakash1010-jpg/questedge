import { NextRequest, NextResponse } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> | { userId: string } },
) {
  const { userId } = await Promise.resolve(params);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
  return proxySupportJson(
    `/api/v1/support/users/${encodeURIComponent(userId)}/support-role`,
    {
      method: "PATCH",
      body,
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to update support portal role",
    },
  );
}
