import { NextRequest, NextResponse } from "next/server";
import { auth0 } from "@/lib/auth0";
import { getApiUrl } from "@/lib/api-url";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const session = await auth0.getSession();
    if (!session) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { token: accessToken } = await auth0.getAccessToken();
    const body = await req.json().catch(() => ({}));
    const text = typeof body?.text === "string" ? body.text.slice(0, 200000) : "";
    const role = body?.role === "recruiter" ? "recruiter" : "candidate";

    if (!text.trim()) {
      return NextResponse.json(
        { error: "Could not extract text from PDF." },
        { status: 400 },
      );
    }

    const apiUrl = getApiUrl();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    };

    if (role === "recruiter") {
      const analyzeRes = await fetch(`${apiUrl}/api/v1/recruiter/analyze-resume`, {
        method: "POST",
        headers,
        body: JSON.stringify({ text }),
      });

      if (analyzeRes.ok) {
        const analyzed = await analyzeRes.json().catch(() => ({}));
        return NextResponse.json(analyzed);
      }

      // Safe rolling-deploy fallback if backend hasn't rolled the new route yet
      if (analyzeRes.status !== 404) {
        const errData = await analyzeRes.json().catch(() => ({}));
        return NextResponse.json(
          { error: errData?.message || "Failed to analyze scout resume" },
          { status: analyzeRes.status },
        );
      }

      const fallbackRes = await fetch(
        `${apiUrl}/api/v1/candidate/profile/parse-resume`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ text }),
        },
      );
      const fallbackData = await fallbackRes.json().catch(() => ({}));
      if (!fallbackRes.ok) {
        return NextResponse.json(
          { error: fallbackData?.message || "Failed to parse resume" },
          { status: fallbackRes.status },
        );
      }
      return NextResponse.json({
        parsedProfile: fallbackData,
        scoutEvaluation: null,
      });
    }

    const parseRes = await fetch(
      `${apiUrl}/api/v1/candidate/profile/parse-resume`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ text }),
      },
    );
    const parsedData = await parseRes.json().catch(() => ({}));
    if (!parseRes.ok) {
      return NextResponse.json(
        { error: parsedData?.message || "Failed to parse resume" },
        { status: parseRes.status },
      );
    }

    return NextResponse.json({ parsedProfile: parsedData });
  } catch (err: any) {
    console.error("[Onboarding Parse Resume API] Error:", err?.message);
    return NextResponse.json(
      { error: "Unable to parse resume right now." },
      { status: 500 },
    );
  }
}
