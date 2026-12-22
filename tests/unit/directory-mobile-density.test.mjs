import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { nodes, text, reactFixture } from "../helpers/kova-react-fixture.mjs";

// Render the real route's header action expression without fetching account data.
function headerActions(route, state) {
  const source = ts.createSourceFile(
    route,
    readFileSync(`src/routes/${route}.tsx`, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let expression;
  let createHelper = "";
  const visit = (node) => {
    if (
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(source) === "WorkspacePageHeader"
    ) {
      expression = node.attributes.properties.find(
        (attribute) => attribute.name?.getText(source) === "actions",
      )?.initializer?.expression;
    }
    if (route === "projects" && ts.isFunctionDeclaration(node) && node.name?.text === "openCreate")
      createHelper = node.getText(source);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(expression, `Missing ${route} header actions`);
  const jsx = ts.createPrinter().printNode(ts.EmitHint.Expression, expression, source);
  const compiled = ts.transpileModule(`${createHelper}\nexport const actions = (${jsx});`, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  const element = (type, props) => ({ type, props });
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      assert.equal(name, "react/jsx-runtime");
      return { jsx: element, jsxs: element };
    },
    Button: "button",
    RefreshCw: "refresh-icon",
    Upload: "upload-icon",
    Plus: "plus-icon",
    ...state,
  });
  return nodes(exports.actions);
}

test("compact Library refresh keeps its name, loading guard, and the Library refresh action", () => {
  const called = [];
  const state = {
    principalReady: true,
    isSignedIn: false,
    loading: false,
    folderBusy: false,
    sharesLoading: false,
    refreshLibrary: () => called.push("library"),
    loadShares: () => called.push("shares"),
  };
  const refresh = headerActions("library", state).find((node) => node.type === "button");
  assert.equal(refresh.props["aria-label"], "Refresh Library");
  assert.equal(refresh.props.title, "Refresh Library");
  assert.match(text(refresh), /Refresh/);
  assert.equal(refresh.props.disabled, false);
  refresh.props.onClick();
  assert.deepEqual(called, ["library"]);
  for (const flag of ["loading", "folderBusy"]) {
    assert.equal(
      headerActions("library", { ...state, [flag]: true }).find((node) => node.type === "button")
        .props.disabled,
      true,
    );
  }
});

test("Library reserves disabled header controls without handlers until its principal is ready", () => {
  for (const isSignedIn of [false, true]) {
    const called = [];
    const controls = headerActions("library", {
      principalReady: false,
      isSignedIn,
      loading: false,
      folderBusy: false,
      refreshLibrary: () => called.push("refresh"),
      setUploadOpen: () => called.push("upload"),
    }).filter((node) => node.type === "button");
    assert.deepEqual(
      controls.map((node) => text(node)),
      isSignedIn ? ["Refresh", "Upload"] : ["Refresh"],
    );
    for (const control of controls) {
      assert.equal(control.props.disabled, true);
      assert.equal(control.props.onClick, undefined);
      assert.deepEqual(
        Object.entries(control.props).filter(
          ([name, value]) => /^on[A-Z]/u.test(name) && value != null,
        ),
        [],
        "An unresolved principal must not receive an action handler",
      );
    }
    assert.deepEqual(called, []);
  }
});

test("Library enables Upload only for a ready signed-in principal", () => {
  const opened = [];
  const state = {
    principalReady: true,
    isSignedIn: true,
    loading: false,
    folderBusy: false,
    refreshLibrary: () => {},
    setUploadOpen: (open) => opened.push(open),
  };
  const upload = headerActions("library", state).find(
    (node) => node.type === "button" && text(node) === "Upload",
  );
  assert.ok(upload);
  assert.equal(upload.props.disabled, false);
  upload.props.onClick();
  assert.deepEqual(opened, [true]);
  assert.equal(
    headerActions("library", { ...state, isSignedIn: false }).filter(
      (node) => node.type === "button" && text(node) === "Upload",
    ).length,
    0,
  );
});

test("Projects keeps full-label creation and return focus without Templates", () => {
  const opened = [];
  const returnFocus = { current: null };
  const actions = headerActions("projects", {
    isSignedIn: true,
    isLoading: false,
    userKey: "owner-a",
    createContextRef: { current: { isLoaded: true, isSignedIn: true, userKey: "owner-a" } },
    createActiveRef: { current: true },
    createBusyRef: { current: false },
    createEpochRef: { current: 1 },
    createSessionRef: { current: null },
    createOriginRef: { current: null },
    createFailureFocusRef: { current: null },
    setCreateError: () => {},
    createReturnFocusRef: returnFocus,
    window: { location: { href: "https://review.invalid/projects" } },
    setCreateOpen: (open) => opened.push(["create", open]),
  });
  const create = actions.find((node) => node.type === "button" && /New project/.test(text(node)));
  assert.ok(create);
  const trigger = {};
  create.props.onClick({ currentTarget: trigger });
  assert.equal(returnFocus.current, trigger);
  assert.equal(
    actions.filter((node) => node.props?.["aria-label"] === "Project templates").length,
    0,
  );
  assert.deepEqual(opened, [["create", true]]);
});

test("density changes stay mobile-scoped and preserve touch targets and the active timer", () => {
  const css = readFileSync("src/styles/file-directories.css", "utf8");
  const phone = css.slice(css.indexOf("@media (max-width: 767px)"));
  assert.match(phone, /--page-padding: 16px 20px 40px;/);
  assert.match(phone, /grid-template-columns: minmax\(0, 1fr\) 140px;/);
  assert.match(phone, /\.kova-project-create\s*\{[^}]*width: 140px;/);
  assert.doesNotMatch(
    readFileSync("src/routes/projects.tsx", "utf8"),
    /ProjectTemplatesDialog|kova-project-templates/,
  );
  assert.match(phone, /button\[aria-controls="kova-timers-panel"\]\s*\{[^}]*min-height: 44px;/);
  assert.match(phone, /:has\(\.tabular-nums\)\s*> span:last-child/);
  assert.match(phone, /\.kova-project-file-link\s*\{[^}]*min-height: 0;/);
  assert.match(css, /\.kova-project-file-link\s*\{[^}]*min-height: 190px;/);
  for (const route of ["library", "projects"]) {
    const source = readFileSync(`src/routes/${route}.tsx`, "utf8");
    assert.match(source, /aria-label="(?:Sort Library|Sort projects)"/);
    assert.match(source, /<DirectoryViewToggle\b/);
  }
  for (const gridFirst of [true, false]) {
    let selected = "list";
    const toggle = reactFixture(
      "src/components/DirectoryViewToggle.tsx",
      (exports) => () =>
        exports.DirectoryViewToggle({
          view: selected,
          label: "Directory view",
          gridFirst,
          onChange: (value) => (selected = value),
        }),
    );
    toggle.render();
    const buttons = toggle.nodes().filter((node) => node.type === "button");
    assert.deepEqual(
      buttons.map((node) => node.props["aria-label"]),
      gridFirst ? ["Grid view", "List view"] : ["List view", "Grid view"],
    );
    const grid = toggle.find("button", (node) => node.props["aria-label"] === "Grid view");
    assert.equal(grid.props["aria-pressed"], false);
    assert.match(grid.props.className, /min-h-11 min-w-11/);
    grid.props.onClick();
    toggle.render();
    assert.equal(selected, "grid");
    assert.equal(
      toggle.find("button", (node) => node.props["aria-label"] === "Grid view").props[
        "aria-pressed"
      ],
      true,
    );
  }
});
