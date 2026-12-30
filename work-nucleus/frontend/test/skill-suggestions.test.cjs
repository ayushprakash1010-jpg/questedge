const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { getContextualSkillSuggestions, withoutSkillOverlap } = load("lib/skill-suggestions.ts");

// What the form shows: 8 suggestions in the dropdown, the first 6 in the panel below the field.
const DROPDOWN_LIMIT = 8;
const PANEL_LIMIT = 6;

const catalog = [
  { id: "1", name: "CRM (Salesforce)", category: "TECHNICAL", industry: "Sales" },
  { id: "2", name: "ERP Systems (SAP)", category: "TECHNICAL", industry: "Manufacturing" },
  { id: "3", name: "Content Marketing", category: "DOMAIN", industry: "Marketing" },
  { id: "4", name: "Social Media Marketing", category: "DOMAIN", industry: "Marketing" },
  { id: "5", name: "Operations Management", category: "DOMAIN", industry: "Operations" },
  { id: "6", name: "Supply Chain Management", category: "DOMAIN", industry: "Operations" },
  { id: "7", name: "Marketing Automation (HubSpot)", category: "TECHNICAL", industry: "Marketing" },
  { id: "8", name: "Sales", category: "DOMAIN" },
  { id: "9", name: "B2B Sales", category: "DOMAIN", industry: "Sales" },
  { id: "10", name: "Business Development", category: "DOMAIN", industry: "Sales" },
  { id: "11", name: "Lead Generation", category: "DOMAIN", industry: "Sales" },
  { id: "12", name: "Account Management", category: "DOMAIN", industry: "Sales" },
  { id: "13", name: "Negotiation", category: "COMMUNICATION" },
  { id: "14", name: "Verbal Communication", category: "COMMUNICATION" },
  { id: "15", name: "Production Planning", category: "TECHNICAL", industry: "Manufacturing" },
  { id: "16", name: "Quality Control", category: "TECHNICAL", industry: "Manufacturing" },
  { id: "17", name: "Stakeholder Management", category: "LEADERSHIP" },
];

