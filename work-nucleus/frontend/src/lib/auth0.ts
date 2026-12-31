import { Auth0Client } from "@auth0/nextjs-auth0/server";
import { finishSignIn } from "@/lib/auth-callback";

// APP_BASE_URL must always resolve to the stable production domain.
// VERCEL_PROJECT_PRODUCTION_URL is Vercel's built-in stable domain env var.
// VERCEL_URL changes per-deployment and must NEVER be used here — it breaks state cookies.
// Final fallback defaults to 'https://questedge.in' to prevent 'state parameter is invalid' errors.
const APP_BASE_URL = (
  process.env.APP_BASE_URL ||
  process.env.AUTH0_BASE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'https://questedge.in')
).trim();

export const auth0 = new Auth0Client({
  domain: (process.env.AUTH0_DOMAIN || process.env.AUTH0_ISSUER_BASE_URL || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, ''),
  clientId: process.env.AUTH0_CLIENT_ID || '',
  clientSecret: process.env.AUTH0_CLIENT_SECRET || '',
  authorizationParameters: {
    audience: process.env.AUTH0_AUDIENCE,
  },
  appBaseUrl: APP_BASE_URL,
  routes: {
    callback: "/auth/callback",
    login: "/auth/login",
    logout: "/auth/logout",
  },
  // Return 204 instead of 401 when unauthenticated so public pages do not trigger
  // SWR error retries or 401 console spam in Incognito/logged-out sessions.
  noContentProfileResponseWhenUnauthenticated: true,
  onCallback: async (error, { returnTo }) => finishSignIn(error, returnTo, APP_BASE_URL),
});
