const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { isSameCompanyName, matchEmployer, mentionsEmployer, readEmployerHints } = load("lib/employer-suggestion.ts");

const client = (id, name, extra = {}) => ({
  id,
  name,
  kind: "CLIENT_COMPANY",
  parentId: null,
  isActive: true,
  ...extra,
});
const agency = (id, name, extra = {}) => client(id, name, { kind: "PARTNER_AGENCY", ...extra });
const hints = (employerName, employerWebsite = "") =>
  readEmployerHints({ employerName, employerWebsite });
const match = (found, records, current = {}) =>
  matchEmployer(found, records, { clientCompanyId: "", ...current });

const farrow = client("c1", "Farrow Technologies", { website: "https://www.farrow.example/about" });
const northwind = client("c2", "Northwind Labs");

describe("isSameCompanyName", () => {
  test("ignores case, punctuation, spaces and legal endings, like the API does", () => {
    for (const name of ["FARROW TECHNOLOGIES", "Farrow-Technologies", "FarrowTechnologies Pvt. Ltd."]) {
      assert.equal(isSameCompanyName("Farrow Technologies", name), true, name);
    }
    assert.equal(isSameCompanyName("Farrow Technologies", "Farrow Tech"), false);
    assert.equal(isSameCompanyName("", ""), false);
    assert.equal(isSameCompanyName(null, undefined), false);
  });
});

describe("matchEmployer", () => {
  test("suggests the one active client with the same name, however it is typed", () => {
    for (const name of [
      "Farrow Technologies",
      "FARROW TECHNOLOGIES PVT. LTD.",
      "Farrow  Technologies, Private Limited",
    ]) {
      assert.deepEqual(match(hints(name), [farrow, northwind]), { type: "exact", client: farrow });
    }
    const saved = client("c3", "Reed & Cole LLP");
    assert.equal(match(hints("Reed and Cole"), [saved]).type, "exact");
  });

  test("never guesses from a similar name", () => {
    for (const name of ["Farrow", "Farrow Tech", "Farrow Technologies Europe", "Farow Technologies"]) {
      assert.deepEqual(match(hints(name), [farrow, northwind]), { type: "new" });
    }
  });

  test("asks when active clients share a name, for example under two agencies", () => {
    const one = client("c4", "Harbour Credit", { parentId: "a1", website: "harbour.example" });
    const two = client("c5", "Harbour Credit Pvt Ltd", { parentId: "a2" });
    const expected = { type: "ambiguous", clients: [one, two] };
    assert.deepEqual(match(hints("Harbour Credit"), [one, two, farrow]), expected);
    // Not even when the website fits only one of them.
    assert.deepEqual(match(hints("Harbour Credit", "harbour.example"), [one, two]), expected);
  });

  test("leaves inactive clients out, and says so when only they fit", () => {
    const old = client("c6", "Farrow Technologies", { isActive: false });
    assert.deepEqual(match(hints("Farrow Technologies"), [old, farrow]), {
      type: "exact",
      client: farrow,
    });
    assert.deepEqual(match(hints("Farrow Technologies"), [old]), { type: "inactive", client: old });
    const oldSite = { ...farrow, name: "Old Name", isActive: false };
    assert.deepEqual(match(hints("Acme", "farrow.example"), [oldSite]), { type: "new" });
  });

  test("uses the website only when one active client has it", () => {
    const expected = { type: "exact", client: farrow };
    assert.deepEqual(match(hints("Farrow Group", "http://farrow.example"), [farrow]), expected);
    assert.deepEqual(match(hints("", "www.farrow.example/careers"), [farrow]), expected);

    const sister = client("c7", "Farrow Retail", { website: "farrow.example" });
    assert.deepEqual(match(hints("Farrow Group", "farrow.example"), [farrow, sister]), { type: "new" });
    const profile = { website: "https://linkedin.com/company/x" };
    const onLinkedIn = client("c8", "Someone Else", profile);
    assert.deepEqual(match(hints("Acme", "linkedin.com/company/acme"), [onLinkedIn]), { type: "new" });
  });

  test("asks when the name and the website point at different clients", () => {
    assert.deepEqual(match(hints("Northwind Labs", "farrow.example"), [farrow, northwind]), {
      type: "ambiguous",
      clients: [farrow, northwind],
    });
  });

  test("does not suggest the account itself or an agency as a client", () => {
    const organization = { name: "Eastgate Talent", website: "eastgate.example" };
    assert.deepEqual(match(hints("Eastgate Talent Pvt Ltd"), [farrow], { organization }), { type: "own" });
    assert.deepEqual(match(hints("", "eastgate.example"), [farrow], { organization }), { type: "own" });
    assert.deepEqual(match(hints("Westgate Hiring"), [agency("a1", "Westgate Hiring")]), { type: "own" });
    // The recruiter's website under a client's name doesn't make it the recruiter.
    assert.deepEqual(match(hints("Acme", "eastgate.example"), [], { organization }), { type: "new" });
  });

  test("is quiet when that client is already chosen, and otherwise leaves the choice alone", () => {
    const records = [farrow, northwind, client("c9", "Farrow Technologies")];
    assert.deepEqual(match(hints("Farrow Technologies"), records, { clientCompanyId: "c9" }), {
      type: "linked",
    });
    assert.deepEqual(match(hints("Farrow Technologies"), [farrow, northwind], { clientCompanyId: "c2" }), {
      type: "exact",
      client: farrow,
    });
    const old = { ...farrow, isActive: false };
    assert.equal(match(hints("Farrow Technologies"), [old], { clientCompanyId: "c1" }).type, "linked");
  });

  test("has nothing to say without a name or website", () => {
    assert.deepEqual(match(hints(""), [farrow]), { type: "none" });
    assert.deepEqual(match(hints("Pvt. Ltd."), []).type, "new");
    assert.deepEqual(match(readEmployerHints(null), [farrow]), { type: "none" });
  });
});

describe("readEmployerHints", () => {
  test("copes with a backend that sends none, and only trusts a real true", () => {
    const empty = {
      employerName: "",
      employerWebsite: "",
      employerLocation: "",
      employerDescription: "",
      internalRefCode: "",
      isConfidential: false,
    };
    assert.deepEqual(readEmployerHints({ title: "Sales Manager" }), empty);
    assert.deepEqual(readEmployerHints({ employerName: 42, isConfidential: "true" }), empty);
    assert.equal(readEmployerHints({ isConfidential: true }).isConfidential, true);
  });
});

describe("mentionsEmployer", () => {
  test("finds the name or website in the text, as whole words", () => {
    const found = hints("Farrow Technologies Pvt Ltd", "https://www.farrow.example");
    assert.equal(mentionsEmployer(["Sales Manager", "Join FARROW TECHNOLOGIES!"], found), true);
    assert.equal(mentionsEmployer(["Apply at farrow.example/jobs"], found), true);
    assert.equal(mentionsEmployer(["Join a technologies team"], found), false);
    assert.equal(mentionsEmployer(["Anything"], hints("")), false);
  });
});
