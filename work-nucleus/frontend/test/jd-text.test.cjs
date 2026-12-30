const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const load = require("./load-ts.cjs");

const { extractJobDescriptionText, htmlToJdText, joinPdfTextItems, normalizeJdText } =
  load("lib/jd-text.ts");
const { stripInternalRecruiterSection } = load("lib/mandate-utils.ts");
// mammoth's own dependency, so no extra package is needed to build a DOCX.
const JSZip = require(
  require.resolve("jszip", { paths: [path.dirname(require.resolve("mammoth/package.json"))] }),
);

const fileOf = (name, bytes) => ({
  name,
  size: bytes.length,
  text: async () => Buffer.from(bytes).toString("utf8"),
  arrayBuffer: async () => Uint8Array.from(bytes).buffer,
});

async function docx(paragraphs) {
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  // "\n" stands for a soft line break (Shift+Enter in Word).
  const body = paragraphs
    .map((text) => {
      const runs = text.split("\n").map((part) => `<w:r><w:t xml:space="preserve">${part}</w:t></w:r>`);
      return `<w:p>${runs.join("<w:r><w:br/></w:r>")}</w:p>`;
    })
    .join("");
  zip.file("word/document.xml", `<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array" });
}

test("a DOCX keeps its soft line breaks", async () => {
  const bytes = await docx([
    "JOB DESCRIPTION\nRegional Sales Manager",
    "Location: Pune\nWork Mode: Hybrid\nExperience: 3–6 years",
    "R&amp;D &lt;core&gt; team",
  ]);
  const { text, truncated } = await extractJobDescriptionText(fileOf("jd.docx", bytes));
  assert.equal(
    text,
    "JOB DESCRIPTION\nRegional Sales Manager\n\n" +
      "Location: Pune\nWork Mode: Hybrid\nExperience: 3–6 years\n\n" +
      "R&D <core> team",
  );
  assert.equal(truncated, false);
});

test("a recruiter block joined to the JD by soft breaks is still split off", async () => {
  const jd = "Lead the regional sales team and own the monthly targets across the west zone.";
  const bytes = await docx([
    `Role Overview\n${jd}`,
    `Reports to the VP Sales.\nRECRUITER SCREENING INPUTS\nSearch Keywords: B2B, SaaS`,
  ]);
  const { text } = await extractJobDescriptionText(fileOf("jd.docx", bytes));
  const { cleaned, removedText } = stripInternalRecruiterSection(text);
  assert.equal(cleaned, `Role Overview\n${jd}\n\nReports to the VP Sales.`);
  assert.equal(removedText, "RECRUITER SCREENING INPUTS\nSearch Keywords: B2B, SaaS");
});

test("lists, headings and tables read as plain text", () => {
  assert.equal(
    htmlToJdText(
      "<h1>Duties</h1><ul><li>Own <strong>targets</strong></li><li>Coach<ul><li>Reps</li></ul></li></ul>" +
        "<ol><li>Apply</li><li>Interview</li></ol><ol><li>Benefits</li></ol><p>Health cover</p>",
    ),
    "Duties\n\n• Own targets\n• Coach\n• Reps\n1. Apply\n2. Interview\nBenefits\n\nHealth cover",
  );
  assert.equal(
    htmlToJdText(
      "<table><tr><td><p>Location</p></td><td><p>Pune</p></td></tr>" +
        "<tr><td><p>A</p></td><td><p>B</p></td><td><p>C</p></td></tr></table>" +
        "<table><tr><td><p>Role</p><p>Lead</p></td><td></td></tr></table>",
    ),
    "Location: Pune\nA | B | C\n\nRole\n\nLead",
  );
  assert.equal(htmlToJdText('<p>Logo <img src="data:x" /></p><p>a &amp;lt; b</p>'), "Logo\n\na &lt; b");
});

test("PDF spans are joined exactly as pdf.js spaces them", () => {
  const at = (y, str, hasEOL = false) => ({ str, hasEOL, transform: [1, 0, 0, 1, 0, y] });
  const items = [
    at(700, "Work in the fin"),
    at(700, "-"),
    at(700, "tech"),
    at(700, " "),
    at(700, "space, 6"),
    at(700, "-"),
    at(700, " 10 LPA"),
    // pdf.js marks a line end with an empty item placed on the next line.
    at(680, "", true),
    at(680, "Location Pune", true),
    at(640, "Skills"),
    at(620, "Negotiation"),
  ];
  assert.equal(
    joinPdfTextItems(items),
    "Work in the fin-tech space, 6- 10 LPA\nLocation Pune\nSkills\nNegotiation",
  );
});

test("text is tidied without changing its words", () => {
  assert.equal(normalizeJdText("  A\u00a0role \r\n\r\n\r\n\r\n\tB\u200bC  "), "A role\n\nBC");
});

test("long text is cut only with a warning, and unreadable files are refused", async () => {
  const long = await extractJobDescriptionText(fileOf("jd.txt", Buffer.from("word ".repeat(9_000))));
  assert.equal(long.truncated, true);
  assert.ok(long.text.length <= 40_000);
  const refused = (file) => assert.rejects(extractJobDescriptionText(file));
  await refused(fileOf("jd.doc", Buffer.from("x")));
  await refused(fileOf("jd.txt", Buffer.from("  \n ")));
  await refused({ ...fileOf("jd.txt", Buffer.from("x")), size: 11 * 1024 * 1024 });
});
