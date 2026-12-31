const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const load = require("./load-ts.cjs");

const { buildJobPostingSchema } = load("lib/job-posting-schema.ts");
const { collectPublicJobLinks } = load("lib/public-job-links.ts");
const { preferServer } = load("lib/stored-copy.ts");

const LIMITS = { freshMs: 60_000, usableMs: 3_600_000, waitMs: 20 };
const copyAged = (ageMs) => async () => ({ value: "copy", loadedAt: Date.now() - ageMs });

describe("a stored copy of a public job", () => {
  test("is used without asking the server while it is fresh", async () => {
    const loadNow = () => assert.fail("asked the server");
    assert.equal(await preferServer(copyAged(1_000), loadNow, LIMITS), "copy");
  });

  test("gives way to the server's answer once it is older", async () => {
    // null: the role is gone, so its old copy must not come back.
    assert.equal(await preferServer(copyAged(120_000), async () => null, LIMITS), null);
  });

  test("stands in while the server is waking up", async () => {
    const fails = () => Promise.reject(new Error("HTTP 502"));
    assert.equal(await preferServer(copyAged(120_000), fails, LIMITS), "copy");
    const hangs = () => new Promise(() => {});
    assert.equal(await preferServer(copyAged(120_000), hangs, LIMITS), "copy");
  });

  test("is never used past its limit", async () => {
    const fails = () => Promise.reject(new Error("HTTP 502"));
    await assert.rejects(preferServer(copyAged(3_700_000), fails, LIMITS), /502/);
  });
});

const JOB = {
  kind: "mandate",
  id: "0b0f0c9e-0000-4000-8000-000000000001",
  slug: "senior-engineer-1a2b",
  title: "Senior Engineer",
  organization: "Example Labs",
  organizationProfile: { id: "org-secret-id", name: "Example Labs", website: "https://example.com" },
  location: "Bengaluru, India",
  workModel: "Hybrid",
  employmentType: "Full-time",
  requiredExperience: "5–8 years",
  numberOfOpenings: 2,
  compensationMin: 2_000_000,
  compensationMax: 3_000_000,
  currency: "INR",
  description: "ABOUT THE ROLE\nBuild <fast> systems & tools.\n\nREQUIREMENTS\n- 5 years < 8 years",
  mandatorySkills: ["Go", "SQL"],
  preferredSkills: [],
  acceptsDirectApply: true,
  acceptsReferrals: true,
  status: "ACTIVE",
  applicationDeadline: "2027-03-01T00:00:00.000Z",
  publishedAt: "2026-12-20T10:00:00.000Z",
  isClosed: false,
  isDeadlinePassed: false,
};
const URL = "https://questedge.example/jobs/senior-engineer-1a2b";
const schemaFor = (changes) => buildJobPostingSchema({ ...JOB, ...changes }, URL);

describe("buildJobPostingSchema", () => {
  test("gives Google every detail it asks for", () => {
    const schema = JSON.parse(JSON.stringify(schemaFor()));
    assert.deepEqual(schema, {
      "@context": "https://schema.org/",
      "@type": "JobPosting",
      title: "Senior Engineer",
      description:
        "<p>ABOUT THE ROLE<br>Build   systems &amp; tools.</p><p>REQUIREMENTS<br>- 5 years &lt; 8 years</p>",
      datePosted: "2026-12-20T10:00:00.000Z",
      validThrough: "2027-03-01T00:00:00.000Z",
      employmentType: "FULL_TIME",
      hiringOrganization: {
        "@type": "Organization",
        name: "Example Labs",
        sameAs: "https://example.com",
      },
      identifier: { "@type": "PropertyValue", name: "QuestEdge", value: "senior-engineer-1a2b" },
      jobLocation: {
        "@type": "Place",
        address: { "@type": "PostalAddress", addressLocality: "Bengaluru", addressCountry: "IN" },
      },
      baseSalary: {
        "@type": "MonetaryAmount",
        currency: "INR",
        value: {
          "@type": "QuantitativeValue",
          minValue: 2_000_000,
          maxValue: 3_000_000,
          unitText: "YEAR",
        },
      },
      experienceRequirements: "5–8 years",
      skills: "Go, SQL",
      totalJobOpenings: 2,
      directApply: true,
      url: URL,
    });
  });

  test("never gives away the website or the account behind a hidden or renamed employer", () => {
    const hidden = {
      organization: "Confidential Client",
      organizationProfile: {
        id: "org-secret-id",
        name: "Confidential Client",
        website: "https://real-client.example",
        isConfidential: true,
      },
    };
    const renamed = {
      organization: "A fintech company",
      organizationProfile: { id: "org-secret-id", name: "Real Client", website: "https://real-client.example" },
    };
    for (const changes of [hidden, renamed]) {
      const text = JSON.stringify(schemaFor(changes));
      assert.doesNotMatch(text, /real.client|org-secret-id|sameAs/i);
      assert.match(text, new RegExp(changes.organization));
    }
    assert.doesNotMatch(JSON.stringify(schemaFor()), /org-secret-id|0b0f0c9e/);
  });

  test("is left out for closed roles and roles without a posting date or description", () => {
    assert.equal(schemaFor({ isClosed: true }), null);
    assert.equal(schemaFor({ publishedAt: null }), null);
    assert.equal(schemaFor({ description: " ", summary: null }), null);
  });

  test("describes remote roles by country, and guesses no country it cannot know", () => {
    const remote = schemaFor({ workModel: "Remote", location: null });
    assert.equal(remote.jobLocationType, "TELECOMMUTE");
    assert.deepEqual(remote.applicantLocationRequirements, { "@type": "Country", name: "IN" });
    assert.equal(remote.jobLocation, undefined);

    assert.equal(schemaFor({ location: "Dubai" }).jobLocation.address.addressCountry, "AE");
    const unknown = schemaFor({ location: "Oslo", currency: "EUR" });
    assert.equal(unknown.jobLocation.address.addressCountry, undefined);
  });

  test("maps our employment types to schema.org ones", () => {
    const types = ["Full-time", "Contract", "Part-time", "Internship", "Something else"];
    assert.deepEqual(
      types.map((employmentType) => schemaFor({ employmentType }).employmentType),
      ["FULL_TIME", "CONTRACTOR", "PART_TIME", "INTERN", undefined],
    );
    assert.equal(schemaFor({ compensationMin: null, compensationMax: null }).baseSalary, undefined);
  });
});

describe("collectPublicJobLinks", () => {
  const job = (id, changes) => ({
    id,
    publicSlug: `role-${id}`,
    status: "ACTIVE",
    updatedAt: "2026-12-30T00:00:00.000Z",
    organization: { id: "org-secret-id", name: "Example Labs" },
    ...changes,
  });

  test("reads every page and keeps only links and dates", async () => {
    const pages = [[job("1"), job("2", { publicSlug: null })], [job("1"), job("3", { status: "PAUSED" })]];
    const asked = [];
    const links = await collectPublicJobLinks(async (page, limit) => {
      asked.push([page, limit]);
      return { data: pages[page - 1], meta: { hasNextPage: page < pages.length } };
    });
    assert.deepEqual(asked, [[1, 100], [2, 100]]);
    assert.deepEqual(links, [
      { slug: "role-1", updatedAt: "2026-12-30T00:00:00.000Z" },
      { slug: "2", updatedAt: "2026-12-30T00:00:00.000Z" },
    ]);
  });
});
