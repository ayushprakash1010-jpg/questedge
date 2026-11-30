import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  return proxySupportJson(`/api/v1/support/security-log${url.search}`, {
    allowedRoles: ["SUPPORT_ADMIN"],
    fallbackError: "Failed to fetch security log",
  });
}
