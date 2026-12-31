const assert = require("node:assert/strict");
const { test } = require("node:test");
const load = require("./load-ts.cjs");

const { escapeCsvCell } = load("lib/pipeline-export.ts");

test("text that a spreadsheet would run as a formula stays text", () => {
  assert.equal(escapeCsvCell('=HYPERLINK("https://example.com")'), `"'=HYPERLINK(""https://example.com"")"`);
  for (const start of ["+", "-", "@", "\t", "\r"]) {
    assert.equal(escapeCsvCell(`${start}1+1`), `"'${start}1+1"`);
  }
});

test("other values are only quoted", () => {
  assert.equal(escapeCsvCell('Asha "AR" Rao, Pune'), '"Asha ""AR"" Rao, Pune"');
  assert.equal(escapeCsvCell(-500), '"-500"');
  assert.equal(escapeCsvCell(0), '"0"');
  assert.equal(escapeCsvCell(null), '""');
  assert.equal(escapeCsvCell(undefined), '""');
});
