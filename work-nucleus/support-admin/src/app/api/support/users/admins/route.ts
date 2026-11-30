import { NextRequest, NextResponse } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
  return proxySupportJson("/api/v1/support/users/admins", {
    method: "POST",
    body,
    allowedRoles: ["SUPPORT_ADMIN"],
    fallbackError: "Failed to add support admin",
  });
}
