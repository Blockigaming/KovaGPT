import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { libraryItemDetailPath } from "../../src/lib/library-detail.ts";
import {
  createHookHarness,
  deferred,
  elements,
  loadUiModule,
  settle,
  text,
} from "../helpers/ui-state-harness.mjs";

const expected = ["Preview", "Rename", "Use in chat", "Copy link", "Share", "Delete"];
function parse(path) {
  const source = readFileSync(path, "utf8");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const nodes = [];
  const visit = (node) => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return { source, ast, nodes };
}
const directory = parse("src/routes/projects.tsx");
const detail = parse("src/routes/projects.$projectId.tsx");
function compile(code, dependencies) {
  return new Function(
    ...Object.keys(dependencies),
    ts.transpileModule(code, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText,
  )(...Object.values(dependencies));
}
function menu(module, marker, dependencies) {
  const node = module.nodes.find(
    (node) =>
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(module.ast) === "DropdownMenuContent" &&
      node.getText(module.ast).includes(marker),
  );
  assert.ok(node);
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  };
  const controls = Object.fromEntries(
    [
      "DropdownMenuContent",
      "DropdownMenuItem",
      "DropdownMenuSeparator",
      "Eye",
      "Pencil",
      "MessageSquarePlus",
      "LinkIcon",
      "Share2",
      "Trash2",
    ].map((name) => [name, name]),
  );
  const tree = compile(`return (${node.getText(module.ast)});`, {
    React,
    ...controls,
    ...dependencies,
  });
  const rows = elements(tree, (node) => node.type === "DropdownMenuItem");
  return { content: tree, rows, row: (label) => rows.find((row) => text(row).trim() === label) };
}

for (const role of ["owner", "editor", "viewer"])
  test(`project directory has exactly six actions and ${role} permission boundaries`, () => {
    const calls = [];
    const p = {
      id: "project",
      name: "Project",
      role,
      archived_at: null,
      deletion_requested_at: null,
    };
    const deps = {
      p,
      deletingProjectIds: new Set(),
      ...Object.fromEntries(
        [
          "openProjectPreview",
          "openRename",
          "startFreshProjectChat",
          "copyProjectLink",
          "shareProject",
          "setDeletingProject",
        ].map((name) => [name, (value) => calls.push([name, value])]),
      ),
    };
    const { rows, row } = menu(directory, "openProjectPreview(p)", deps);
    assert.deepEqual(
      rows.map((row) => text(row).trim()),
      expected,
    );
    for (const name of ["Rename", "Share", "Delete"])
      assert.equal(row(name).props.disabled, role !== "owner");
    for (const name of ["Preview", "Use in chat", "Copy link"])
      assert.equal(row(name).props.disabled, false);
    row("Preview").props.onClick();
    row("Use in chat").props.onClick();
    assert.deepEqual(calls, [
      ["openProjectPreview", p],
      ["startFreshProjectChat", p],
    ]);
  });

for (const isOwner of [true, false])
  test(`project detail has the same exact menu for ${isOwner ? "owners" : "members"}`, () => {
    const deps = {
      isOwner,
      archived: false,
      requestKey: "owner:project",
      currentRequestKeyRef: { current: "owner:project" },
      projectPreviewOriginRef: { current: null },
      renameFocusRequested: { current: null },
      window: { location: { href: "https://kova.test/projects/project" } },
      setPreviewProjectKey() {},
      setTab() {},
      startFreshCurrentProjectChat() {},
      copyCurrentProjectLink() {},
      openProjectDelete() {},
    };
    const { rows, row } = menu(detail, "setPreviewProjectKey(requestKey)", deps);
    assert.deepEqual(
      rows.map((row) => text(row).trim()),
      expected,
    );
    for (const name of ["Rename", "Share", "Delete"])
      assert.equal(row(name).props.disabled, !isOwner);
  });

