const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-ts.cjs");

const { extractApiErrorMessage, readResponseError } = load("lib/api.ts");
const { forwardUpstreamResponse, isValidId } = load("lib/api-url.ts");
const { formatMandateRewardLabel, getMandateShareUrl } = load("lib/marketplace-api.ts");
const { formatWebsiteDisplay, getOrganizationIndustryOptions, getSafeExternalUrl } = load(
  "lib/organization-utils.ts",
);
const { getSupportPortalRole, isPurePlatformAccount } = load("lib/portal-access.ts");
const { saveStages } = load("lib/pipeline-stages.ts");
const { sanitizeJobDescriptionHtml } = load("lib/sanitize-html.ts");
const { PublicPageBanner } = load("components/hiring-plans/public-page-banner.tsx");

describe("saving a hiring plan's stages", () => {
  const reply = (status, body) => async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  test("gives the reason to show when the server refuses", async (t) => {
    t.mock.method(globalThis, "fetch", reply(404, { message: "Stage not found" }));
    const stage = { name: "Panel", stageType: "HR" };
    await assert.rejects(saveStages("plan-1", "POST", stage), { message: "Stage not found" });
    await assert.rejects(saveStages("plan-1", "PATCH", stage), { message: "Stage not found" });
    await assert.rejects(saveStages("plan-1", "POST", { stageIds: [] }, "reorder"), {
      message: "Stage not found",
    });
  });

  test("always has something to show, also when the server gives no reason", async (t) => {
    t.mock.method(globalThis, "fetch", async () => new Response("", { status: 500 }));
    await assert.rejects(saveStages("plan-1", "POST", {}), /could not be saved/);
  });

  test("sends the change to the right place", async (t) => {
    const send = t.mock.method(globalThis, "fetch", reply(200, {}));
    await saveStages("plan-1", "POST", { name: "Panel" });
    await saveStages("plan-1", "POST", { stageIds: ["a", "b"] }, "reorder");
    const sent = send.mock.calls.map(({ arguments: [url, { method, body }] }) => [url, method, body]);
    assert.deepEqual(sent, [
      ["/api/hiring-plans/plan-1/stages", "POST", '{"name":"Panel"}'],
      ["/api/hiring-plans/plan-1/stages?action=reorder", "POST", '{"stageIds":["a","b"]}'],
    ]);
  });
});

describe("the public link of a hiring plan", () => {
  const url = "https://app.example.com/jobs/abc123";
  const shown = (planStatus) =>
    renderToStaticMarkup(React.createElement(PublicPageBanner, { url, planStatus }));

  test("can be opened and copied while the plan is active", () => {
    assert.match(shown("ACTIVE"), new RegExp(`<a href="${url}"`));
    assert.match(shown("ACTIVE"), /Copy/);
  });

  test("is replaced by the reason while the page is closed", () => {
    const reasons = {
      COMPLETED: /plan is completed\. Reopen the plan/,
      CANCELLED: /plan is cancelled\. Reopen the plan/,
      DRAFT: /plan is a draft\. Activate the plan/,
    };
    for (const [status, reason] of Object.entries(reasons)) {
      assert.match(shown(status), reason);
      assert.doesNotMatch(shown(status), /<a |<button|abc123/);
    }
  });
});

describe("who counts as support staff", () => {
  test("only the two support roles and platform admins", () => {
    assert.equal(getSupportPortalRole({ supportRole: "SUPPORT_REP" }), "SUPPORT_REP");
    assert.equal(getSupportPortalRole({ role: "SUPPORT_ADMIN" }), "SUPPORT_ADMIN");
    assert.equal(getSupportPortalRole({ userType: "PLATFORM_ADMIN" }), "SUPPORT_ADMIN");
    for (const profile of [
      null,
      undefined,
      {},
      { role: "ADMIN", userType: "COMPANY_ADMIN" },
      { supportRole: "support_admin" },
      { supportRole: null, role: "HR" },
    ]) {
      assert.equal(getSupportPortalRole(profile), null);
    }
  });

  test("the support role wins over the company role", () => {
    const profile = { role: "SUPPORT_ADMIN", supportRole: "SUPPORT_REP" };
    assert.equal(getSupportPortalRole(profile), "SUPPORT_REP");
  });

  test("someone with a real workspace is not a platform-only account", () => {
    const staff = { supportRole: "SUPPORT_ADMIN", isPlatformOnly: true };
    assert.equal(isPurePlatformAccount(staff), true);
    assert.equal(
      isPurePlatformAccount({
        supportRole: "SUPPORT_REP",
        organization: { name: "QuestEdge Platform" },
      }),
      true,
    );
    for (const profile of [
      null,
      { ...staff, isProvisioned: false },
      { ...staff, userType: "RECRUITER" },
      { ...staff, userType: "CANDIDATE" },
      { supportRole: "SUPPORT_ADMIN", userType: "COMPANY_ADMIN", organization: { name: "Acme" } },
      { isPlatformOnly: true },
    ]) {
      assert.equal(isPurePlatformAccount(profile), false);
    }
  });
});

