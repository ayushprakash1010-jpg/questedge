const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const {
  PROFILE_STALE_AFTER_MS,
  emptyProfile,
  isProfileStale,
  profileFor,
  resolveSessionUser,
  withLoadedProfile,
  withProfileError,
} = load("lib/profile-state.ts");

const PROFILE = { isProvisioned: true, id: "user-1", email: "hr@example.com", role: "HR" };
const loaded = (profile = PROFILE) => withLoadedProfile(emptyProfile("sub-1"), profile, 1_000);

describe("the shared profile", () => {
  test("survives a failed refresh, and the failure is still reported", () => {
    const state = withProfileError(loaded(), "We could not reach the server.");
    assert.equal(state.profile, PROFILE);
    assert.equal(state.error, "We could not reach the server.");
    assert.equal(state.isSettled, true);
    assert.equal(withLoadedProfile(state, PROFILE, 2_000).error, null);
  });

  test("stops the first loader even when the first load fails", () => {
    assert.equal(emptyProfile("sub-1").isSettled, false);
    const state = withProfileError(emptyProfile("sub-1"), "Server error");
    assert.deepEqual([state.profile, state.isSettled], [null, true]);
  });

  test("is never shown to the next person who signs in", () => {
    assert.equal(profileFor(loaded(), "sub-1").profile, PROFILE);
    assert.deepEqual(profileFor(loaded(), "sub-2"), emptyProfile("sub-2"));
    assert.deepEqual(profileFor(loaded(), null), emptyProfile(null));
  });

  test("keeps the same object when a refresh changes nothing", () => {
    assert.equal(withLoadedProfile(loaded(), { ...PROFILE }, 2_000).profile, PROFILE);
    const changed = withLoadedProfile(loaded(), { ...PROFILE, role: "ADMIN" }, 2_000);
    assert.equal(changed.profile.role, "ADMIN");
  });

  test("is loaded again only once it is old", () => {
    assert.equal(isProfileStale(emptyProfile("sub-1"), Date.now()), true);
    assert.equal(isProfileStale(loaded(), 1_000 + PROFILE_STALE_AFTER_MS), false);
    assert.equal(isProfileStale(loaded(), 1_001 + PROFILE_STALE_AFTER_MS), true);
  });
});

describe("resolveSessionUser", () => {
  const user = { sub: "sub-1" };

  test("keeps the person signed in when a check fails", () => {
    const failed = { user: null, isLoading: false, error: new Error("Failed to fetch") };
    assert.equal(resolveSessionUser(user, failed), user);
    assert.equal(resolveSessionUser(null, failed), null);
  });

  test("signs them out when the server says nobody is signed in", () => {
    assert.equal(resolveSessionUser(user, { user: null, isLoading: false, error: undefined }), null);
  });

  test("switches to the person who signed in since", () => {
    const other = { sub: "sub-2" };
    assert.equal(resolveSessionUser(user, { user: other, isLoading: false }), other);
  });
});
