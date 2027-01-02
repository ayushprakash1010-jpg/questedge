// Error reports go to Sentry without personal data or secrets, and only for real problems.
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const load = require("./load-ts.cjs");
const nextConfig = require("../next.config.js");

// Node would pick the server half of this package. The website only uses the browser half.
const resolveDefault = Module._resolveFilename;
Module._resolveFilename = function resolve(request, ...rest) {
  const browserHalf = "../node_modules/@sentry/nextjs/build/cjs/index.client.js";
  return request === "@sentry/nextjs"
    ? path.join(__dirname, browserHalf)
    : resolveDefault.call(this, request, ...rest);
};

const { createEventFilter } = load("lib/monitoring/filter-event.ts");
const scrubbers = {
  website: load("lib/monitoring/scrub-event.ts"),
  API: load("../../backend/src/common/monitoring/scrub-event.ts"),
};

const HEX = "a1b2c3d4".repeat(8);
const UUID = "3f2b8c1e-5d4a-4b6f-9c7e-1a2b3c4d5e6f";
const JWT = [`eyJ${"a".repeat(12)}`, "b".repeat(12), "c".repeat(12)].join(".");
const SITE = "https://app.example.com";

const errorEvent = (value, { type = "Error", filename = `${SITE}/_next/static/a.js` } = {}) => ({
  exception: { values: [{ type, value, stacktrace: { frames: [{ filename }] } }] },
});

// First, before another test loads Sentry
test("without a DSN Sentry is not even loaded", async () => {
  const { startMonitoring, reportPageError } = load("lib/monitoring/report-error.ts");
  globalThis.window = {};
  try {
    startMonitoring();
    reportPageError(new Error("x"));
    await new Promise(setImmediate);
  } finally {
    delete globalThis.window;
  }
  const loaded = Object.keys(require.cache).filter((file) => /sentry-client|@sentry/.test(file));
  assert.deepEqual(loaded, []);
});

for (const [name, { scrubText, scrubEvent, scrubBreadcrumb }] of Object.entries(scrubbers)) {
  test(`${name}: removes contact details, secrets and query strings from texts`, () => {
    const examples = [
      ["Mail to asha.rao@example.co.in failed", "Mail to [redacted] failed"],
      ["/users/asha%40example.com", "/users/[redacted]"],
      ["Call 98765 43210, +91-98765-43210 or 919876543210", "Call [redacted], [redacted] or [redacted]"],
      ["Bearer abc.def was refused", "Bearer [redacted] was refused"],
      [`Invalid: ${JWT}`, "Invalid: [redacted]"],
      ['{"apiKey": "abc123"}', '{"apiKey": "[redacted]"}'],
      [`Copied ${HEX}`, "Copied [redacted]"],
      [`${SITE}/jobs?q=asha&page=2`, `${SITE}/jobs?[redacted]`],
      ["resumes/42/Asha Rao CV.pdf is missing", "resumes/42[redacted] is missing"],
    ];
    for (const [text, expected] of examples) assert.equal(scrubText(text), expected);
  });

  test(`${name}: keeps what helps to find the problem`, () => {
    for (const text of [
      `Record ${UUID} not found`,
      "Cannot read properties of undefined (reading 'name')",
      "Request failed after 1767330000000 ms with status 503",
    ]) {
      assert.equal(scrubText(text), text);
    }
  });

  test(`${name}: removes the token from every kind of private link`, async () => {
    // The same list that keeps these pages out of search engines
    const privatePages = (await nextConfig.headers())
      .filter(({ headers }) => headers.some(({ key }) => key === "X-Robots-Tag"))
      .map(({ source }) => source.replace(":path*", ""));
    assert.equal(privatePages.length, 9);
    for (const page of privatePages) {
      for (const token of [HEX, UUID, "short-token"]) {
        assert.equal(scrubText(`${SITE}${page}${token}`), `${SITE}${page}[redacted]`);
        const inside = `${SITE}/login/${encodeURIComponent(page + token)}`;
        assert.ok(!scrubText(inside).includes(token), inside);
      }
    }
  });

  test(`${name}: cleans every part of a report`, () => {
    const cleaned = scrubEvent({
      ...errorEvent("No offer for asha@example.com", { filename: `${SITE}/offer/${HEX}` }),
      event_id: HEX.slice(0, 32),
      contexts: { trace: { trace_id: HEX.slice(0, 32) } },
      user: { email: "asha@example.com", ip_address: "203.0.113.7" },
      extra: { form: { name: "Asha Rao" } },
      tags: { resetToken: "secret-value" },
      request: {
        url: `${SITE}/consent/${HEX}?email=asha@example.com`,
        query_string: "email=asha@example.com",
        cookies: { session: "secret-value" },
        data: { name: "Asha Rao" },
        headers: {
          Authorization: "Bearer secret-value",
          Cookie: "a=secret-value",
          "x-api-key": "secret-value",
          "User-Agent": "Example/1.0",
        },
      },
      breadcrumbs: [
        { category: "console", message: "Asha Rao" },
        { category: "navigation", data: { from: `/offer/${HEX}`, to: "/jobs" } },
        { category: "fetch", data: { url: "/api/x?name=Asha", status_code: 500, body: "Asha Rao" } },
      ],
    });
    assert.equal(cleaned.event_id, HEX.slice(0, 32));
    assert.equal(cleaned.contexts.trace.trace_id, HEX.slice(0, 32));
    assert.deepEqual(cleaned.request, {
      url: `${SITE}/consent/[redacted]?[redacted]`,
      headers: { "User-Agent": "Example/1.0" },
    });
    assert.deepEqual(cleaned.breadcrumbs, [
      { category: "navigation", data: { from: "/offer/[redacted]", to: "/jobs" } },
      { category: "fetch", data: { url: "/api/x?[redacted]", status_code: 500 } },
    ]);
    const rest = JSON.stringify({ ...cleaned, event_id: "", contexts: {} });
    for (const secret of ["asha", "Asha", "203.0.113.7", "secret-value", HEX]) {
      assert.ok(!rest.includes(secret), secret);
    }
    assert.equal(scrubBreadcrumb({ category: "console", message: "anything" }), null);
  });
}

