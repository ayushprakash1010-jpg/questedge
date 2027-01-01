// Both web apps are light only, use text of at least 12px, and say "referral reward" on screen.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..", "..");
const files = (pattern) =>
  ["frontend/src", "support-admin/src"].flatMap((folder) =>
    fs
      .readdirSync(path.join(ROOT, folder), { recursive: true })
      .filter((file) => pattern.test(file))
      .map((file) => path.posix.join(folder, file.split(path.sep).join("/"))),
  );
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

/** Every piece of text in the code: strings, template parts and text between tags. Comments are left out. */
const texts = files(/\.tsx?$/).flatMap((file) => {
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, kind);
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      found.push({ node, text: node.text, place: `${file}:${line}` });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
});

const placesWithClass = (isBad) =>
  texts.filter(({ text }) => text.split(/\s+/).some(isBad)).map(({ place }) => place);

test("no dark mode classes, which would follow the visitor's system setting", () => {
  assert.deepEqual(placesWithClass((word) => /(^|:)dark:/.test(word)), []);
  for (const file of files(/\.css$/)) {
    assert.doesNotMatch(read(file), /\.dark\b|prefers-color-scheme/, file);
  }
  assert.match(read("frontend/src/app/globals.css"), /color-scheme:\s*light/);
});

test("no text smaller than 12px, except on paper", () => {
  const tooSmall = (word) => {
    const size = /(^|:)text-\[([\d.]+)px\]/.exec(word);
    return Boolean(size) && Number(size[2]) < 12 && !word.startsWith("print:");
  };
  assert.deepEqual(placesWithClass(tooSmall), []);
  for (const file of files(/\.css$/)) {
    const sizes = [...read(file).matchAll(/font-size:\s*([\d.]+)px/g)].map((match) => Number(match[1]));
    assert.deepEqual(sizes.filter((size) => size < 12), [], file);
  }
});

test('visible text says "referral reward", not "bounty"', () => {
  /** Words people may still type into search, and file names in imports. Neither is shown. */
  const isNeverShown = (node) => {
    const holder = ts.isArrayLiteralExpression(node.parent) ? node.parent.parent : node.parent;
    return (
      ts.isImportDeclaration(holder) ||
      (ts.isPropertyAssignment(holder) && holder.name.getText() === "keywords")
    );
  };
  const shown = texts.filter(
    ({ node, text }) => /\bbount(y|ies)\b/i.test(text) && !isNeverShown(node),
  );
  assert.deepEqual(shown.map(({ place, text }) => `${place} ${text.trim()}`), []);
});
