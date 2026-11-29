import { NextResponse } from "next/server";
import { getApiUrl } from "@/lib/api-url";
import { forwardBackendJson, requireSupportSession } from "@/lib/bff-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET() {
  const auth = await requireSupportSession(["SUPPORT_ADMIN"]);
  if (auth instanceof NextResponse) return auth;

  const API_URL = getApiUrl();
  try {
    const res = await fetch(`${API_URL}/api/v1/health`, {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
        Authorization: `Bearer ${auth.token}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    return forwardBackendJson(res, "Health check failed", NO_CACHE_HEADERS);
  } catch (e: any) {
    return NextResponse.json(
      { status: "down", error: e?.message || "Health check failed" },
      { status: 503, headers: NO_CACHE_HEADERS },
    );
  }
}