test("project Rename transfers focus on menu close, including an already selected Settings tab", () => {
  const calls = [],
    renameFocusRequested = { current: null };
  const { content, row } = menu(detail, "setPreviewProjectKey(requestKey)", {
    isOwner: true,
    archived: false,
    requestKey: "owner:project",
    currentRequestKeyRef: { current: "owner:project" },
    renameFocusRequested,
    projectPreviewOriginRef: { current: null },
    setPreviewProjectKey() {},
    setTab: (value) => calls.push(["tab", value]),
    startFreshCurrentProjectChat() {},
    copyCurrentProjectLink() {},
    openProjectDelete() {},
    document: {
      getElementById: (id) => ({ focus: (options) => calls.push(["focus", id, options]) }),
    },
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    row("Rename").props.onSelect();
    assert.equal(renameFocusRequested.current, "owner:project");
    assert.deepEqual(calls.at(-1), ["tab", "settings"]);
    content.props.onCloseAutoFocus({ preventDefault: () => calls.push(["preventDefault"]) });
    assert.equal(renameFocusRequested.current, null);
    assert.deepEqual(calls.slice(-2), [
      ["preventDefault"],
      ["focus", "project-settings-name", { preventScroll: true }],
    ]);
  }
  const previous = calls.length;
  content.props.onCloseAutoFocus({ preventDefault: () => calls.push(["preventDefault"]) });
  assert.equal(calls.length, previous, "unrelated menu closes retain normal trigger focus");
});

for (const scenario of [
  { label: "a different account or project", current: "another:project", isOwner: true },
  { label: "a member", current: "owner:project", isOwner: false },
  { label: "an archived project", current: "owner:project", isOwner: true, archived: true },
])
  test(`project Rename cannot transfer focus for ${scenario.label}`, () => {
    const calls = [],
      renameFocusRequested = { current: null };
    const { content, row } = menu(detail, "setPreviewProjectKey(requestKey)", {
      isOwner: scenario.isOwner,
      archived: scenario.archived ?? false,
      requestKey: "owner:project",
      currentRequestKeyRef: { current: scenario.current },
      renameFocusRequested,
      projectPreviewOriginRef: { current: null },
      setPreviewProjectKey() {},
      setTab: () => calls.push("tab"),
      startFreshCurrentProjectChat() {},
      copyCurrentProjectLink() {},
      openProjectDelete() {},
      document: { getElementById: () => ({ focus: () => calls.push("focus") }) },
    });
    row("Rename").props.onSelect();
    assert.equal(renameFocusRequested.current, null);
    renameFocusRequested.current = "owner:project";
    content.props.onCloseAutoFocus({ preventDefault: () => calls.push("preventDefault") });
    assert.equal(renameFocusRequested.current, null, "retired focus intent is discarded");
    assert.deepEqual(calls, []);
  });

test("project Use in chat stages only the current project identity and opens a fresh chat", () => {
  const declaration = directory.nodes.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "startFreshProjectChat",
  );
  const calls = [],
    window = { location: { href: "/projects" } };
  const deps = {
    isLoaded: true,
    isSignedIn: true,
    userKey: "owner",
    currentUserKeyRef: { current: "owner" },
    stageFreshChatContext: (...args) => {
      calls.push(args);
      return true;
    },
    toast: { error: (...args) => calls.push(args) },
    window,
  };
  const run = compile(`${declaration.getText(directory.ast)}; return startFreshProjectChat;`, deps);
  const p = {
    id: "project",
    name: "Research",
    system_prompt: "Do not transfer draft text",
    files: ["private"],
    archived_at: null,
    deletion_requested_at: null,
  };
  run(p);
  assert.deepEqual(calls, [
    ["owner", { kind: "project", project: { id: "project", name: "Research" } }],
  ]);
  assert.equal(window.location.href, "/");
  deps.currentUserKeyRef.current = "another-owner";
  run(p);
  assert.equal(calls.length, 1);
});

