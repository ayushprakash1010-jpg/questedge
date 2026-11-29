import { NextRequest } from "next/server";
import { proxySupportJson } from "@/lib/bff-auth";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> | { sessionId: string } },
) {
  const { sessionId } = await Promise.resolve(params);
  return proxySupportJson(
    `/api/v1/support/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: "GET",
      fallbackError: "Failed to fetch session",
    },
  );
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> | { sessionId: string } },
) {
  const { sessionId } = await Promise.resolve(params);
  return proxySupportJson(
    `/api/v1/support/sessions/${encodeURIComponent(sessionId)}/end`,
    {
      method: "POST",
      fallbackError: "Failed to end session",
    },
  );
}
