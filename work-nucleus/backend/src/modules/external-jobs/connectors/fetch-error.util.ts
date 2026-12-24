/**
 * Explains a failed request with the reason the job site gave, for the log and the admin page:
 * "HTTP 403: Undeclared referrer" instead of "Request failed with status code 403".
 */
export function describeFetchError(err: any): string {
  const status = err?.response?.status;
  if (!status) return err?.message || 'Unknown error';
  const body = err.response.data;
  const reason = body?.error ?? body?.message;
  return typeof reason === 'string' ? `HTTP ${status}: ${reason.slice(0, 200)}` : `HTTP ${status}`;
}

/** True when the site refuses our key, our plan or the address itself: other searches fail as well. */
export function isRefused(err: any): boolean {
  return [401, 403, 404].includes(err?.response?.status);
}
