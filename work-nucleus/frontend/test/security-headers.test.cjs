const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { pathToRegexp } = require("next/dist/compiled/path-to-regexp");

const portals = {
  frontend: require("../next.config.js"),
  "support-admin": require("../../support-admin/next.config.js"),
};

/** The headers a portal sends for a path, matched the way Next matches `source`. */
async function headersFor(config, path) {
  const rules = await config.headers();
  return Object.fromEntries(
    rules
      .filter(({ source }) => pathToRegexp(source).test(path))
      .flatMap(({ headers }) => headers.map(({ key, value }) => [key, value])),
  );
}

for (const [name, config] of Object.entries(portals)) {
  test(`${name}: every page gets the security headers`, async () => {
    for (const path of ["/", "/dashboard", "/offer/abc123"]) {
      const headers = await headersFor(config, path);
      assert.equal(headers["X-Frame-Options"], "DENY");
      assert.equal(headers["X-Content-Type-Options"], "nosniff");
      assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
      assert.match(headers["Content-Security-Policy-Report-Only"], /^default-src 'self'; /);
      assert.ok(!("Content-Security-Policy" in headers), "the policy must only report");
    }
  });
}

test("frontend: pages may send error reports to Sentry", async () => {
  const headers = await headersFor(portals.frontend, "/");
  const connect = /connect-src ([^;]+)/.exec(headers["Content-Security-Policy-Report-Only"])[1];
  for (const host of ["https://*.ingest.de.sentry.io", "https://*.ingest.sentry.io"]) {
    assert.ok(connect.split(" ").includes(host), host);
  }
});

describe("X-Robots-Tag", () => {
  test("keeps private-link pages out of search engines", async () => {
    for (const path of [
      "/offer/abc123",
      "/consent/abc123",
      "/bgv/consent/abc123",
      "/joining/abc123",
      "/interview/abc123/recording-consent",
      "/peer-feedback/abc123",
      "/status-check/abc123",
      "/assessment/abc123",
      "/confirm-application/abc123",
    ]) {
      const headers = await headersFor(portals.frontend, path);
      assert.equal(headers["X-Robots-Tag"], "noindex, nofollow, noarchive", path);
    }
  });

  test("leaves public pages alone", async () => {
    for (const path of ["/", "/jobs", "/jobs/backend-engineer-1234", "/contact", "/offers"]) {
      const headers = await headersFor(portals.frontend, path);
      assert.ok(!("X-Robots-Tag" in headers), path);
    }
  });
});
