import { NextRequest, NextResponse } from "next/server";
import { auth0 } from "@/lib/auth0";
import {
  forwardUpstreamResponse,
  getApiUrl,
  getProxyHeaders,
  isValidId,
} from "@/lib/api-url";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    if (!isValidId(params.id)) {
      return NextResponse.json({ error: "Invalid mandate ID" }, { status: 400 });
    }
    const session = await auth0.getSession();
    if (!session) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const { token: accessToken } = await auth0.getAccessToken();
    const formData = await req.formData();

    const res = await fetch(
      `${getApiUrl()}/api/v1/mandates/${encodeURIComponent(params.id)}/candidates`,
      {
        method: "POST",
        headers: getProxyHeaders(req, accessToken),
        body: formData,
      },
    );
    return forwardUpstreamResponse(res, "Failed to add candidate");
  } catch {
    return NextResponse.json(
      { error: "Failed to add candidate" },
      { status: 500 },
    );
  }
}
