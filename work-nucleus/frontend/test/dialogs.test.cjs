// Dialogs, pop-ups and clickable cards must all work from the keyboard, in both web apps.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");
const load = require("./load-ts.cjs");

const { Dialog } = load("components/ui/dialog.tsx");
const { ConfirmDialog } = load("components/ui/confirm-dialog.tsx");
const { CandidateCard } = load("components/shared/candidate-card.tsx");

const ROOT = path.join(__dirname, "..", "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const sources = ["frontend/src", "support-admin/src"].flatMap((folder) =>
  fs
    .readdirSync(path.join(ROOT, folder), { recursive: true })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => {
      const name = path.posix.join(folder, file.split(path.sep).join("/"));
      const text = read(name);
      const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      return { name, text, tree: ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, kind) };
    }),
);

/** Runs `check` on every node and lists the places where it returns true. */
function find(check) {
  const places = [];
  for (const { name, text, tree } of sources) {
    const visit = (node) => {
      if (check(node, text)) {
        places.push(`${name}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return places;
}

const openingTag = (node) => {
  if (ts.isJsxElement(node)) return node.openingElement;
  return ts.isJsxSelfClosingElement(node) ? node : null;
};

const attribute = (tag, name) =>
  tag.attributes.properties
    .find((property) => ts.isJsxAttribute(property) && property.name.getText() === name)
    ?.initializer?.getText() ?? "";

test("no browser pop-ups: use ConfirmDialog or a toast", () => {
  const popUp = /^(window\.)?(alert|confirm|prompt)$/;
  const calls = find((node) => ts.isCallExpression(node) && popUp.test(node.expression.getText()));
  assert.deepEqual(calls, []);
});

test("windows over the page use Dialog or the focus trap", () => {
  const overlays = find((node, text) => {
    const tag = openingTag(node);
    if (!tag || !attribute(tag, "className").includes("fixed inset-0")) return false;
    if (attribute(tag, "aria-hidden")) return false; // catches clicks outside a small menu
    return !text.includes("useFocusTrap");
  });
  // The loading screen has nothing to press
  assert.deepEqual(
    overlays.filter((place) => !place.startsWith("frontend/src/components/ui/brand-loader.tsx")),
    [],
  );
});

test("whatever a mouse can click has a button or link for the keyboard", () => {
  const hasControl = (node) => {
    const tag = openingTag(node);
    if (tag && /^(button|Button|a|Link)$/.test(tag.tagName.getText())) return true;
    return ts.forEachChild(node, hasControl) ?? false;
  };
  const mouseOnly = find((node) => {
    const tag = openingTag(node);
    const onClick = tag && attribute(tag, "onClick");
    if (!onClick) return false;
    if (!/^(div|span|p|li|tr|td|section|article|Card|DataTableRow)$/.test(tag.tagName.getText())) {
      return false;
    }
    if (/^\{\(e\) => e\.stopPropagation\(\)\}$/.test(onClick)) return false;
    if (attribute(tag, "role") === '"option"') return false; // chosen with the arrow keys
    if (attribute(tag, "aria-hidden")) return false; // a backdrop
    return !hasControl(node);
  });
  // The shared row passes its caller's onClick on; callers are checked as DataTableRow
  assert.deepEqual(
    mouseOnly.filter((place) => !/\/(shared\/data-table|dialog)\.tsx:/.test(place)),
    [],
  );
});

test("a candidate card that opens something has a button, a plain one does not", () => {
  const render = (props) =>
    renderToStaticMarkup(
      React.createElement(CandidateCard, { name: "Asha Example", daysInStage: 1, slaMaxDays: 7, ...props }),
    );
  assert.match(render({ onClick() {} }), /<button type="button"[^>]*>Asha Example<\/button>/);
  assert.doesNotMatch(render({}), /<button/);
});

test("the support portal has the same dialog as the main app", () => {
  for (const [main, support] of [
    ["frontend/src/components/ui/dialog.tsx", "support-admin/src/components/dialog.tsx"],
    ["frontend/src/hooks/use-focus-trap.ts", "support-admin/src/hooks/use-focus-trap.ts"],
  ]) {
    assert.equal(read(support).replaceAll("\r\n", "\n"), read(main).replaceAll("\r\n", "\n"), support);
  }
});

test("Dialog tells screen readers its name and that the page behind is off limits", () => {
  const html = renderToStaticMarkup(
    React.createElement(Dialog, { "aria-label": "Share role", className: "bg-black/60" }, "Hello"),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /aria-label="Share role"/);
  assert.match(html, /tabindex="-1"/);
  assert.match(html, /bg-black\/60/);
  assert.doesNotMatch(html, /bg-slate-900\/40/); // replaced, not added to
});

test("ConfirmDialog starts on Cancel, or on its field when it has one", () => {
  const render = (props) =>
    renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        open: true,
        title: "Withdraw this application?",
        confirmLabel: "Withdraw",
        onClose() {},
        onConfirm() {},
        ...props,
      }),
    );

  assert.equal(render({ open: false }), "");
  assert.match(render({}), /<button[^>]*data-autofocus[^>]*>Cancel<\/button>/);

  const withField = render({ input: { label: "Reason" } });
  assert.match(withField, /<input[^>]*autofocus/i);
  assert.doesNotMatch(withField, /data-autofocus/);
});