describe("links typed in by companies", () => {
  test("web addresses are kept, with https added when it is missing", () => {
    assert.equal(getSafeExternalUrl("example.com"), "https://example.com/");
    assert.equal(getSafeExternalUrl("  http://example.com/jobs "), "http://example.com/jobs");
    assert.equal(formatWebsiteDisplay("https://www.example.com/"), "example.com");
  });

  test("anything that is not a web address is dropped", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<b>x</b>",
      "ftp://example.com",
      'https://example.com/"onclick="x',
      "https://",
      "localhost",
      "",
      null,
      undefined,
      42,
    ]) {
      assert.equal(getSafeExternalUrl(bad), null, String(bad));
      assert.equal(formatWebsiteDisplay(bad), "");
    }
  });

  test("a saved industry that is not on our list stays selectable", () => {
    const options = getOrganizationIndustryOptions(" Shipbuilding ");
    assert.equal(options[0], "Shipbuilding");
    assert.equal(getOrganizationIndustryOptions("Cybersecurity").length, options.length - 1);
    assert.equal(getOrganizationIndustryOptions("").length, options.length - 1);
  });
});

test("ids used in API paths cannot climb out of them", () => {
  assert.equal(isValidId("3f2a-b_9"), true);
  for (const bad of ["", "../admin", "a/b", "a?b", "a b", "a%2Fb", "x".repeat(129), 5, null, ["a"]]) {
    assert.equal(isValidId(bad), false, String(bad));
  }
});

test("share links use the public name of the role and stay one path segment", () => {
  const url = (role) => getMandateShareUrl(role, "https://app.example.com/");
  assert.equal(url({ id: "1", publicSlug: "sales-lead" }), "https://app.example.com/jobs/sales-lead");
  assert.equal(url({ id: "1", publicSlug: null }), "https://app.example.com/jobs/1");
  assert.equal(url({ id: "a/b?c" }), "https://app.example.com/jobs/a%2Fb%3Fc");
});

test("reward labels", () => {
  assert.equal(formatMandateRewardLabel(150000, "FIXED", "INR"), "₹1,50,000");
  assert.equal(formatMandateRewardLabel("8.33", "PERCENTAGE"), "8.33% of CTC");
  for (const none of [0, -5, null, undefined, "", "soon"]) {
    assert.equal(formatMandateRewardLabel(none, "FIXED"), "");
  }
});

describe("imported job descriptions, as rendered on the server", () => {
  test("become plain text", () => {
    assert.equal(sanitizeJobDescriptionHtml("<p>Build <b>things</b></p>"), "Build things");
    assert.equal(sanitizeJobDescriptionHtml("Sell things <img src=x"), "Sell things");
    assert.equal(sanitizeJobDescriptionHtml(""), "");
  });

  test("never leave a working tag, however it was written", () => {
    for (const html of [
      '<img src=x onerror="alert(1)">',
      "&lt;script&gt;alert(1)&lt;/script&gt;",
      "<script>alert(1)",
      "<<b>script>alert(1)<</b>/script>",
      "text <img src=x onerror=alert(1)",
      "&lt;&amp;lt;img src=x&gt;",
    ]) {
      assert.doesNotMatch(sanitizeJobDescriptionHtml(html), /[<>]/, html);
    }
  });
});

describe("error messages from the backend", () => {
  test("are found wherever they were put", () => {
    for (const [body, expected] of [
      [{ error: { message: "Nested" }, message: "Outer" }, "Nested"],
      [{ message: "Plain" }, "Plain"],
      [{ message: ["title is required", "", "city is required"] }, "title is required, city is required"],
      [{ error: "Our own route" }, "Our own route"],
      ["Just text", "Just text"],
    ]) {
      assert.equal(extractApiErrorMessage(body, "Fallback"), expected);
    }
  });

  test("fall back when there is nothing readable", () => {
    for (const body of [null, undefined, "", "  ", {}, { message: [] }, { message: 5 }, { error: {} }]) {
      assert.equal(extractApiErrorMessage(body, "Fallback"), "Fallback");
    }
  });

  test("a page instead of JSON also falls back", async () => {
    const page = new Response("<html></html>", { status: 500 });
    assert.equal(await readResponseError(page, "Could not save"), "Could not save");
    assert.equal(await readResponseError(new Response("", { status: 500 })), "Request failed (500)");
  });
});

describe("passing a backend answer on", () => {
  const forward = (body, init) => forwardUpstreamResponse(new Response(body, init));

  test("keeps the status and the JSON", async () => {
    const res = await forward('{"error":{"message":"Taken"}}', {
      status: 409,
      headers: { "content-type": "application/json" },
    });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: { message: "Taken" } });
  });

  test("keeps a file and its name", async () => {
    const res = await forward(new Uint8Array([1, 2, 3]), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="offer.pdf"',
      },
    });
    assert.equal(res.headers.get("content-disposition"), 'attachment; filename="offer.pdf"');
    assert.equal((await res.arrayBuffer()).byteLength, 3);
  });

  test("sends no body when there is none", async () => {
    const res = await forward(null, { status: 204 });
    assert.equal(res.status, 204);
    assert.equal(await res.text(), "");
  });

  test("always answers a failure with JSON", async () => {
    const res = await forward("Service down", {
      status: 503,
      headers: { "content-type": "text/plain" },
    });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "Service down" });
  });
});
