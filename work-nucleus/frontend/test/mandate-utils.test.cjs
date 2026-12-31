const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const {
  appendInternalNotes,
  defaultJobLocation,
  DEPARTMENT_OPTIONS,
  formatCompensationRange,
  getAiDraftEmployer,
  inferWorkModel,
  isMandateCompanyHidden,
  isUnusuallyLowAnnualPay,
  joinDistinct,
  normalizeExperience,
  resolveMandateDisplayCompany,
  stripInternalRecruiterSection,
  withoutImportedNotes,
} = load("lib/mandate-utils.ts");
const backend = load("../../backend/src/common/jd-fields.util.ts");

const JD = [
  "Senior Sales Manager",
  "Role Overview",
  "We are looking for a sales leader who will grow our enterprise business across the region.",
  "• Comfortable managing aggressive targets and large teams.",
].join("\n");

describe("formatCompensationRange", () => {
  for (const [min, max, currency, shown] of [
    [840_000, 840_000, "INR", "₹8.4L"],
    [825_000, 825_000, "INR", "₹8.25L"],
    [800_000, 825_000, "INR", "₹8L–₹8.25L"],
    [1_200_000, 1_850_000, "INR", "₹12L–₹18.5L"],
    // Different amounts that look the same are shown once.
    [840_000, 840_100, "INR", "₹8.4L"],
  ]) {
    test(`${min} to ${max} ${currency} is ${shown}`, () => {
      assert.equal(formatCompensationRange(min, max, currency), shown);
    });
  }
});

describe("defaultJobLocation", () => {
  test("is the company's own location, except for recruitment agencies", () => {
    assert.equal(defaultJobLocation({ location: " Pune ", industry: "Software" }), "Pune");
    assert.equal(defaultJobLocation({ location: "Pune", industry: " Recruiting & staffing " }), "");
    assert.equal(defaultJobLocation({ location: null, industry: null }), "");
    assert.equal(defaultJobLocation(undefined), "");
  });
});

describe("withoutImportedNotes", () => {
  test("leaves the user's own notes, so a second JD's block has room", () => {
    const first = "Recruiter Notes\n" + "a".repeat(7_000);
    const second = "Recruiter Notes\n" + "b".repeat(7_000);
    const { notes } = appendInternalNotes("Call after 5 pm", first);
    assert.equal(withoutImportedNotes(notes, first), "Call after 5 pm");
    assert.equal(appendInternalNotes(notes, second).cut, true);
    assert.equal(appendInternalNotes(withoutImportedNotes(notes, first), second).cut, false);
    assert.equal(withoutImportedNotes("Costs $& more", ""), "Costs $& more");
  });
});

describe("stripInternalRecruiterSection", () => {
  // The shapes agencies really use, with made-up names.
  const blocks = {
    "a tracker heading": "RECRUITER INFORMATION – PREPARED BY EASTGATE TALENT\nInternal reference.",
    "an emoji heading": "🔴 Recruiter Screening Inputs\nAsk about notice period.",
    "a markdown heading": "**3. Recruiter Notes:**\nMargin is fixed.",
    "a note on the same line": "Recruiter Note: do not call before 6 pm",
    "search details": "Recruitment Search Details – Eastgate Talent\nCybersecurity, ISO 27001",
    "keywords with a limit": "Recruiter Search Keywords (≤250 characters)\nSMT, PCBA, EMS",
    "numbered questions":
      "Mandatory Screening Questions\n1. How many years have you led inside sales?\nResponse type: Number",
    "questions prepared by an agency":
      "Screening Questions – Prepared by Eastgate Talent [Add these questions in excel tracker]\nAnswer type: Yes/No",
    "weak heading, answer type below": "Screening Questions\n1. Have you sold SaaS?\nAnswer type: Yes/No",
    "weak heading, Boolean string below":
      'Search Keywords\nB2B SaaS, New Business\n\n("B2B Sales" OR "Inside Sales") AND SaaS',
  };
  for (const [name, block] of Object.entries(blocks)) {
    test(`moves out ${name}`, () => {
      const result = stripInternalRecruiterSection(`${JD}\n\n${block}`);
      assert.equal(result.cleaned, JD);
      assert.equal(result.removedText, block);
      assert.equal(result.removedSection, true);
      assert.ok(result.removedLabel);
    });
  }

  for (const line of [
    "Prepared by the HR team",
    "Screening Questions\nTell us why you want this role.",
    "Search Keywords\nSales, SaaS",
    "Maintain internal notes in the CRM.",
    "Brief recruiter notes and vendor remarks for the hiring team.",
    "Build Boolean search strings to source candidates",
  ]) {
    test(`keeps ordinary text: ${line.split("\n")[0]}`, () => {
      const source = `${JD}\n${line}\nBenefits\nHealth cover`;
      assert.deepEqual(stripInternalRecruiterSection(source), {
        cleaned: source,
        removedSection: false,
        removedLabel: null,
        removedText: "",
      });
    });
  }

  test("never leaves an almost empty JD", () => {
    const source = `Sales Manager\nRecruiter Notes\n${JD}`;
    assert.equal(stripInternalRecruiterSection(source).cleaned, source);
  });
});

