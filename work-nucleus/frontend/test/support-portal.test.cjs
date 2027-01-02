// Helpers of the support portal (../support-admin). Its own packages may not be installed here, so
// the two that bff-auth.ts needs are swapped: sign-in for a stand-in, next/server for ours.
const assert = require("node:assert/strict");
const Module = require("node:module");
const { afterEach, beforeEach, describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const PORTAL = "../../support-admin/src/lib";
const auth0 = {};
const loadModule = Module._load;
Module._load = function stub(request, parent, ...rest) {
  if (/support-admin.+bff-auth\.ts$/.test(parent?.filename ?? "")) {
    if (request === "./auth0") return { auth0 };
    if (request === "next/server") return require("next/server");
  }
  return loadModule.call(this, request, parent, ...rest);
};
const { forwardBackendJson, proxySupportJson, requireSupportSession } = load(`${PORTAL}/bff-auth.ts`);
Module._load = loadModule;

const { getApiErrorMessage } = load(`${PORTAL}/api-error.ts`);
const { getEffectiveSupportRole, isSupportAdminProfile, isSupportStaffProfile } = load(
  `${PORTAL}/support-role.ts`,
);

test("support roles are exact, and the support role wins over the company role", () => {
  assert.equal(getEffectiveSupportRole({ role: "SUPPORT_ADMIN", supportRole: "SUPPORT_REP" }), "SUPPORT_REP");
  assert.equal(isSupportAdminProfile({ supportRole: "SUPPORT_ADMIN" }), true);
  assert.equal(isSupportAdminProfile({ supportRole: "SUPPORT_REP" }), false);
  assert.equal(isSupportStaffProfile({ role: "SUPPORT_REP" }), true);
  for (const outsider of [null, undefined, {}, { role: "ADMIN" }, { supportRole: "support_admin" }]) {
    assert.equal(isSupportStaffProfile(outsider), false);
  }
});

test("error messages are readable text or the fallback", () => {
  assert.equal(getApiErrorMessage({ error: { message: "Nested" } }, "Fallback"), "Nested");
  assert.equal(getApiErrorMessage({ error: "Plain" }, "Fallback"), "Plain");
  for (const body of [null, {}, { error: {} }, { message: " " }, { message: ["a"] }]) {
    assert.equal(getApiErrorMessage(body, "Fallback"), "Fallback");
  }
});

describe("support API routes", () => {
  const originalFetch = globalThis.fetch;
  let calls;
  let answer;

  beforeEach(() => {
    calls = [];
    answer = () => Response.json({ supportRole: "SUPPORT_ADMIN" });
    auth0.getSession = async () => ({ user: { email: "rep@example.com", name: "Rep" } });
    auth0.getAccessToken = async () => ({ token: "example" });
    globalThis.fetch = async (url, init) => {
      calls.push({ path: new URL(url).pathname, init });
      return answer(url, init);
    };
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const adminOnly = () => requireSupportSession(["SUPPORT_ADMIN"]);

  test("let in someone with an allowed role", async () => {
    assert.deepEqual(await adminOnly(), { token: "example", role: "SUPPORT_ADMIN" });
    assert.equal(calls[0].path, "/api/v1/auth/me");
  });

  test("turn away anyone who is not signed in, without asking the backend", async () => {
    auth0.getSession = async () => null;
    assert.equal((await adminOnly()).status, 401);
    auth0.getSession = async () => ({ user: {} });
    auth0.getAccessToken = async () => ({ token: "" });
    assert.equal((await adminOnly()).status, 401);
    assert.equal(calls.length, 0);
  });

  test("turn away every other role", async () => {
    for (const profile of [
      { supportRole: "SUPPORT_REP" },
      { supportRole: "SUPPORT_REP", role: "SUPPORT_ADMIN" },
      { role: "ADMIN", userType: "COMPANY_ADMIN" },
      { supportRole: "SUPPORT_ADMIN", isProvisioned: false },
      null,
    ]) {
      answer = () => Response.json(profile);
      assert.equal((await adminOnly()).status, 403, JSON.stringify(profile));
    }
  });

  test("turn people away when the role cannot be checked", async () => {
    for (const [reply, status] of [
      [() => new Response("", { status: 401 }), 401],
      [() => new Response("", { status: 500 }), 403],
      [() => new Response("<html>"), 403],
      [() => Promise.reject(new Error("offline")), 401],
    ]) {
      answer = reply;
      assert.equal((await adminOnly()).status, status);
    }
  });

  test("do not call the backend route when the role check fails", async () => {
    answer = () => Response.json({ supportRole: "SUPPORT_REP" });
    const res = await proxySupportJson("/api/v1/support/refunds", {
      method: "POST",
      body: {},
      allowedRoles: ["SUPPORT_ADMIN"],
    });
    assert.equal(res.status, 403);
    assert.deepEqual(calls.map((call) => call.path), ["/api/v1/auth/me"]);
  });

  test("pass the request and the backend's answer through", async () => {
    answer = (url) =>
      url.endsWith("/auth/me")
        ? Response.json({ supportRole: "SUPPORT_ADMIN" })
        : Response.json({ id: 7 }, { status: 201 });
    const res = await proxySupportJson("/api/v1/support/notes", {
      method: "POST",
      body: { text: "hi" },
      allowedRoles: ["SUPPORT_ADMIN"],
    });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { id: 7 });
    assert.equal(calls[1].init.body, '{"text":"hi"}');
    assert.equal(calls[1].init.headers.Authorization, "Bearer example");
  });

  test("answer with a clear error when the backend cannot be reached", async () => {
    answer = () => Promise.reject(new Error("offline"));
    const res = await proxySupportJson("/api/v1/support/notes", { fallbackError: "Could not load" });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "Could not load" });
  });

  test("turn an empty or broken answer into JSON", async () => {
    const forward = async (body, status) => {
      const res = await forwardBackendJson(new Response(body, { status }), "Failed");
      return [res.status, await res.json()];
    };
    assert.deepEqual(await forward("", 200), [200, { ok: true }]);
    assert.deepEqual(await forward("", 500), [500, { error: "Failed" }]);
    assert.deepEqual(await forward("<html>", 500), [500, { error: "Failed" }]);
    assert.deepEqual(await forward("<html>", 200), [
      502,
      { error: "Invalid JSON from upstream service" },
    ]);
  });
});
