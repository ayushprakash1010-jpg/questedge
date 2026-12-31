import { NextRequest, NextResponse } from "next/server";
import {
  forwardUpstreamResponse,
  getApiUrl,
  getVisitorHeaders,
  isValidId,
} from "@/lib/api-url";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { slug: string } }
) {
  try {
    if (!isValidId(params.slug)) {
      return NextResponse.json({ error: "Invalid job slug" }, { status: 400 });
    }
    const encoded = encodeURIComponent(params.slug);
    const headers = getVisitorHeaders(req.headers);
    const mandateRes = await fetch(
      `${getApiUrl()}/api/v1/mandates/public/${encoded}`,
      { headers, cache: "no-store" },
    );
    if (mandateRes.ok || mandateRes.status !== 404) {
      return forwardUpstreamResponse(mandateRes, "Failed to fetch job");
    }

    const legacyRes = await fetch(
      `${getApiUrl()}/api/v1/public/jobs/${encoded}`,
      { headers, cache: "no-store" },
    );
    return forwardUpstreamResponse(legacyRes, "Failed to fetch job");
  } catch {
    return NextResponse.json({ error: "Failed to fetch job" }, { status: 500 });
  }
}
