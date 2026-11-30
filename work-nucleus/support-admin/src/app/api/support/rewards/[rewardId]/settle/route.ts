import { NextRequest, NextResponse } from "next/server";
import { auth0 } from "@/lib/auth0";
import { getApiUrl } from "@/lib/api-url";

const API_URL = getApiUrl();

export async function PATCH(
  req: NextRequest,
  { params }: { params: { rewardId: string } },
) {
  try {
    const session = await auth0.getSession();
    if (!session) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const { token } = await auth0.getAccessToken();
    const body = await req.json().catch(() => ({}));
    const res = await fetch(
      `${API_URL}/api/v1/support/rewards/${encodeURIComponent(params.rewardId)}/settle`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const data = await res.json().catch(() => ({ error: "Settlement failed" }));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: "Failed to settle reward" }, { status: 500 });
  }
}
