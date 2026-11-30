import { NextRequest, NextResponse } from "next/server";
import { requireSupportSession } from "@/lib/bff-auth";
import { getApiUrl } from "@/lib/api-url";

const API_URL = getApiUrl();

export async function GET(req: NextRequest) {
  const auth = await requireSupportSession(["SUPPORT_ADMIN"]);
  if (auth instanceof NextResponse) return auth;

  try {
    const url = new URL(req.url);
    const res = await fetch(`${API_URL}/api/v1/support/organizations/export${url.search}`, {
      headers: { Authorization: `Bearer ${auth.token}` },
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text();
      return NextResponse.json({ error: text || "Export failed" }, { status: res.status });
    }
    const csv = await res.text();
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": res.headers.get("Content-Disposition") || 'attachment; filename="organizations-export.csv"',
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed" }, { status: 500 });
  }
}
