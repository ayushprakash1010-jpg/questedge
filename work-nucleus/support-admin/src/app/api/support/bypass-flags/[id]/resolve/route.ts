import { NextRequest, NextResponse } from "next/server";
import { isMockMode, handleMockRequest } from "@/lib/mock/router";
import { proxySupportJson } from "@/lib/bff-auth";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  const { id } = await Promise.resolve(params);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (isMockMode()) {
    const mock = handleMockRequest(
      "PATCH",
      `/api/support/bypass-flags/${id}/resolve`,
      req.nextUrl.searchParams,
      body,
    );
    if (mock) return mock;
  }

  return proxySupportJson(
    `/api/v1/support/bypass-flags/${encodeURIComponent(id)}/resolve`,
    {
      method: "PATCH",
      body,
      allowedRoles: ["SUPPORT_ADMIN"],
      fallbackError: "Failed to resolve bypass flag",
    },
  );
}
