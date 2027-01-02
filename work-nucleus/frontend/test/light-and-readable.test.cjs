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

test("fonts come from the project, so that a build never waits for Google", () => {
  const downloads = texts.filter(({ text }) => text === "next/font/google");
  assert.deepEqual(downloads.map(({ place }) => place), []);
});

test("small grey text is readable on the grey page backgrounds", () => {
  for (const app of ["frontend", "support-admin"]) {
    const css = read(`${app}/src/app/globals.css`);
    const brightness = (name) => {
      const hex = new RegExp(`--color-${name}:\\s*#([0-9a-f]{6})`, "i").exec(css)[1];
      const [red, green, blue] = [0, 2, 4]
        .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
        .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    // slate-100 is the darkest of our light greys; WCAG AA asks for 4.5 to 1
    const contrast = (brightness("slate-100") + 0.05) / (brightness("slate-500") + 0.05);
    assert.ok(contrast >= 4.5, `${app}: text-slate-500 on slate-100 is ${contrast.toFixed(2)} to 1`);
    assert.match(css, /--color-muted-foreground:\s*var\(--color-slate-500\)/, app);
  }
});
