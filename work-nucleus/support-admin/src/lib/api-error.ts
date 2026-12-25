/**
 * The readable message in an error response. The backend nests it as
 * `error.message`; our own API routes send `error` as plain text.
 */
export function getApiErrorMessage(body: any, fallback: string): string {
  const message = body?.error?.message ?? body?.message ?? body?.error;
  return typeof message === "string" && message.trim() ? message : fallback;
}
