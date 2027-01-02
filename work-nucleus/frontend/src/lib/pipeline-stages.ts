import { readResponseError } from "@/lib/api";

/** Saves a change to a hiring plan's stages. Throws with a message to show when it isn't saved. */
export async function saveStages(
  planId: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
  action?: "reorder",
): Promise<void> {
  const query = action ? `?action=${action}` : "";
  const res = await fetch(`/api/hiring-plans/${planId}/stages${query}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readResponseError(res, "The change could not be saved"));
}
