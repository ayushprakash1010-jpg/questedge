import { NextRequest, NextResponse } from "next/server";
import { auth0 } from "@/lib/auth0";
import { forwardUpstreamResponse, getApiUrl, getProxyHeaders } from "@/lib/api-url";

export const dynamic = "force-dynamic";

const VALID_PORTALS = new Set(["COMPANY", "RECRUITER", "CANDIDATE"]);

export async function GET(req: NextRequest) {
  try {
    const session = await auth0.getSession();
    if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    const { token: accessToken } = await auth0.getAccessToken();

    const q = req.nextUrl.searchParams.get("q") || "";
    const portal = (req.nextUrl.searchParams.get("portal") || "").toUpperCase();
    const headers = getProxyHeaders(req, accessToken);
    if (VALID_PORTALS.has(portal)) {
      headers["X-Portal-Role"] = portal;
      headers["X-Demo-Role"] = portal;
    }

    const res = await fetch(
      `${getApiUrl()}/api/v1/search?q=${encodeURIComponent(q)}`,
      { headers },
    );
    return forwardUpstreamResponse(res, "Search failed");
  } catch {
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
