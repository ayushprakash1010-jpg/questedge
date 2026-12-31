const assert = require("node:assert/strict");
const { afterEach, beforeEach, describe, mock, test } = require("node:test");
const load = require("./load-ts.cjs");

const { finishSignIn } = load("lib/auth-callback.ts");

const BASE = "https://app.example.com/";
const denied = (message, code = "access_denied") => ({
  code: "authorization_error",
  cause: { code, message },
});
const target = (...args) => finishSignIn(...args, BASE).headers.get("location");

describe("finishSignIn", () => {
  let logged;

  beforeEach(() => {
    logged = mock.method(console, "warn", () => {});
  });

  afterEach(() => mock.restoreAll());

  test("sends people who must verify their email to the page that explains it", () => {
    for (const message of [
      "Please verify your email address before signing in.",
      "Email not verified",
      "Verification e-mail sent. Check your inbox.",
    ]) {
      assert.equal(target(denied(message), "/dashboard"), "https://app.example.com/verify-email");
    }
  });

  test("sends every other failure to the general page", () => {
    for (const error of [
      denied("User did not authorize the request"),
      denied("Please verify your email address", "server_error"),
      denied(undefined),
      { code: "invalid_state" },
      { code: "missing_state", cause: null },
      {},
    ]) {
      assert.equal(target(error, "/dashboard"), "https://app.example.com/sign-in-error");
    }
  });

  test("never repeats Auth0's text, which anyone could write into the address", () => {
    const text = "verify email <script>alert(1)</script> person@example.com";
    const response = finishSignIn(denied(text), "/dashboard?email=person@example.com", BASE);
    const everything = JSON.stringify([
      ...response.headers.entries(),
      ...logged.mock.calls.map((call) => call.arguments),
    ]);
    assert.doesNotMatch(everything, /script|person|alert/);
    assert.equal(response.body, null);
  });

  test("returns people to the page they came from, always on our own site", () => {
    assert.equal(target(null, "/offers/1?tab=pdf#sign"), "https://app.example.com/offers/1?tab=pdf#sign");
    assert.equal(target(null, undefined), "https://app.example.com/");
    assert.equal(target(null, "//evil.example/x"), "https://app.example.com/evil.example/x");
  });
});
