const assert = require("node:assert/strict");
const { describe, test } = require("node:test");

// Next.js adds `cache` to React on the server. Plain Node has no such thing.
require("react").cache ??= (work) => work;
const load = require("./load-ts.cjs");

const {
  formatRequiredExperience,
  getCandidateApplyState,
  getMandateDeadlineState,
  withVisitorDeadline,
} = load("lib/mandate-utils.ts");
const { classifyPipelineOutcome } = load("lib/pipeline-export.ts");
const { buildPublicJobExcerpt, normalizeLegacyPublishingToPublicJob, normalizeMandateToPublicJob } =
  load("lib/public-job.ts");

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days) => new Date(Date.now() + days * DAY);
/** A date picked in the form, as it was saved at first: midnight UTC. */
const dateOnly = (days) => `${daysFromNow(days).toISOString().slice(0, 10)}T00:00:00.000Z`;

describe("application deadlines", () => {
  test("no deadline, or an unreadable one, never closes a role", () => {
    for (const none of [null, undefined, "", "soon"]) {
      assert.deepEqual(getMandateDeadlineState(none), {
        isDeadlinePassed: false,
        deadlineText: null,
        formattedDeadline: null,
      });
    }
  });

  test("a date is open before it and closed after it", () => {
    assert.equal(getMandateDeadlineState(dateOnly(2)).isDeadlinePassed, false);
    assert.equal(getMandateDeadlineState(dateOnly(-2)).isDeadlinePassed, true);
  });

  test("a deadline with a time closes at that time", () => {
    const minute = 1 / (24 * 60);
    assert.equal(getMandateDeadlineState(daysFromNow(5 * minute)).isDeadlinePassed, false);
    assert.equal(getMandateDeadlineState(daysFromNow(-5 * minute)).isDeadlinePassed, true);
  });

  test("the text shows the day in India", () => {
    const { deadlineText } = getMandateDeadlineState("2020-03-05T20:00:00.000Z");
    assert.equal(deadlineText, "Deadline passed (6 Mar)");
  });
});

describe("the last day of a deadline of 10 January", () => {
  // How the form's date is saved now, and how it was saved at first
  const saved = ["2027-01-10T18:29:59.999Z", "2027-01-10T00:00:00.000Z"];

  /** Runs `check` as a browser in `timeZone` at the time `now`, or on the server without a zone. */
  function visit(t, now, timeZone, check) {
    const before = process.env.TZ;
    t.mock.method(Date, "now", () => Date.parse(now));
    process.env.TZ = timeZone ?? "UTC";
    if (timeZone) globalThis.window = {};
    try {
      return check();
    } finally {
      delete globalThis.window;
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
      Date.now.mock.restore();
    }
  }
  const isClosed = (t, now, timeZone) => {
    const answers = visit(t, now, timeZone, () =>
      saved.map((deadline) => getMandateDeadlineState(deadline).isDeadlinePassed),
    );
    assert.equal(answers[0], answers[1], "both ways of saving the date must agree");
    return answers[0];
  };

  for (const [timeZone, offset] of [
    ["Asia/Kolkata", "+05:30"],
    ["Europe/London", "+00:00"],
    ["America/Sao_Paulo", "-03:00"],
    ["America/New_York", "-05:00"],
    ["America/Los_Angeles", "-08:00"],
    ["Pacific/Honolulu", "-10:00"],
  ]) {
    test(`is open all day in ${timeZone} and closed the next`, (t) => {
      assert.equal(isClosed(t, `2027-01-10T00:00:00${offset}`, timeZone), false);
      assert.equal(isClosed(t, `2027-01-10T13:45:00${offset}`, timeZone), false);
      assert.equal(isClosed(t, `2027-01-10T23:59:59${offset}`, timeZone), false);
      assert.equal(isClosed(t, `2027-01-11T00:00:00${offset}`, timeZone), true);
    });
  }

  test("east of India it stays open until the day ends in India", (t) => {
    assert.equal(isClosed(t, "2027-01-10T23:59:59+05:30", "Australia/Sydney"), false);
    assert.equal(isClosed(t, "2027-01-11T00:00:00+05:30", "Australia/Sydney"), true);
  });

  test("the server, which doesn't know the visitor's zone, goes by India", (t) => {
    assert.equal(isClosed(t, "2027-01-10T23:59:59+05:30"), false);
    assert.equal(isClosed(t, "2027-01-11T00:00:00+05:30"), true);
  });

  test("the public page opens again in the browser where it is still the 10th", (t) => {
    const now = "2027-01-10T15:00:00-08:00";
    const mandate = { id: "m-1", title: "Sales Lead", applicationDeadline: saved[0] };
    const fromServer = (status) =>
      visit(t, now, null, () => normalizeMandateToPublicJob({ ...mandate, status }));
    const shownIn = (timeZone, job) => visit(t, now, timeZone, () => withVisitorDeadline(job));

    const job = fromServer("ACTIVE");
    assert.deepEqual([job.isClosed, job.isDeadlinePassed], [true, true]);
    const inLosAngeles = shownIn("America/Los_Angeles", job);
    assert.deepEqual([inLosAngeles.isClosed, inLosAngeles.isDeadlinePassed], [false, false]);
    assert.equal(shownIn("Asia/Kolkata", job), job);

    // A paused role stays closed wherever you are
    assert.equal(shownIn("America/Los_Angeles", fromServer("PAUSED")).isClosed, true);
  });
});

