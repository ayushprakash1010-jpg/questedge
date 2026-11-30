import { proxySupportJson } from "@/lib/bff-auth";

export async function POST() {
  return proxySupportJson("/api/v1/support/external-jobs/sync", {
    method: "POST",
    allowedRoles: ["SUPPORT_ADMIN"],
    fallbackError: "Failed to trigger market sync",
  });
}

export async function GET() {
  return proxySupportJson("/api/v1/support/external-jobs/sync-status", {
    fallbackError: "Failed to get sync status",
  });
}
