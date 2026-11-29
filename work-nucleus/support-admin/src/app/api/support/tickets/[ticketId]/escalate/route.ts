import { NextRequest, NextResponse } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ ticketId: string }> | { ticketId: string } },
) {
  const { ticketId } = await Promise.resolve(params);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.level !== "string" || typeof body.reason !== "string" || !body.reason.trim()) {
    return NextResponse.json(
      { error: "Escalation level and reason are required" },
      { status: 400 },
    );
  }

  return proxySupportJson(
    `/api/v1/support/tickets/${encodeURIComponent(ticketId)}/escalate`,
    {
      method: "POST",
      body: { level: body.level, reason: body.reason.trim() },
      fallbackError: "Failed to escalate ticket",
    },
  );
}
