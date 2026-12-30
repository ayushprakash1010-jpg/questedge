const assert = require("node:assert/strict");
const test = require("node:test");
const load = require("./load-ts.cjs");

const { isPrivateLinkPath, redactPrivateLinks, scrubAnalyticsEvent } = load(
  "lib/analytics-privacy.ts",
);

const HEX = "a1b2c3d4".repeat(8);
const UUID = "3f2b8c1e-5d4a-4b6f-9c7e-1a2b3c4d5e6f";
const SITE = "https://app.example.com";

const PRIVATE_PAGES = [
  `/offer/${HEX}`,
  `/consent/${HEX}`,
  `/bgv/consent/${HEX}`,
  `/joining/${HEX}`,
  `/interview/${HEX}`,
  `/peer-feedback/${HEX}`,
  `/status-check/${HEX}`,
  `/assessment/${UUID}`,
  `/assessment/${UUID}/quiz`,
  `/confirm-application/${HEX}`,
];
const ORDINARY_PAGES = [
  "/",
  "/jobs/senior-engineer-pune",
  "/offers/new",
  `/offers/${UUID}`,
  `/assessments/${UUID}/analytics`,
  `/candidates/${UUID}/joining`,
  "/bgv",
  "/candidate/dashboard",
  "/candidate/applications",
];

test("knows private-link pages from ordinary ones", () => {
  for (const page of PRIVATE_PAGES) assert.equal(isPrivateLinkPath(page), true, page);
  for (const page of ORDINARY_PAGES) assert.equal(isPrivateLinkPath(page), false, page);
});

test("sends nothing from a private-link page", () => {
  for (const page of PRIVATE_PAGES) {
    for (const event of ["$pageview", "$autocapture", "$pageleave", "$snapshot", "offer_viewed"]) {
      assert.equal(scrubAnalyticsEvent({ event, properties: {} }, page), null, `${event} ${page}`);
    }
  }
  assert.equal(scrubAnalyticsEvent(null, "/jobs"), null);
});

test("removes tokens from links, API calls and longer texts", () => {
  const texts = [
    ...PRIVATE_PAGES.map((page) => SITE + page),
    `${SITE}/api/v2/public/offers/${HEX}/respond`,
    `${SITE}/api/v2/public/offers/${UUID}`,
    `${SITE}/api/v1/candidate/consents/${UUID}/preview`,
    `${SITE}/api/v1/candidate-status-check/${UUID}`,
    `${SITE}/api/v2/assessment-take/video/${UUID}`,
    `${SITE}/api/v1/mandates/public/applications/confirm/${UUID}/resend`,
    `/login?returnTo=%2Fassessment%2F${UUID}%2Fquiz`,
    `a:attr__href="/offer/${UUID}"nth-child="1";div.card`,
    `Copy ${HEX} to share`,
  ];
  for (const text of texts) {
    const cleaned = redactPrivateLinks(text);
    assert.ok(!cleaned.includes(HEX) && !cleaned.includes(UUID), cleaned);
    assert.ok(cleaned.includes("[redacted]"), cleaned);
  }
  assert.equal(
    redactPrivateLinks(`${SITE}/offer/${HEX}?utm_source=mail`),
    `${SITE}/offer/[redacted]?utm_source=mail`,
  );
});

test("removes sensitive query params and keeps the others", () => {
  assert.equal(
    redactPrivateLinks("/resume?file=cv.pdf&X-Amz-Signature=abc&consentToken=def&code=1&page=2"),
    "/resume?file=cv.pdf&X-Amz-Signature=[redacted]&consentToken=[redacted]&code=[redacted]&page=2",
  );
});

test("leaves ordinary URLs and PostHog's own fields alone", () => {
  for (const page of ORDINARY_PAGES) assert.equal(redactPrivateLinks(SITE + page), SITE + page);
  const properties = {
    token: "phc_0123456789abcdef0123456789abcdef01234567",
    distinct_id: "auth0|0123456789abcdef01234567",
    $session_id: UUID,
    $viewport_width: 1280,
    $is_identified: true,
    $referrer: null,
  };
  assert.deepEqual(scrubAnalyticsEvent({ event: "x", properties }, "/jobs").properties, properties);
});

test("redacts a token whose path is URL-encoded inside another link", () => {
  for (const path of ["public/offers", "assessment-take/video", "offer"]) {
    const link = `${SITE}/login?returnTo=${encodeURIComponent(`/${path}/${UUID}`)}`;
    const event = { event: "x", properties: { $current_url: link } };
    const cleaned = scrubAnalyticsEvent(event, "/login").properties.$current_url;
    assert.ok(!cleaned.includes(UUID), cleaned);
  }
});

test("cleans every part of an event, at any depth", () => {
  const link = `${SITE}/offer/${HEX}`;
  const event = {
    uuid: UUID,
    event: "$autocapture",
    properties: { $referrer: link, $elements: [{ attr__href: link }], heatmap: { [link]: [1] } },
    $set: { last_page: link },
    $set_once: { $initial_current_url: link },
  };
  const cleaned = scrubAnalyticsEvent(event, "/candidate/dashboard");
  assert.ok(!JSON.stringify(cleaned).includes(HEX));
  assert.equal(cleaned.uuid, UUID);
  assert.equal(cleaned.event, "$autocapture");
  assert.equal(cleaned.properties.$elements[0].attr__href, `${SITE}/offer/[redacted]`);
  assert.deepEqual(Object.keys(cleaned.properties.heatmap), [`${SITE}/offer/[redacted]`]);
  // The original is not changed.
  assert.equal(event.properties.$referrer, link);
});

test("passes recording data through untouched on ordinary pages", () => {
  const event = { event: "$snapshot", properties: { $snapshot_data: ["compressed"] } };
  assert.equal(scrubAnalyticsEvent(event, "/jobs"), event);
});
