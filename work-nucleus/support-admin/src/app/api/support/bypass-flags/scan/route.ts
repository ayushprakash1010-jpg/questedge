import { NextRequest } from "next/server";
import { isMockMode, handleMockRequest } from "@/lib/mock/router";
import { proxySupportJson } from "@/lib/bff-auth";

export async function POST(req: NextRequest) {
  if (isMockMode()) {
    const mock = handleMockRequest("POST", "/api/support/bypass-flags/scan", req.nextUrl.searchParams);
    if (mock) return mock;
  }

  return proxySupportJson("/api/v1/support/bypass-flags/scan", {
    method: "POST",
    allowedRoles: ["SUPPORT_ADMIN"],
    fallbackError: "Failed to trigger scan",
  });
}
