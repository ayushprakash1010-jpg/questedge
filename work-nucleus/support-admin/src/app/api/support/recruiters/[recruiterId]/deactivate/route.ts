import { NextRequest, NextResponse } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ recruiterId: string }> | { recruiterId: string } },
) {
  const { recruiterId } = await Promise.resolve(params);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  return proxySupportJson(
    `/api/v1/support/recruiters/${encodeURIComponent(recruiterId)}/deactivate`,
    {
      method: "PATCH",
      body,
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to deactivate talent scout",
    },
  );
}