for (const [name, module] of [
  ["directory", directory],
  ["detail", detail],
])
  test(`project ${name} portal movement keeps preview focus and restores it only after closing`, () => {
    const element = module.nodes.find(
      (node) =>
        ts.isJsxSelfClosingElement(node) &&
        node.tagName.getText(module.ast) === "ProjectPreviewDialog",
    );
    const attribute = element.attributes.properties.find(
      (node) => ts.isJsxAttribute(node) && node.name.getText(module.ast) === "onCloseAutoFocus",
    );
    const calls = [],
      trigger = {},
      origin = {
        owner: "owner",
        project: { id: "project" },
        key: "owner:project",
        url: "/projects",
      },
      originRef = { current: origin },
      openRef = { current: true };
    const close = compile(`return (${attribute.initializer.expression.getText(module.ast)});`, {
      projectPreviewOpenRef: openRef,
      projectPreviewOrigin: originRef,
      previewProject: origin,
      projectMenuTriggers: { current: new Map([["project", trigger]]) },
      currentUserKeyRef: { current: "owner" },
      projectPreviewOriginRef: originRef,
      projectMoreRef: { current: trigger },
      currentRequestKeyRef: { current: "owner:project" },
      restoreDialogFocus: (...args) => calls.push(args),
    });
    let prevented = 0;
    const event = { preventDefault: () => prevented++ };
    close(event);
    assert.equal(prevented, 1);
    assert.equal(originRef.current, origin);
    assert.deepEqual(calls, []);
    openRef.current = false;
    close(event);
    assert.equal(prevented, 2);
    assert.equal(originRef.current, null);
    assert.deepEqual(calls, [[trigger, "/projects", false]]);
  });

test("retired version screen is removed while authenticated version storage APIs remain", () => {
  assert.equal(existsSync("src/components/LibraryVersionsDialog.tsx"), false);
  assert.doesNotMatch(
    readFileSync("src/routes/library.tsx", "utf8"),
    /LibraryVersionsDialog|Versions and replacement|>\s*Reuse in chat/,
  );
  assert.ok(existsSync("src/lib/library-items-client.ts"));
  assert.ok(existsSync("src/routes/api/library/items.ts"));
  assert.match(
    readFileSync("src/lib/library-items-client.ts", "utf8"),
    /readLibraryItemAtGeneration/,
  );
});

const owner = "22222222-2222-4222-8222-222222222222",
  projectId = "33333333-3333-4333-8333-333333333333";
function previewFixture() {
  const hooks = createHookHarness(),
    calls = [];
  const auth = { isLoaded: true, isSignedIn: true, user: { id: owner } };
  let current = true;
  const request = (name) => (input) => {
    const pending = deferred();
    calls.push({ name, input, ...pending });
    return pending.promise;
  };
  const getProject = request("project"),
    listFiles = request("files");
  const { ProjectPreviewDialog } = loadUiModule(
    "src/components/ProjectPreviewDialog.tsx",
    {
      react: hooks.react,
      "@/styles/project-preview.css": {},
      "@tanstack/react-start": { useServerFn: (fn) => fn },
      "@/components/auth/ClerkSafe": { useUser: () => auth },
      "@/components/TypedFilePreview": { TypedFilePreview: "TypedFilePreview" },
      "@/components/ui/button": { Button: "Button" },
      "@/components/ui/dialog": Object.fromEntries(
        ["Dialog", "DialogContent", "DialogTitle", "DialogDescription"].map((name) => [name, name]),
      ),
      "@/lib/projects.functions": { getProject },
      "@/lib/project-workspace.functions": { listFiles },
    },
    { AbortController, Error },
  );
  const props = {
    owner,
    projectId,
    isCurrent: () => current,
    onClose() {},
    onCloseAutoFocus() {},
    onUseInChat() {},
  };
  return {
    auth,
    calls,
    hooks,
    props,
    invalidate: () => {
      current = false;
    },
    render: () => hooks.render(ProjectPreviewDialog, props),
  };
}