describe("appendInternalNotes", () => {
  test("adds below what is already there, once", () => {
    const { notes, cut } = appendInternalNotes("Call the client first.\n", "Search text");
    assert.equal(notes, "Call the client first.\n\nSearch text");
    assert.equal(cut, false);
    assert.equal(appendInternalNotes(notes, "Search text").notes, notes);
    assert.equal(appendInternalNotes("", "Search text").notes, "Search text");
    assert.equal(appendInternalNotes("Mine", " ").notes, "Mine");
  });

  test("stays within 8,000 characters without touching existing notes", () => {
    const existing = "x".repeat(7_990);
    const { notes, cut } = appendInternalNotes(existing, "0123456789ABC");
    assert.equal(notes, `${existing}\n\n01234567`);
    assert.equal(cut, true);
    const full = "x".repeat(8_000);
    assert.deepEqual(appendInternalNotes(full, "more"), { notes: full, cut: true });
  });
});

describe("inferWorkModel", () => {
  for (const [text, expected] of [
    ["Location: Remote", "Remote"],
    ["Work from home with a small team", "Remote"],
    ["Work Mode: Work From Office (WFO)", "On-site"],
    ["Work Mode: On-site\nSupport remote employees", "On-site"],
    ["Hybrid, 3 days remote", "Hybrid"],
    ["3 days a week in the office", "Hybrid"],
    ["This is not a remote role", ""],
    ["Hybrid cloud and remote monitoring of solar sites", ""],
    ["Lead the sales team", ""],
  ]) {
    test(`${text} -> ${expected || "unknown"}`, () => assert.equal(inferWorkModel(text), expected));
  }
});

test("joinDistinct drops blanks and repeats", () => {
  assert.equal(joinDistinct(["Sales", "Remote", "remote ", null, "3-5 years"]), "Sales · Remote · 3-5 years");
  assert.equal(joinDistinct([undefined, ""]), "");
});

test("isUnusuallyLowAnnualPay spots monthly or lakh amounts in rupees only", () => {
  assert.equal(isUnusuallyLowAnnualPay("INR", "70000", ""), true);
  assert.equal(isUnusuallyLowAnnualPay("INR", "", "10"), true);
  assert.equal(isUnusuallyLowAnnualPay("INR", "840000", ""), false);
  assert.equal(isUnusuallyLowAnnualPay("USD", "70000", ""), false);
  assert.equal(isUnusuallyLowAnnualPay("INR", "", ""), false);
});

describe("stays in step with the backend", () => {
  test("departments", () => assert.deepEqual([...DEPARTMENT_OPTIONS], [...backend.DEPARTMENTS]));

  for (const [text, expected] of [
    ["Up to 2 years", "Up to 2 years"],
    ["1.5 years", "1.5+ years"],
    ["2.5-4 years", "2.5-4 years"],
    ["Between 3 and 5 years in lending", "3-5 years"],
    ["Minimum 5+ yrs of relevant experience", "5+ years"],
    ["6 months to 1 year", "6 months to 1 year"],
    ["Freshers welcome", "Freshers welcome"],
    [undefined, ""],
  ]) {
    test(`experience: ${text}`, () => {
      assert.equal(normalizeExperience(text), expected);
      assert.equal(backend.normalizeExperience(text), expected);
    });
  }
});

