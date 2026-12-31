const assert = require("node:assert/strict");
const { afterEach, describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { getProxyHeaders, getVisitorHeaders } = load("lib/api-url.ts");

describe("getVisitorHeaders", () => {
  afterEach(() => {
    delete process.env.PROXY_SHARED_SECRET;
  });

  test("names the visitor only once the shared secret is set", () => {
    const request = new Headers({ "x-vercel-forwarded-for": "203.0.113.7" });
    assert.deepEqual(getVisitorHeaders(request), {});

    process.env.PROXY_SHARED_SECRET = " shared-secret ";
    const expected = { "X-Proxy-Secret": "shared-secret", "X-Visitor-IP": "203.0.113.7" };
    assert.deepEqual(getVisitorHeaders(request), expected);
    const signedIn = { headers: request, cookies: { get: () => undefined } };
    assert.deepEqual(getProxyHeaders(signedIn, "token"), {
      Authorization: "Bearer token",
      ...expected,
    });
  });

  test("never trusts an address the visitor could have written", () => {
    process.env.PROXY_SHARED_SECRET = "shared-secret";
    const forged = new Headers({ "x-forwarded-for": "198.51.100.1", "x-visitor-ip": "198.51.100.1" });
    assert.deepEqual(getVisitorHeaders(forged), {});
    assert.deepEqual(getVisitorHeaders(undefined), {});
  });
});
