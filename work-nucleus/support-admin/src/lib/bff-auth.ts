import { NextResponse } from "next/server";
import { auth0 } from "./auth0";
import { getApiUrl } from "./api-url";
import { getEffectiveSupportRole, type SupportRole } from "./support-role";

export type { SupportRole };

export interface VerifiedSupportSession {
  token: string;
  role?: string;
}

/**
 * Verifies the Auth0 session and, when allowedRoles is provided, checks
 * the caller's backend profile role fail-closed before proxying requests.
 */
export async function requireSupportSession(
  allowedRoles?: SupportRole[],
): Promise<VerifiedSupportSession | NextResponse> {
  try {
    const session = await auth0.getSession();
    if (!session) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { token } = await auth0.getAccessToken();
    if (!token) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    if (!allowedRoles || allowedRoles.length === 0) {
      return { token };
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (session.user?.email) headers["X-User-Email"] = session.user.email;
    if (session.user?.name) headers["X-User-Name"] = session.user.name;

    const meRes = await fetch(`${getApiUrl()}/api/v1/auth/me`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (!meRes.ok) {
      return NextResponse.json(
        { error: "Unable to verify support authorization" },
        { status: meRes.status === 401 ? 401 : 403 },
      );
    }

    const profile = await meRes.json().catch(() => null);
    const effectiveRole = getEffectiveSupportRole(profile);
    if (
      !profile ||
      profile.isProvisioned === false ||
      !effectiveRole ||
      !allowedRoles.includes(effectiveRole)
    ) {
      return NextResponse.json(
        { error: "Forbidden: insufficient support privileges" },
        { status: 403 },
      );
    }

    return { token, role: effectiveRole };
  } catch {
    return NextResponse.json({ error: "Authentication check failed" }, { status: 401 });
  }
}

export async function forwardBackendJson(
  res: Response,
  fallbackError: string,
  extraHeaders?: HeadersInit,
): Promise<NextResponse> {
  const raw = await res.text();
  if (!raw) {
    return NextResponse.json(
      res.ok ? { ok: true } : { error: fallbackError },
      { status: res.status, ...(extraHeaders ? { headers: extraHeaders } : {}) },
    );
  }
  try {
    const data = JSON.parse(raw);
    return NextResponse.json(data, {
      status: res.status,
      ...(extraHeaders ? { headers: extraHeaders } : {}),
    });
  } catch {
    return NextResponse.json(
      { error: res.ok ? "Invalid JSON from upstream service" : fallbackError },
      {
        status: res.ok ? 502 : res.status,
        ...(extraHeaders ? { headers: extraHeaders } : {}),
      },
    );
  }
}

export async function proxySupportJson(
  backendPath: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    allowedRoles?: SupportRole[];
    fallbackError?: string;
  } = {},
): Promise<NextResponse> {
  const auth = await requireSupportSession(options.allowedRoles);
  if (auth instanceof NextResponse) return auth;

  const fallbackError = options.fallbackError ?? "Upstream request failed";
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${auth.token}`,
    };
    const init: RequestInit = {
      method: options.method ?? "GET",
      headers,
      cache: "no-store",
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    const res = await fetch(`${getApiUrl()}${backendPath}`, init);
    return forwardBackendJson(res, fallbackError);
  } catch {
    return NextResponse.json({ error: fallbackError }, { status: 500 });
  }
}
