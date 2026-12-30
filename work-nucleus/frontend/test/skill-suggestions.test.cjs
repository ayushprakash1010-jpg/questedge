const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { getContextualSkillSuggestions } = load("lib/skill-suggestions.ts");

const catalog = [
  { id: "1", name: "CRM (Salesforce)", category: "TECHNICAL", industry: "Sales" },
  { id: "2", name: "ERP Systems (SAP)", category: "TECHNICAL", industry: "Manufacturing" },
  { id: "3", name: "Content Marketing", category: "DOMAIN", industry: "Marketing" },
  { id: "4", name: "Social Media Marketing", category: "DOMAIN", industry: "Marketing" },
  { id: "5", name: "Operations Management", category: "DOMAIN", industry: "Operations" },
  { id: "6", name: "Supply Chain Management", category: "DOMAIN", industry: "Operations" },
];

describe("getContextualSkillSuggestions", () => {
  test("drops vendor assumptions for generic CRM mentions on BD (Marketing) / Operations roles", () => {
    const suggestions = getContextualSkillSuggestions({
      title: "Energy O&M Business Development (Marketing) Manager",
      department: "Operations",
      description:
        "Drive B2B sales, client acquisition, and pipeline reviews. Maintain accurate CRM records and forecasts. Familiarity with CRM systems is an advantage.",
      catalog,
      limit: 12,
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
      limit: 12,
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
      limit: 12,
    });

    assert.ok(suggestions.includes("CRM (Salesforce)"));
  });

  test("does not suggest SAP for generic ERP mentions, but still suggests it for SAP", () => {
    const genericErp = getContextualSkillSuggestions({
      title: "Plant Coordinator",
      department: "Operations",
      description: "Update dispatch logs in the company ERP.",
      catalog,
      limit: 12,
    });
    assert.ok(genericErp.includes("ERP Systems"));
    assert.ok(!genericErp.includes("ERP Systems (SAP)"));

    const sapRole = getContextualSkillSuggestions({
      title: "Plant Coordinator",
      department: "Operations",
      description: "Manage inventory planning in SAP.",
      catalog,
      limit: 12,
    });
    assert.ok(sapRole.includes("ERP Systems (SAP)"));
  });

  test("keeps digital-marketing suggestions for real marketing roles and hybrid sales/digital JDs", () => {
    const marketingRole = getContextualSkillSuggestions({
      title: "Marketing Manager",
      department: "Marketing",
      description: "Own demand generation campaigns.",
      catalog,
      limit: 12,
    });
    assert.ok(marketingRole.includes("Content Marketing"));
    assert.ok(marketingRole.includes("Social Media Marketing"));

    const hybridRole = getContextualSkillSuggestions({
      title: "Sales & Marketing Manager",
      department: "Sales",
      description: "Run SEO, Google Ads, and partner outbound sales.",
      catalog,
      limit: 12,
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
      limit: 12,
    });
    assert.ok(opsRole.includes("Operations Management"));
    assert.ok(opsRole.includes("Supply Chain Management"));
    assert.ok(opsRole.includes("ERP Systems"));
    assert.ok(!opsRole.includes("ERP Systems (SAP)"));
  });
});
