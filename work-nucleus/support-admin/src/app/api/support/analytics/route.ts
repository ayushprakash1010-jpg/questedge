import { NextRequest, NextResponse } from "next/server";
import { getApiUrl } from "@/lib/api-url";
import { forwardBackendJson, requireSupportSession } from "@/lib/bff-auth";

const API_URL = getApiUrl();

const ALLOWED_ANALYTICS_TYPES = new Set([
  "ticket-volume",
  "response-time",
  "sla-compliance",
  "org-health",
  "rep-performance",
]);

export async function GET(req: NextRequest) {
  const auth = await requireSupportSession();
  if (auth instanceof NextResponse) return auth;

  try {
    const type = req.nextUrl.searchParams.get("type") || "ticket-volume";
    if (!ALLOWED_ANALYTICS_TYPES.has(type)) {
      return NextResponse.json({ error: "Invalid analytics type" }, { status: 400 });
    }

    const forwardParams = new URLSearchParams();
    const period = req.nextUrl.searchParams.get("period");
    const groupBy = req.nextUrl.searchParams.get("groupBy");
    if (period) forwardParams.set("period", period);
    if (groupBy) forwardParams.set("groupBy", groupBy);

    const qs = forwardParams.toString();
    const url = `${API_URL}/api/v1/support/analytics/${type}${qs ? `?${qs}` : ""}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
      cache: "no-store",
    });
    return forwardBackendJson(res, "Failed to fetch analytics");
  } catch {
    return NextResponse.json({ error: "Failed to fetch analytics" }, { status: 500 });
  }
}
