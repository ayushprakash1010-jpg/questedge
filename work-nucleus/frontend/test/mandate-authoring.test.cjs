const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const {
  describeAiFields,
  findAiOffers,
  keepUserEdits,
  offersToReview,
  openIssues,
  placeOfIssue,
  readOfferLines,
} = load("lib/mandate-authoring.ts");

const BEFORE = {
  title: "Backend Engineer",
  department: "",
  description: "Rough notes",
  requiredExperience: "",
  educationRequirement: "",
  mandatorySkills: ["Go"],
  preferredSkills: [],
  numberOfOpenings: 1,
  location: "",
  workModel: "",
  employmentType: "Full-time",
  compensationMin: "",
  compensationMax: "",
  currency: "INR",
  noticePeriodPref: "",
  teamDescription: "",
  internalNotes: "",
  hideClientIdentity: false,
};
const GENERATED = {
  ...BEFORE,
  title: "Senior Backend Engineer",
  department: "Engineering",
  description: "AI description",
  mandatorySkills: ["Go", "SQL"],
  location: "Pune",
  compensationMin: "2000000",
  compensationMax: "3000000",
};

describe("keepUserEdits", () => {
  test("fills in everything when the user changed nothing", () => {
    // A new array with the same skills is not an edit.
    const now = { ...BEFORE, mandatorySkills: ["Go"] };
    assert.deepEqual(keepUserEdits(BEFORE, now, GENERATED), { form: GENERATED, aiVersion: {} });
  });

  test("keeps what the user typed meanwhile, and offers AI's version of it", () => {
    const now = { ...BEFORE, description: "My own text", department: "Platform" };
    const { form, aiVersion } = keepUserEdits(BEFORE, now, GENERATED);
    assert.equal(form.description, "My own text");
    assert.equal(form.department, "Platform");
    assert.equal(form.title, "Senior Backend Engineer");
    assert.deepEqual(aiVersion, { description: "AI description", department: "Engineering" });
    assert.equal(describeAiFields(aiVersion), "Department and Job Description");
  });

  test("keeps a field the user cleared on purpose", () => {
    const { form } = keepUserEdits(BEFORE, { ...BEFORE, title: "" }, GENERATED);
    assert.equal(form.title, "");
  });

  test("never mixes the user's pay with AI's", () => {
    const now = { ...BEFORE, compensationMin: "90000", currency: "USD" };
    const { form, aiVersion } = keepUserEdits(BEFORE, now, GENERATED);
    assert.deepEqual(
      [form.compensationMin, form.compensationMax, form.currency],
      ["90000", "", "USD"],
    );
    assert.deepEqual(aiVersion, {
      compensationMin: "2000000",
      compensationMax: "3000000",
      currency: "INR",
    });
    assert.equal(describeAiFields(aiVersion), "Pay");
  });

  test("offers nothing when AI has nothing to offer for that field", () => {
    const now = { ...BEFORE, noticePeriodPref: "30 days", compensationMax: "5" };
    const generated = { ...GENERATED, compensationMin: "", compensationMax: "" };
    assert.deepEqual(keepUserEdits(BEFORE, now, generated).aiVersion, {});
  });

  test("takes notes from the caller, which adds to them and never replaces them", () => {
    const now = { ...BEFORE, internalNotes: "Typed meanwhile" };
    const generated = { ...GENERATED, internalNotes: "Typed meanwhile\n\nFrom the JD" };
    assert.equal(keepUserEdits(BEFORE, now, generated).form.internalNotes, generated.internalNotes);
  });
});

const JD = [
  "ABOUT THE ROLE",
  "Build payment systems.",
  "",
  "WHAT WE OFFER",
  "• Health insurance for the family",
  "- 24 days of paid leave",
  "",
  "HOW TO APPLY",
  "• Send your resume",
].join("\n");

describe("benefits written by AI", () => {
  test("are read from the offer section only", () => {
    const offers = ["Health insurance for the family", "24 days of paid leave"];
    assert.deepEqual(readOfferLines(JD), offers);
    assert.deepEqual(readOfferLines(JD.replace("WHAT WE OFFER", "**Perks & Benefits:**")), offers);
    assert.deepEqual(readOfferLines("ABOUT THE ROLE\nWe offer a great role."), []);
  });

  test("leave out those the user had already stated", () => {
    const notes = "benefits: 24 days of PAID leave";
    assert.deepEqual(findAiOffers(JD, notes), ["Health insurance for the family"]);
    assert.deepEqual(findAiOffers(JD, JD), []);
  });

  test("need a review until they are edited or removed", () => {
    const aiOffers = findAiOffers(JD, "");
    assert.equal(offersToReview(JD, aiOffers).length, 2);
    const edited = JD.replace("Health insurance for the family", "Health insurance for you");
    assert.deepEqual(offersToReview(edited, aiOffers), ["24 days of paid leave"]);
    assert.deepEqual(offersToReview("ABOUT THE ROLE\nText", aiOffers), []);
    assert.deepEqual(offersToReview(JD, []), []);
  });
});

describe("problems in public text", () => {
  const issues = [
    { field: "Job description", message: 'Job description contains the internal code "X-1".' },
    { field: "Skills", message: "Skills contains a Boolean search string." },
    { field: "Interview process", message: "Interview process contains a phone number." },
  ];
  const FORM = { ...BEFORE, clientCompanyId: "", displayCompanyName: "" };

  test("go away once their field is edited, and stay otherwise", () => {
    assert.deepEqual(openIssues(issues, FORM, { ...FORM, title: "New" }), issues);
    assert.deepEqual(openIssues(issues, FORM, { ...FORM, description: "New" }), issues.slice(1));
    assert.deepEqual(openIssues(issues, FORM, { ...FORM, preferredSkills: ["X"] }), [issues[0], issues[2]]);
  });

  test("are all checked again when the client settings change", () => {
    assert.deepEqual(openIssues(issues, FORM, { ...FORM, hideClientIdentity: true }), []);
  });

  test("have a place on the form for every field the server names", () => {
    const { readFileSync } = require("node:fs");
    const { join } = require("node:path");
    const guard = readFileSync(
      join(__dirname, "../../backend/src/common/public-content-guard.ts"),
      "utf8",
    );
    const names = [...guard.matchAll(/^\s+(?:fields\.push\()?\['([^']+)', /gm)].map((m) => m[1]);
    assert.ok(names.length > 10, names.join());
    // These two have no field on this form.
    const elsewhere = ["Hiring timeline", "Interview process"];
    for (const field of names.filter((name) => !elsewhere.includes(name))) {
      assert.ok(placeOfIssue({ field, message: "" }), field);
    }
  });
});
