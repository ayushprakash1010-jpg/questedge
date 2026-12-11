import { NextRequest, NextResponse } from "next/server";
import { auth0 } from "@/lib/auth0";
import { getApiUrl } from "@/lib/api-url";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await auth0.getSession();
    if (!session) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { token: accessToken } = await auth0.getAccessToken();
    const incoming = await req.formData();
    const targetParam = req.nextUrl.searchParams.get("target");
    const target = targetParam === "recruiter" ? "recruiter" : "candidate";

    const apiUrl = getApiUrl();
    const endpoint =
      target === "recruiter"
        ? `${apiUrl}/api/v1/recruiter/profile/upload-resume`
        : `${apiUrl}/api/v1/candidate/profile/upload-resume`;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };
    if (session.user?.email) {
      headers["X-User-Email"] = session.user.email;
    }
    if (session.user?.name) {
      headers["X-User-Name"] = session.user.name;
    }

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers,
      body: incoming,
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json(
        { error: data?.message || "Resume upload failed" },
        { status: upstream.status },
      );
    }

    return NextResponse.json(data);
  } catch (err: any) {
    console.error("[Onboarding Upload Resume API] Error:", err?.message);
    return NextResponse.json(
      { error: "Unable to upload resume right now." },
      { status: 500 },
    );
  }
}