describe("the candidate's apply button", () => {
  const state = (params) => {
    const { disabled, label } = getCandidateApplyState({ status: "ACTIVE", ...params });
    return [disabled, label];
  };

  test("is on only for an open role that takes direct applications", () => {
    assert.deepEqual(state({}), [false, "Apply Now"]);
    assert.deepEqual(state({ applicationDeadline: dateOnly(3) }), [false, "Apply Now"]);
    assert.deepEqual(state({ acceptsDirectApply: false }), [true, "Referral Only"]);
    for (const closed of [
      { status: "PAUSED" },
      { status: "CLOSED" },
      { applicationDeadline: dateOnly(-3) },
      { status: "CLOSED", acceptsDirectApply: false },
    ]) {
      assert.deepEqual(state(closed), [true, "Closed"]);
    }
  });

  test("says Applied to someone who already applied, even after the role closes", () => {
    assert.deepEqual(state({ isApplied: true, status: "CLOSED" }), [true, "Applied ✓"]);
  });
});

test("experience is shown in years only when it is a bare number", () => {
  assert.equal(formatRequiredExperience("5"), "5 yrs");
  assert.equal(formatRequiredExperience(" 3 - 5 "), "3–5 yrs");
  assert.equal(formatRequiredExperience("7+"), "7+ yrs");
  assert.equal(formatRequiredExperience("18 months"), "18 months");
  assert.equal(formatRequiredExperience("  "), null);
});

describe("the public job page", () => {
  const mandate = { id: "m-1", title: "Sales Lead", status: "ACTIVE" };

  test("shows an active role as open, with safe defaults", () => {
    const job = normalizeMandateToPublicJob({ ...mandate, requiredExperience: "5" });
    assert.equal(job.isClosed, false);
    assert.equal(job.slug, "m-1");
    assert.equal(job.organization, "Company");
    assert.equal(job.requiredExperience, "5 yrs");
    assert.deepEqual([job.mandatorySkills, job.preferredSkills], [[], []]);
    assert.deepEqual([job.acceptsDirectApply, job.acceptsReferrals], [true, true]);
  });

  test("shows it as closed when it is paused or past its deadline", () => {
    for (const change of [{ status: "PAUSED" }, { applicationDeadline: dateOnly(-3) }]) {
      assert.equal(normalizeMandateToPublicJob({ ...mandate, ...change }).isClosed, true);
    }
  });

  test("sorts the skills of a hiring plan by how much they matter", () => {
    const job = normalizeLegacyPublishingToPublicJob({
      slug: "abc",
      title: "Area Manager",
      skills: [
        { name: "Sales", priority: "MUST_HAVE" },
        { name: "Excel", priority: "NICE_TO_HAVE" },
      ],
    });
    assert.deepEqual([job.mandatorySkills, job.preferredSkills], [["Sales"], ["Excel"]]);
    assert.deepEqual([job.acceptsDirectApply, job.acceptsReferrals], [true, false]);
  });

  test("has a short description for search results, without HTML or repeats", () => {
    const job = { organization: "Acme", location: "Remote", workModel: "Remote" };
    assert.equal(
      buildPublicJobExcerpt({ ...job, description: "<p>Sell   <b>things</b></p>" }),
      "Acme · Remote — Sell things",
    );
    const long = buildPublicJobExcerpt({ ...job, description: "word ".repeat(100) });
    assert.ok(long.length <= 158 && long.endsWith("..."), long);
  });
});

test("a candidate who was rejected anywhere counts as rejected in the export", () => {
  const bucket = (app) => classifyPipelineOutcome(app).bucket;
  assert.equal(bucket({ status: "REJECTED" }), "REJECTED");
  assert.equal(bucket({ status: "ACTIVE", decision: { decision: "REJECTED" } }), "REJECTED");
  assert.equal(bucket({ status: "ACTIVE", referral: { status: "REJECTED" } }), "REJECTED");
  assert.equal(bucket({ status: "ACTIVE", offer: { status: "DECLINED" } }), "REJECTED");
  assert.notEqual(bucket({ status: "ACTIVE" }), "REJECTED");
});
