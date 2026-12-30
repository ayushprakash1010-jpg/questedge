const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { getHiddenCandidateText } = load("lib/referral-status.ts");

describe("getHiddenCandidateText", () => {
  for (const [consent, referral, title] of [
    ["PENDING", "PENDING_CONSENT", "Awaiting candidate consent"],
    ["PENDING", undefined, "Awaiting candidate consent"],
    [undefined, undefined, "Awaiting candidate consent"],
    ["DECLINED", undefined, "Candidate declined"],
    [undefined, "CANDIDATE_DECLINED", "Candidate declined"],
    ["EXPIRED", "PENDING_CONSENT", "Consent no longer active"],
    ["PENDING", "WITHDRAWN", "Consent no longer active"],
  ]) {
    test(`consent ${consent} on a ${referral} referral reads "${title}"`, () => {
      const text = getHiddenCandidateText(consent, referral);
      assert.equal(text.title, title);
      assert.ok(text.hint);
    });
  }
});