describe("getContextualSkillSuggestions", () => {
  test("drops vendor assumptions for generic CRM mentions on BD (Marketing) / Operations roles", () => {
    const suggestions = getContextualSkillSuggestions({
      title: "Energy O&M Business Development (Marketing) Manager",
      department: "Operations",
      description:
        "Drive B2B sales, client acquisition, and pipeline reviews. Maintain accurate CRM records and forecasts. Familiarity with CRM systems is an advantage.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });

    assert.ok(suggestions.includes("CRM"));
    assert.ok(!suggestions.includes("CRM (Salesforce)"));
    assert.ok(!suggestions.includes("Content Marketing"));
    assert.ok(!suggestions.includes("Social Media Marketing"));
    assert.ok(!suggestions.includes("Operations Management"));
  });

  test("does not suggest Salesforce when a sales JD never mentions CRM or Salesforce", () => {
    const suggestions = getContextualSkillSuggestions({
      title: "Product Sales Specialist",
      department: "Sales",
      description: "Lead generation, prospecting, institutional demos, and pricing discussions.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });

    assert.ok(suggestions.includes("CRM"));
    assert.ok(!suggestions.includes("CRM (Salesforce)"));
  });

  test("still suggests CRM (Salesforce) when Salesforce is explicitly mentioned", () => {
    const suggestions = getContextualSkillSuggestions({
      title: "Technical Sales Engineer",
      department: "Sales",
      description: "Manage leads, opportunities, and campaigns in Salesforce daily.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });

    assert.ok(suggestions.includes("CRM (Salesforce)"));
  });

  test("does not suggest SAP for generic ERP mentions, but still suggests it for SAP", () => {
    const genericErp = getContextualSkillSuggestions({
      title: "Plant Coordinator",
      department: "Operations",
      description: "Update dispatch logs in the company ERP.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });
    assert.ok(genericErp.includes("ERP Systems"));
    assert.ok(!genericErp.includes("ERP Systems (SAP)"));

    const sapRole = getContextualSkillSuggestions({
      title: "Plant Coordinator",
      department: "Operations",
      description: "Manage inventory planning in SAP.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });
    assert.ok(sapRole.includes("ERP Systems (SAP)"));
  });

  test("keeps digital-marketing suggestions for real marketing roles and hybrid sales/digital JDs", () => {
    const marketingRole = getContextualSkillSuggestions({
      title: "Marketing Manager",
      department: "Marketing",
      description: "Own demand generation campaigns.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });
    assert.ok(marketingRole.includes("Content Marketing"));
    assert.ok(marketingRole.includes("Social Media Marketing"));

    const hybridRole = getContextualSkillSuggestions({
      title: "Sales & Marketing Manager",
      department: "Sales",
      description: "Run SEO, Google Ads, and partner outbound sales.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });
    assert.ok(hybridRole.includes("Content Marketing"));
    assert.ok(hybridRole.includes("Social Media Marketing"));
  });

  test("keeps operations suggestions for real operations roles", () => {
    const opsRole = getContextualSkillSuggestions({
      title: "Operations Manager",
      department: "Operations",
      description: "Oversee daily warehouse and vendor coordination.",
      catalog,
      limit: DROPDOWN_LIMIT,
    });
    assert.ok(opsRole.includes("Operations Management"));
    assert.ok(opsRole.includes("Supply Chain Management"));
    assert.ok(opsRole.includes("ERP Systems"));
    assert.ok(!opsRole.includes("ERP Systems (SAP)"));
  });

  describe("products the JD names", () => {
    const panel = (input) =>
      getContextualSkillSuggestions({ catalog, limit: DROPDOWN_LIMIT, ...input }).slice(0, PANEL_LIMIT);

    test("Salesforce stays visible when the JD also names every usual sales skill", () => {
      const shown = panel({
        title: "Senior Technical Sales Engineer / Business Development Engineer",
        department: "Sales",
        description:
          "Own B2B sales, business development, lead generation, account management and negotiation. Strong verbal communication. Maintain CRM records. Experience using Salesforce CRM (leads, campaigns).",
      });
      assert.ok(shown.includes("CRM (Salesforce)"), shown.join(", "));
    });

    test("SAP stays visible when the JD also names every usual operations skill", () => {
      const shown = panel({
        title: "Plant Operations Manager",
        department: "Operations",
        description:
          "Operations management, supply chain management, production planning, quality control and stakeholder management. Plan stock in SAP.",
      });
      assert.ok(shown.includes("ERP Systems (SAP)"), shown.join(", "));
    });

    test("HubSpot is suggested when named, not for marketing automation in general", () => {
      const role = { title: "Marketing Manager", department: "Marketing" };
      const named = panel({ ...role, description: "Run content marketing and email journeys in HubSpot." });
      assert.ok(named.includes("Marketing Automation (HubSpot)"), named.join(", "));

      const generic = getContextualSkillSuggestions({
        ...role,
        description: "Hands-on with marketing automation tools.",
        catalog,
        limit: 50,
      });
      assert.ok(!generic.includes("Marketing Automation (HubSpot)"));
    });
  });

  describe("marketing and operations skills on sales titles", () => {
    const suggest = (title, department, limit) =>
      getContextualSkillSuggestions({ title, department, catalog, limit });

    for (const [title, department, skill] of [
      ["Sales & Marketing Manager", "Sales", "Content Marketing"],
      ["Digital Marketing & Sales Executive", "Marketing", "Content Marketing"],
      ["Manager (Sales & Marketing)", "Sales", "Content Marketing"],
      ["Sales Operations Manager", "Operations", "Operations Management"],
    ]) {
      test(`"${title}" shows both sets`, () => {
        const shown = suggest(title, department, DROPDOWN_LIMIT).slice(0, PANEL_LIMIT);
        assert.ok(shown.includes("B2B Sales"), shown.join(", "));
        assert.ok(shown.includes(skill), shown.join(", "));
      });
    }

    for (const [title, department, skill] of [
      ["Business Development (Marketing) Manager", "Sales", "Content Marketing"],
      ["Business Development (Marketing) Manager", "Marketing", "Content Marketing"],
      ["Business Development Manager", "Operations", "Operations Management"],
      ["Regional Sales Manager (Operations)", "Operations", "Operations Management"],
    ]) {
      test(`"${title}" in ${department} gets sales skills only`, () => {
        const all = suggest(title, department, 50);
        assert.ok(all.includes("B2B Sales"));
        assert.ok(!all.includes(skill), all.join(", "));
      });
    }
  });

  describe("everyday words in the JD", () => {
    const techCatalog = [
      ...catalog,
      { id: "18", name: "React", category: "TECHNICAL" },
      { id: "19", name: "Go", category: "TECHNICAL" },
      { id: "20", name: "SEO/SEM", category: "TECHNICAL" },
    ];
    const suggest = (description, title = "Office Coordinator") =>
      getContextualSkillSuggestions({ title, description, catalog: techCatalog, limit: 50 });

    for (const text of [
      "Interested candidates can share their CV with HR.",
      "Shift: 9 hr per day.",
      "The employee will be on the payroll of the client.",
      "Mobile: +91 98XXXXXX10",
      "Mobile phone and laptop provided. Must own an Android phone.",
      "Ability to react quickly to changing priorities.",
      "Express your ideas clearly in meetings.",
      "Ensure swift resolution of queries and spark new ideas.",
      "Own the Go-to-Market plan and every go-live.",
      "Coordinate with the sales team and track revenue reports.",
      "Our infrastructure includes five plants.",
      "Work with the UI team and the product manager.",
      "Use analytics to improve reports.",
      "Reports to the CFO.",
      "Support client onboarding and retention with the customer success team.",
      "Join sprint planning and refine user stories with the product owner.",
      "Quality assurance of documents.",
      "Final sem students can apply.",
      "Follow us on social media or visit www.example.net.",
      "We are a leading semiconductor manufacturing company.",
    ]) {
      test(`suggests nothing for "${text}"`, () => assert.deepEqual(suggest(text), []));
    }

    for (const [text, skill] of [
      ["HR generalist who runs payroll processing.", "Human Resources"],
      ["Mobile app development for iOS and Android.", "Flutter"],
      ["Build screens in React.js and TypeScript.", "React"],
      ["Achieve monthly sales targets through cold calling.", "B2B Sales"],
      ["Own the product roadmap end to end.", "Product Management"],
      ["Create wireframes and UX design in Figma.", "Figma"],
      ["Services in .NET and C#.", "C#"],
      ["Backend services in Go.", "Go"],
    ]) {
      test(`still suggests ${skill} for "${text}"`, () => assert.ok(suggest(text).includes(skill)));
    }
  });

  // The backend has the same two lists in ai-screening.service.spec.ts.
  describe("designer titles", () => {
    const suggest = (title, department) =>
      getContextualSkillSuggestions({ title, department, catalog, limit: 50 });

    for (const title of [
      "Analog IC Designer",
      "PCB Layout Designer",
      "Lead Designer - VLSI",
      "Interior Designer",
      "Product Design Engineer",
    ]) {
      test(`"${title}" doesn't get Figma`, () => {
        for (const department of ["", "Engineering", "Design"]) {
          assert.ok(!suggest(title, department).includes("Figma"), department);
        }
      });
    }

    for (const title of [
      "Product Designer",
      "UI/UX Designer",
      "Senior Graphic Designer",
      "Designer",
      "Lead Designer",
    ]) {
      test(`"${title}" gets Figma`, () => {
        for (const department of ["", "Design"]) {
          assert.ok(suggest(title, department).includes("Figma"), department);
        }
      });
    }
  });
});

test("withoutSkillOverlap keeps a skill in Mandatory only", () => {
  const form = {
    title: "Sales Manager",
    mandatorySkills: ["Negotiation", "CRM"],
    preferredSkills: ["negotiation ", "Excel", "crm"],
  };
  assert.deepEqual(withoutSkillOverlap(form), { ...form, preferredSkills: ["Excel"] });
});
