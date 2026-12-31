import { NextRequest, NextResponse } from "next/server";
import { forwardUpstreamResponse, getApiUrl, getVisitorHeaders } from "@/lib/api-url";

export const dynamic = "force-dynamic";

const ALLOWED_PARAMS = [
  "page",
  "limit",
  "q",
  "location",
  "workModel",
  "department",
  "minReward",
  "sortBy",
  "sortOrder",
] as const;

export async function GET(req: NextRequest) {
  try {
    const outgoing = new URLSearchParams();
    for (const key of ALLOWED_PARAMS) {
      const val = req.nextUrl.searchParams.get(key);
      if (val !== null && val.trim() !== "") {
        outgoing.set(key, val.trim());
      }
    }

    const qs = outgoing.toString();
    const res = await fetch(
      `${getApiUrl()}/api/v1/mandates/public${qs ? `?${qs}` : ""}`,
      {
        headers: getVisitorHeaders(req.headers),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      },
    );

    return forwardUpstreamResponse(res, "Failed to load open roles");
  } catch {
    return NextResponse.json(
      { error: "Failed to load open roles" },
      { status: 502 },
    );
  }
}