describe("resolveMandateDisplayCompany / isMandateCompanyHidden", () => {
  const cases = [
    [
      "public client role shows client name, not agency org",
      {
        organization: { id: "org-1", name: "Northstar Staffing" },
        clientCompany: { id: "cli-1", name: "Bluewave Bank" },
        clientCompanyId: "cli-1",
        hideClientIdentity: false,
      },
      false,
      "Bluewave Bank",
    ],
    [
      "hidden client role masks client and agency org",
      {
        organization: { id: "org-1", name: "Northstar Staffing" },
        clientCompany: { id: "cli-1", name: "Bluewave Bank" },
        clientCompanyId: "cli-1",
        hideClientIdentity: true,
      },
      true,
      "Confidential Client",
    ],
    [
      "hidden org role without linked client masks org name",
      {
        organization: { id: "org-1", name: "Northstar Staffing" },
        hideClientIdentity: true,
      },
      true,
      "Confidential Client",
    ],
    [
      "hidden role uses displayCompanyName override",
      {
        organization: { id: "org-1", name: "Northstar Staffing" },
        hideClientIdentity: true,
        displayCompanyName: "Leading NBFC",
      },
      true,
      "Leading NBFC",
    ],
    [
      "linked client without explicit hideClientIdentity=false fails closed",
      {
        organization: { id: "org-1", name: "Northstar Staffing" },
        clientCompanyId: "cli-1",
      },
      true,
      "Confidential Client",
    ],
    [
      "own org role with hideClientIdentity=false shows org name",
      {
        organization: { id: "org-1", name: "Northstar Staffing" },
        hideClientIdentity: false,
      },
      false,
      "Northstar Staffing",
    ],
    [
      "already-masked public payload keeps masked name",
      {
        organization: { id: "org-1", name: "Stealth Lender", isConfidential: true },
      },
      true,
      "Stealth Lender",
    ],
  ];

  for (const [label, input, expectedHidden, expectedName] of cases) {
    test(label, () => {
      assert.equal(isMandateCompanyHidden(input), expectedHidden);
      assert.equal(resolveMandateDisplayCompany(input), expectedName);
    });
  }

  test("string organization and empty fallback", () => {
    assert.equal(resolveMandateDisplayCompany({ organization: "Harbor Labs" }), "Harbor Labs");
    assert.equal(resolveMandateDisplayCompany({}), "QuestEdge");
    assert.equal(resolveMandateDisplayCompany({}, "Company"), "Company");
  });
});

describe("getAiDraftEmployer", () => {
  const employer = { name: "Harbour Works", description: "Harbour Works builds port software." };
  const role = { hideClientIdentity: false, displayCompanyName: "", displayCompanyDescription: "" };

  for (const [name, form, shownName] of [
    ["a hidden role", { hideClientIdentity: true }, "Confidential Client"],
    ["a hidden role with a label", { hideClientIdentity: true, displayCompanyName: "A bank" }, "A bank"],
    ["a role under another name", { displayCompanyName: "A software company" }, "A software company"],
  ]) {
    test(`tells the AI nothing about the real employer of ${name}`, () => {
      const draft = getAiDraftEmployer({ ...role, ...form }, employer);
      assert.deepEqual(draft, { name: shownName, overview: "", isMasked: true });
    });
  }

  test("uses the description written for a role under another name", () => {
    const form = { ...role, displayCompanyName: "A bank", displayCompanyDescription: "A private bank." };
    assert.equal(getAiDraftEmployer(form, employer).overview, "A private bank.");
  });

  test("uses the saved profile when the role shows the real name", () => {
    for (const displayCompanyName of ["", " harbour works "]) {
      assert.deepEqual(getAiDraftEmployer({ ...role, displayCompanyName }, employer), {
        name: "Harbour Works",
        overview: "Harbour Works builds port software.",
        isMasked: false,
      });
    }
  });
});
