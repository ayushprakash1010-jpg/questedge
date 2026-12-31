import { createHash, timingSafeEqual } from 'crypto';
import { isIP } from 'net';

export const PROXY_SECRET_HEADER = 'x-proxy-secret';
export const VISITOR_IP_HEADER = 'x-visitor-ip';

interface IncomingRequest {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}

function readHeader(req: IncomingRequest, name: string): string {
  const value = req.headers?.[name];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

function isSameSecret(sent: string, expected: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(sent), digest(expected));
}

/**
 * The visitor a request is for. Our website calls the API for its visitors, so all of them arrive
 * from the website's own address. It names the visitor in a header, which only counts together with
 * PROXY_SHARED_SECRET. Without the secret on both sides, this is the address that connected.
 */
export function visitorIp(req: IncomingRequest): string {
  const expected = process.env.PROXY_SHARED_SECRET?.trim();
  const sent = readHeader(req, PROXY_SECRET_HEADER);
  const claimed = readHeader(req, VISITOR_IP_HEADER);
  if (expected && sent && isIP(claimed) && isSameSecret(sent, expected)) return claimed;
  return req.ip || 'unknown';
}
