import { NextRequest, NextResponse } from "next/server";
import {
  forwardUpstreamResponse,
  getApiUrl,
  getVisitorHeaders,
  isValidId,
} from "@/lib/api-url";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { slug: string } }
) {
  try {
    if (!isValidId(params.slug)) {
      return NextResponse.json({ error: "Invalid job slug" }, { status: 400 });
    }
    const formData = await req.formData();
    const kind = req.nextUrl.searchParams.get("kind");
    const encoded = encodeURIComponent(params.slug);
    const targetUrl =
      kind === "hiringPlan"
        ? `${getApiUrl()}/api/v1/public/jobs/${encoded}/apply`
        : `${getApiUrl()}/api/v1/mandates/public/${encoded}/apply`;

    const res = await fetch(targetUrl, {
      method: "POST",
      headers: getVisitorHeaders(req.headers),
      body: formData,
    });

    return forwardUpstreamResponse(res, "Failed to submit application");
  } catch {
    return NextResponse.json(
      { error: "Failed to submit application" },
      { status: 500 }
    );
  }
}