test("project preview revalidates membership before files and never publishes signed URLs", async () => {
  const f = previewFixture();
  f.render();
  assert.equal(f.calls.length, 1);
  f.calls[0].resolve({
    id: projectId,
    name: "Research",
    system_prompt: "Use verified data",
    description: "A private project",
    role: "owner",
  });
  await settle();
  assert.equal(f.calls[1].name, "files");
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls[1].input.data)), {
    project_id: projectId,
    kind: "all",
  });
  f.calls[1].resolve([
    {
      id: "file",
      project_id: projectId,
      name: "Sales.csv",
      mime_type: "text/csv",
      signed_url: "https://secret.invalid/file?token=private",
    },
  ]);
  await settle();
  const viewer = elements(f.render(), (node) => node.type === "TypedFilePreview")[0];
  assert.ok(viewer);
  assert.match(viewer.props.source.text, /Use verified data/);
  assert.match(viewer.props.source.text, /Sales.csv/);
  assert.doesNotMatch(viewer.props.source.text, /secret|token/);
});

for (const phase of ["project", "files"])
  test(`project preview aborts and rejects late ${phase} content after account change`, async () => {
    const f = previewFixture();
    f.render();
    if (phase === "files") {
      f.calls[0].resolve({ id: projectId, name: "Private A" });
      await settle();
    }
    const pending = f.calls.at(-1);
    f.auth.user = { id: "another-owner" };
    assert.equal(f.render(), null);
    assert.equal(pending.input.signal.aborted, true);
    pending.resolve(
      phase === "files"
        ? [{ project_id: projectId, name: "Private file" }]
        : { id: projectId, name: "Private A" },
    );
    await settle();
    assert.equal(f.render(), null);
    assert.equal(f.calls.length, phase === "files" ? 2 : 1);
  });

test("project preview fails closed when the project disappears or files belong to another project", async () => {
  const missing = previewFixture();
  missing.render();
  missing.calls[0].resolve(null);
  await settle();
  assert.equal(missing.calls.length, 1);
  assert.match(text(missing.render()), /could not be previewed/);
  const crossed = previewFixture();
  crossed.render();
  crossed.calls[0].resolve({ id: projectId, name: "Research" });
  await settle();
  crossed.calls[1].resolve([{ project_id: "another-project", name: "Private file" }]);
  await settle();
  const tree = crossed.render();
  assert.match(text(tree), /could not be previewed/);
  assert.equal(elements(tree, (node) => node.type === "TypedFilePreview").length, 0);
});

test("Library Share emits an access-required identity link and ignores delayed feedback after invalidation", async () => {
  const hooks = createHookHarness(),
    pending = deferred(),
    copied = [];
  let current = true;
  const { LibraryShareDialog } = loadUiModule(
    "src/components/LibraryShareDialog.tsx",
    {
      react: hooks.react,
      "lucide-react": { Link: "Link", Share2: "Share2" },
      "@/components/ui/button": { Button: "Button" },
      "@/components/ui/input": { Input: "Input" },
      "@/components/ui/dialog": Object.fromEntries(
        ["Dialog", "DialogContent", "DialogTitle", "DialogDescription"].map((name) => [name, name]),
      ),
      "@/lib/library-detail": { libraryItemDetailPath },
    },
    {
      URL,
      Error,
      window: { location: { origin: "https://kova.test" } },
      navigator: {
        clipboard: {
          writeText(value) {
            copied.push(value);
            return pending.promise;
          },
        },
      },
    },
  );
  const item = {
    id: projectId,
    content_generation: "44444444-4444-4444-8444-444444444444",
    title: "Private report",
    file_url: "https://secret.invalid?token=private",
    content_text: "Private contents",
  };
  const props = { item, isCurrent: () => current, onClose() {}, onCloseAutoFocus() {} };
  const render = () => hooks.render(LibraryShareDialog, props);
  const tree = render();
  assert.match(text(tree), /does not make the item public/);
  elements(
    tree,
    (node) => node.type === "Button" && text(node).includes("Copy link"),
  )[0].props.onClick();
  assert.deepEqual(copied, [
    `https://kova.test/library?item=${projectId}&generation=${item.content_generation}`,
  ]);
  current = false;
  pending.resolve();
  await settle();
  assert.doesNotMatch(text(render()), /Link copied/);
});
