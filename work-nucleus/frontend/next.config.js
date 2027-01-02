const isDev = process.env.NODE_ENV === "development";
const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_URL ||
  (isDev ? "http://localhost:3000" : "https://questedge.onrender.com");
const FILE_STORAGE = "https://*.amazonaws.com https://*.r2.cloudflarestorage.com";
const POSTHOG = "https://*.i.posthog.com";
const SENTRY = "https://*.ingest.de.sentry.io https://*.ingest.sentry.io";
// The code editor in assessments loads Monaco from here.
const MONACO_CDN = "https://cdn.jsdelivr.net";

// Report-only: browsers log violations to the console and block nothing. There is no
// report-uri on purpose, because reports would contain the private links below.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${MONACO_CDN} ${POSTHOG}${isDev ? " 'unsafe-eval'" : ""}`,
  `style-src 'self' 'unsafe-inline' ${MONACO_CDN}`,
  `font-src 'self' data: ${MONACO_CDN}`,
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  `connect-src 'self' ${API_ORIGIN} ${POSTHOG} ${SENTRY} ${FILE_STORAGE}${isDev ? " ws:" : ""}`,
  `frame-src 'self' blob: ${FILE_STORAGE}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Content-Security-Policy-Report-Only", value: CONTENT_SECURITY_POLICY },
];

// Pages opened from a private link. Search engines must not list them.
const PRIVATE_LINK_PAGES = [
  "/offer/:path*",
  "/consent/:path*",
  "/bgv/consent/:path*",
  "/joining/:path*",
  "/interview/:path*",
  "/peer-feedback/:path*",
  "/status-check/:path*",
  "/assessment/:path*",
  "/confirm-application/:path*",
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config, { webpack }) => {
    config.resolve.alias.canvas = false;
    // We only use Sentry for errors, so leave its tracing and debug code out of the download
    config.plugins.push(
      new webpack.DefinePlugin({ __SENTRY_TRACING__: false, __SENTRY_DEBUG__: false }),
    );
    return config;
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      ...PRIVATE_LINK_PAGES.map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      })),
    ];
  },
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/array/:path*",
        destination: "https://us-assets.i.posthog.com/array/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
  skipTrailingSlashRedirect: true,
};

module.exports = nextConfig;
