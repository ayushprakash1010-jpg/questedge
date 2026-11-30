import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({ batchSize: 30 }));
  return proxySupportJson("/api/v1/support/external-jobs/verify-urls", {
    method: "POST",
    body,
    allowedRoles: ["SUPPORT_ADMIN"],
    fallbackError: "Failed to trigger URL verification",
  });
}
