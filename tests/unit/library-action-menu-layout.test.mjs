import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const { displayLibraryTitle } = loadUiModule("src/lib/library-title.ts", {});

const source = readFileSync("src/routes/library.tsx", "utf8");
const primitive = readFileSync("src/components/ui/dropdown-menu.tsx", "utf8");
const parsed = ts.createSourceFile(
  "library.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let renderActions;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(parsed) === "renderActions")
    renderActions = node.initializer.getText(parsed);
  ts.forEachChild(node, visit);
}
visit(parsed);

function fixture({
  favorite = false,
  folderBusy = false,
  signedIn = true,
  link = true,
  id = "release-notes",
} = {}) {
  const calls = [];
  const dependencies = {
    React: {
      Fragment: "Fragment",
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    },
    ...Object.fromEntries(
      [
        "DropdownMenu",
        "DropdownMenuTrigger",
        "DropdownMenuContent",
        "DropdownMenuItem",
        "DropdownMenuSeparator",
        "Button",
        "MoreHorizontal",
        "Eye",
        "LinkIcon",
        "MessageSquarePlus",
        "Download",
        "Pencil",
        "Share2",
        "Star",
        "Trash2",
        "WorkOutputDownloadAction",
        "LibraryImageDownloadAction",
      ].map((name) => [name, name]),
    ),
    withItem: async (item, action) => action(item),
    toHandoff: (item) => ({ id: item.id }),
    ...Object.fromEntries(
      [
        "openItemPreview",
        "copyItemLink",
        "openItemShare",
        "setRenameTarget",
        "reuseInChat",
        "openInWork",
        "continueInChat",
        "addToContextPack",
        "setVersionItem",
        "openRenameItem",
        "toggleFavorite",
        "remove",
      ].map((name) => [name, (...args) => calls.push([name, ...args])]),
    ),
    userKey: "user:a",
    isSignedIn: signedIn,
    libraryItemDetailPath: () => (link ? "/library?item=fixture" : null),
    principal: "user:a",
    principalReady: true,
    libraryCleared: false,
    lifecycleGenerationRef: { current: 1 },
    deleteActionButtonsRef: { current: new Map() },
    previewMenuHandoffRef: { current: new Set() },
    previewReturnFocusRef: { current: null },
    shareMenuHandoffRef: { current: new Set() },
    deleteMenuHandoffRef: { current: new Set() },
    renameOriginRef: { current: null },
    renameMenuHandoffRef: { current: new Set() },
    window: { location: { href: "https://kova.test/library" } },
    visibleFavorites: new Set(favorite ? ["release-notes"] : []),
    folderBusy,
    bulkDeleteBusy: false,
    isImageItem: () => false,
    displayLibraryTitle,
    safeNavigationUrl: () => null,
  };
  const javascript = ts.transpileModule(`return (${renderActions});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const render = new Function(...Object.keys(dependencies), javascript)(
    ...Object.values(dependencies),
  );
  const item = { id, title: "Release notes", content_generation: "generation" };
  const menu = render(item);
  const elements = [];
  function walk(node) {
    if (!node || typeof node !== "object") return;
    elements.push(node);
    node.children?.forEach(walk);
  }
  walk(menu);
  const content = elements.find((node) => node.type === "DropdownMenuContent");
  const rows = elements.filter((node) => node.type === "DropdownMenuItem");
  const row = (label) =>
    rows.find(
      (node) =>
        node.children
          .filter((child) => typeof child === "string")
          .join("")
          .trim() === label,
    );
  return { calls, content, row, rows, item, dependencies };
}

test("Library actions inherit the shared SDK menu gutter and 32px/44px pointer geometry", () => {
  const { content } = fixture();
  assert.equal(content.props.className, "w-64", "Consumer must not replace shared row geometry");
  const item = primitive.slice(
    primitive.indexOf("const DropdownMenuItem"),
    primitive.indexOf("const DropdownMenuCheckboxItem"),
  );
  for (const expected of [
    "min-h-8",
    "gap-1.5",
    "rounded-xl",
    "px-2",
    "py-1.5",
    "[@media(pointer:coarse)]:min-h-11",
    "[&>svg]:size-[18px]",
    "[&>svg]:shrink-0",
  ]) {
    assert.ok(item.includes(expected), `Missing shared menu rule: ${expected}`);
  }
  assert.doesNotMatch(item, /\[&>svg\]:absolute/);
});

test("Library action labels get a wider menu while retaining the phone viewport clamp", () => {
  const { content } = fixture();
  assert.equal(content.props.align, "end");
  assert.ok(content.props.className.split(/\s+/).includes("w-64"));
  assert.doesNotMatch(content.props.className, /whitespace-nowrap|max-w-none|min-w-64/);
  assert.match(primitive, /collisionPadding = 8/);
  assert.ok(
    primitive.includes(
      "max-w-[min(var(--radix-dropdown-menu-content-available-width,100vw),calc(100vw-1rem))]",
    ),
  );
});

const labels = ["Preview", "Rename", "Use in chat", "Copy link", "Share", "Delete"];
const label = (node) =>
  node.children
    .filter((child) => typeof child === "string")
    .join("")
    .trim();

test("Library exposes exactly the six requested actions in order", () => {
  for (const options of [
    {},
    { signedIn: false, link: false },
    { id: "workspace:reference", link: false },
  ]) {
    const f = fixture(options);
    assert.deepEqual(f.rows.map(label), labels);
  }
});

test("Library actions retain the current item and existing delete confirmation entry point", () => {
  const { row, calls, item } = fixture();
  row("Preview").props.onSelect();
  for (const name of ["Use in chat", "Copy link", "Delete"]) row(name).props.onClick();
  row("Share").props.onSelect();
  assert.deepEqual(calls, [
    ["openItemPreview", item],
    ["reuseInChat", item],
    ["copyItemLink", item],
    ["remove", item.id],
    ["openItemShare", item],
  ]);
  assert.equal(fixture({ folderBusy: true }).row("Delete").props.disabled, true);
  assert.equal(fixture({ id: "workspace:reference" }).row("Delete").props.disabled, true);
});

test("private link and rename actions remain disabled without an authenticated durable identity", () => {
  for (const options of [{ signedIn: false }, { link: false }]) {
    const f = fixture(options);
    for (const name of ["Rename", "Copy link", "Share"])
      assert.equal(f.row(name).props.disabled, true);
    f.row("Rename").props.onSelect();
    assert.deepEqual(f.calls, []);
  }
});

test("Rename preserves its owner/generation binding and takes menu focus once", () => {
  const f = fixture();
  f.row("Rename").props.onSelect();
  const origin = f.calls[0][1];
  assert.equal(f.calls[0][0], "setRenameTarget");
  assert.equal(origin.item, f.item);
  assert.equal(origin.owner, "user:a");
  assert.equal(origin.generation, 1);
  let prevented = 0;
  const event = {
    preventDefault() {
      prevented++;
    },
  };
  f.content.props.onCloseAutoFocus(event);
  f.content.props.onCloseAutoFocus(event);
  assert.equal(prevented, 1);
});