test("reports a crash and a 5xx, but not what is expected", () => {
  const isSent = (originalException, event = errorEvent(originalException.message)) =>
    createEventFilter()(event, { originalException }) !== null;
  const withStatus = (status) => Object.assign(new Error("API error"), { status });
  const named = (name) => Object.assign(new Error("Stopped"), { name });

  assert.ok(isSent(new TypeError("Cannot read properties of undefined (reading 'name')")));
  for (const status of [500, 502, 503]) assert.ok(isSent(withStatus(status)), status);

  for (const status of [400, 401, 403, 404, 409, 429]) assert.ok(!isSent(withStatus(status)), status);
  for (const name of ["AbortError", "TimeoutError", "ConnectionError"]) {
    assert.ok(!isSent(named(name)), name);
  }
  for (const message of [
    "Failed to fetch",
    "NetworkError when attempting to fetch resource.",
    "Load failed",
  ]) {
    assert.ok(!isSent(new TypeError(message)), message);
  }
  for (const scheme of ["chrome-extension", "moz-extension", "safari-web-extension"]) {
    const event = errorEvent("x is not defined", { filename: `${scheme}://abc/inject.js` });
    assert.ok(!isSent(new Error("x is not defined"), event), scheme);
  }
});

test("sends the same error once per page load, and five at most", () => {
  const filter = createEventFilter();
  const send = (message) => filter(errorEvent(message), { originalException: new Error(message) });
  assert.ok(send("First"));
  assert.equal(send("First"), null);
  const others = ["a", "b", "c", "d", "e", "f"].filter((letter) => send(`Error ${letter}`));
  assert.equal(others.length, 4);
});

test("Sentry itself sends errors only, and nothing about the visitor", async () => {
  const sentry = require("@sentry/nextjs");
  const { sentryOptions, capturePageError } = load("lib/monitoring/sentry-client.ts");
  const options = sentryOptions("https://examplepublickey@o0.ingest.de.sentry.io/0");
  assert.equal(options.tracesSampleRate, 0);
  assert.equal(options.replaysSessionSampleRate, 0);
  assert.equal(options.replaysOnErrorSampleRate, 0);
  assert.equal(options.defaultIntegrations, false);
  const { userInfo, cookies, httpBodies, urlQueryParams } = options.dataCollection;
  assert.deepEqual([userInfo, cookies, httpBodies, urlQueryParams], [false, false, [], false]);
  const names = options.integrations.map((integration) => integration.name).join();
  assert.doesNotMatch(names, /Replay|Tracing|Session|Console|Feedback|Profiling/);

  const call = { category: "fetch", data: { url: "/api/jobs" } };
  assert.deepEqual(options.beforeBreadcrumb(call, { input: ["/api/jobs?q=asha"] }), call);
  assert.equal(options.beforeBreadcrumb(call, { input: ["/jobs?_rsc=1abc"] }), null);

  // Reports go into a list instead of to Sentry
  const sent = [];
  sentry.init({
    ...options,
    transport: () =>
      sentry.createTransport({ recordDroppedEvent() {} }, async ({ body }) => {
        sent.push(String(body));
        return { statusCode: 200 };
      }),
  });
  capturePageError(Object.assign(new Error("Mail to asha@example.com"), { digest: "123" }));
  sentry.captureException(Object.assign(new Error("Not found"), { status: 404 }));
  sentry.captureException(Object.assign(new Error("Server error"), { status: 500 }));
  await sentry.flush(1000);
  await sentry.close();

  const reports = sent.map((envelope) => envelope.split("\n").slice(1).map((line) => JSON.parse(line)));
  assert.deepEqual(reports.map(([item]) => item.type), ["event", "event"]);
  const [[, page], [, server]] = reports;
  assert.equal(page.exception.values[0].value, "Mail to [redacted]");
  assert.deepEqual(page.tags, { digest: "123" });
  assert.equal(server.exception.values[0].value, "Server error");
  assert.ok(!("user" in page));
  assert.equal(page.sdk.settings.infer_ip, "never", "Sentry must not save the visitor's IP address");
});
