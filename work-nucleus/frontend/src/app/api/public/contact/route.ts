import { NextRequest, NextResponse } from "next/server";
import { forwardUpstreamResponse, getApiUrl, getVisitorHeaders } from "@/lib/api-url";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 20_000;

export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    if (!raw || raw.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { message: "Invalid contact submission payload." },
        { status: 400 },
      );
    }

    let parsed: Record<string, unknown>;
    try {
      const value = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return NextResponse.json(
          { message: "Invalid contact submission payload." },
          { status: 400 },
        );
      }
      parsed = value as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { message: "Invalid JSON payload." },
        { status: 400 },
      );
    }

    const payload = {
      reason: parsed.reason,
      firstName: parsed.firstName,
      lastName: parsed.lastName,
      email: parsed.email,
      message: parsed.message,
      ...(typeof parsed.website === "string" ? { website: parsed.website } : {}),
    };

    const res = await fetch(`${getApiUrl()}/api/v1/public/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getVisitorHeaders(req.headers) },
      body: JSON.stringify(payload),
    });

    return forwardUpstreamResponse(res, "Failed to send message");
  } catch {
    return NextResponse.json(
      { message: "Unable to send your message right now. Please try again." },
      { status: 500 },
    );
  }
}
