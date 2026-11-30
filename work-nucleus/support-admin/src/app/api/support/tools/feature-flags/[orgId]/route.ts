import { NextRequest, NextResponse } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ orgId: string }> | { orgId: string } },
) {
  const { orgId } = await Promise.resolve(params);
  return proxySupportJson(`/api/v1/support/tools/feature-flags/${encodeURIComponent(orgId)}`, {
    fallbackError: "Failed to fetch feature flags",
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ orgId: string }> | { orgId: string } },
) {
  const { orgId } = await Promise.resolve(params);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
  return proxySupportJson(`/api/v1/support/tools/feature-flags/${encodeURIComponent(orgId)}`, {
    method: "PATCH",
    body,
    allowedRoles: ["SUPPORT_ADMIN"],
    fallbackError: "Failed to update feature flags",
  });
}
