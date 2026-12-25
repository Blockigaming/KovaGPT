import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import postcss from "postcss";
import {
  SIDEBAR_SHORTCUTS,
  DEFAULT_SIDEBAR_SHORTCUTS,
  readSidebarShortcuts,
  saveSidebarShortcuts,
  sidebarShortcutsKey,
} from "../../src/lib/sidebar-shortcuts.mjs";

import { SIDEBAR_ITEMS, DEFAULT_SIDEBAR_LAYOUT } from "../../src/lib/sidebar-layout.mjs";

const source = readFileSync("src/components/Sidebar.tsx", "utf8");
const file = ts.createSourceFile(
  "Sidebar.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const nodes = [];
const visit = (node) => {
  nodes.push(node);
  ts.forEachChild(node, visit);
};
visit(file);
const variable = (name) =>
  nodes
    .find((node) => ts.isVariableDeclaration(node) && node.name.getText(file) === name)
    .initializer.getText(file);
const rail = nodes
  .find(
    (node) =>
      ts.isConditionalExpression(node) &&
      node.condition.getText(file) === "signedIn" &&
      node.whenTrue.getText(file).includes('aria-label="Collapsed navigation"'),
  )
  .getText(file);
const React = {
  createElement: (type, props, ...children) => ({
    type,
    props: props ?? {},
    children: children.flat(Infinity).filter(Boolean),
  }),
};
function compile(text, deps) {
  return new Function(
    ...Object.keys(deps),
    ts.transpileModule(text, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText,
  )(...Object.values(deps));
}
function all(tree) {
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...(tree.children ?? []).flatMap(all)];
}
const accountMenuFocusSource = nodes.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === "preserveAccountMenuFocus",
);
const preserveAccountMenuFocus = compile(`return (${accountMenuFocusSource.getText(file)});`, {});

function fixture(options = {}) {
  const calls = [];
  const deps = {
    t: (text) => text,
    React,
    preserveAccountMenuFocus,
    SIDEBAR_SHORTCUTS,
    SIDEBAR_ITEMS,
    sidebarStyle: {},
    signedIn: true,
    canSchedule: true,
    mapsReleaseApproved: false,
    inboxAccounts: { accounts: [] },
    mobileViewport: false,
    isIOSApp: false,
    railShortcuts: [],
    collapsed: true,
    compactOnly: false,
    open: false,
    displayName: "Synthetic user",
    planLabel: "Plan",
    avatarUrl: null,
    accountInitial: "S",
    accountEmail: "owner@example.test",
    tier: "plus",
    tierStatus: "ready",
    onOpenHelp: () => calls.push(["help"]),
    setLogoutConfirmOpen: (next) => calls.push(["logout", next]),
    expandButtonRef: { current: null },
    railKeyboardTriggerRef: { current: null },
    drawerRef: { current: null },
    onNew: () => calls.push(["new"]),
    onToggle: () => calls.push(["toggle"]),
    onExpand: undefined,
    onOpenWorkspaceSearch: () => calls.push(["search"]),
    setSearchOpen: (value) =>
      calls.push(["local-search", typeof value === "function" ? value(false) : value]),
    searchOpen: false,
    workspaceSearchOpen: false,
    searchReturnFocusRef: { current: null },
    cancelPendingSelection: () => {},
    closeAfterMobileNavigation: () => {},
    onOpenSettings: (tab) => calls.push(["settings", tab]),
    openRailPersonalization: (target) => calls.push(["customize", target]),
    requestAnimationFrame: (fn) => fn(),
    isOn: (to) => (options.path ?? "/") === to || (options.path ?? "/").startsWith(`${to}/`),
    ...Object.fromEntries(
      [
        "Link",
        "DropdownMenu",
        "DropdownMenuTrigger",
        "DropdownMenuContent",
        "DropdownMenuLabel",
        "DropdownMenuSeparator",
        "DropdownMenuItem",
        "Sparkles",
        "SettingsIcon",
        "CircleHelp",
        "LogOut",
        "RailTooltip",
        "TooltipProvider",
        "NovaLogo",
        "PanelLeft",
        "NewChatGlyph",
        "SearchGlyph",
        "MessageSquare",
        "ProjectsGlyph",
        "TasksGlyph",
        "LibraryGlyph",
        "PluginsGlyph",
        "CustomizeGlyph",
        "UserRound",
      ].map((name) => [name, name]),
    ),
    SHORTCUT_ICONS: Object.fromEntries(SIDEBAR_ITEMS.map(({ id }) => [id, `icon:${id}`])),
    ...options,
  };
  deps.navigationCovered = deps.searchOpen || deps.workspaceSearchOpen;
  deps.layout = { ...DEFAULT_SIDEBAR_LAYOUT, shortcuts: deps.railShortcuts, ...options.layout };
  deps.openChatSearch = compile(`return (${variable("openChatSearch")});`, deps);
  deps.searchButton = compile(`return (${variable("searchButton")});`, deps);
  deps.availableShortcuts = compile(`return (${variable("availableShortcuts")});`, deps);
  deps.railLink = compile(`return (${variable("railLink")});`, deps);
  deps.renderHelpSubmenu = () => "profile-help-submenu";
  deps.renderAccountMenu = compile(`return (${variable("renderAccountMenu")});`, deps);
  const tree = compile(`return (${rail});`, deps);
  const find = (label) => all(tree).find((node) => node.props["aria-label"] === label);
  const searchNode = nodes.find(
    (node) =>
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(file) === "button" &&
      node.openingElement.attributes.properties.some(
        (attribute) =>
          attribute.name?.text === "aria-label" && attribute.initializer?.text === "Search chats",
      ),
  );
  const search = compile(`return (${searchNode.getText(file)});`, { ...deps, rail: true });
  return { tree, calls, deps, find, search };
}
const primaryLabels = ["New chat", "Chat"];
const controls = (tree) => all(tree).filter(({ type }) => type === "button" || type === "Link");

function expandedFeatures(options = {}) {
  const f = fixture({ collapsed: false, open: true, ...options });
  const navigation = nodes.find(
    (node) =>
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(file) === "nav" &&
      node.openingElement.attributes.properties.some(
        (attribute) =>
          attribute.name?.text === "aria-label" &&
          attribute.initializer?.text === "KovaGPT features",
      ),
  );
  const deps = { ...f.deps, MoreGlyph: "MoreGlyph", navRow: () => "nav-row" };
  deps.icon = compile(`return (${variable("icon")});`, deps);
  deps.navLink = compile(`return (${variable("navLink")});`, deps);
  return { ...f, tree: compile(`return (${navigation.getText(file)});`, deps) };
}

test("only primary mouse-down on an open account menu preserves menu focus", () => {
  const trigger = fixture().find("Account menu");
  assert.equal(trigger.props.onMouseDown, preserveAccountMenuFocus);
  for (const [expanded, button, ctrlKey, expected] of [
    ["true", 0, false, true],
    ["false", 0, false, false],
    ["true", 0, true, false],
    ["true", 1, false, false],
    ["true", 2, false, false],
  ]) {
    let prevented = false;
    trigger.props.onMouseDown({
      button,
      ctrlKey,
      currentTarget: { getAttribute: (name) => (name === "aria-expanded" ? expanded : null) },
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.equal(prevented, expected);
  }
});

test("expanded navigation preserves saved shortcut order without displaying Work", () => {
  const f = expandedFeatures({ railShortcuts: ["library", "projects"], path: "/work" });
  assert.deepEqual(
    controls(f.tree)
      .filter(({ type }) => type === "Link")
      .map(({ props }) => props.to),
    ["/library", "/projects"],
  );
  assert.equal(controls(f.tree).filter(({ props }) => props.to === "/work").length, 0);
  assert.deepEqual(f.calls, [], "opening a direct Work URL must not change sidebar choices");
});

test("phone navigation keeps a direct Chat link and access to hidden workspace shortcuts", () => {
  const f = expandedFeatures({
    mobileViewport: true,
    railShortcuts: ["library", "projects"],
    path: "/library",
  });
  const destinations = all(f.tree).find(
    ({ props }) => props.className === "kova-sidebar-destinations",
  );
  const more = all(f.tree).find(({ type }) => type === "details");
  const links = (tree) =>
    controls(tree)
      .filter(({ type }) => type === "Link")
      .map(({ props }) => props.to);
  assert.deepEqual(links(destinations), ["/", "/library", "/projects"]);
  assert.deepEqual(links(more), [
    "/scheduled-tasks",
    "/apps",
    "/memory",
    "/settings/general",
    "/notifications",
  ]);
  assert.equal(more.props.open, undefined);
  const paths = links(f.tree);
  assert.equal(new Set(paths).size, paths.length, "each destination appears only once");
});

test("More never displays Work, including on the direct Work route", () => {
  for (const path of ["/", "/work"]) {
    const f = expandedFeatures({ railShortcuts: ["library"], path });
    const more = all(f.tree).find(({ type }) => type === "details");
    assert.equal(controls(more).filter(({ props }) => props.to === "/work").length, 0);
    assert.equal(more.props.open, undefined);
  }
  const guest = expandedFeatures({ signedIn: false, railShortcuts: ["library"] });
  assert.equal(controls(guest.tree).filter(({ props }) => props.to === "/work").length, 0);
});

for (const choices of [
  [],
  DEFAULT_SIDEBAR_SHORTCUTS,
  SIDEBAR_SHORTCUTS.map(({ id }) => id).reverse(),
]) {
  test(`customizable destinations preserve the selected order for ${choices.length} choices`, () => {
    const f = fixture({ railShortcuts: choices });
    assert.deepEqual(
      controls(f.find("Primary destinations")).map(({ props }) => props["aria-label"]),
      primaryLabels,
    );
    const expected = choices
      .map((id) => SIDEBAR_ITEMS.find((item) => item.id === id))
      .filter((item) => item && item.id !== "maps");
    assert.deepEqual(
      controls(f.find("Additional shortcuts")).map(({ props }) => props.to),
      expected.map((item) => item.to),
    );
    assert.deepEqual(f.calls, [], "render never changes stored choices");
  });
}

test("all chosen tools are configurable and Maps retains its release gate", () => {
  const f = fixture({ railShortcuts: ["maps", "projects", "library", "scheduled-tasks", "apps"] });
  assert.deepEqual(
    controls(f.find("Additional shortcuts")).map(({ props }) => props["aria-label"]),
    ["Projects", "Library", "Scheduled tasks", "Connections"],
  );
  const approved = fixture({ mapsReleaseApproved: true, railShortcuts: ["maps", "images"] });
  assert.deepEqual(
    controls(approved.find("Additional shortcuts")).map(({ props }) => props["aria-label"]),
    ["Maps"],
  );
  assert.equal(fixture().find("Additional shortcuts"), undefined);
  assert.equal(
    SIDEBAR_ITEMS.some((item) => item.id === "work"),
    false,
  );
  assert.equal(
    SIDEBAR_SHORTCUTS.some((item) => item.id === "work"),
    false,
  );
});

test("Inbox is absent even with a saved shortcut and active mail connection", () => {
  const options = { railShortcuts: ["inbox", "library"] };
  const disconnected = fixture(options);
  const connected = fixture({ ...options, inboxAccounts: { accounts: [{ id: "mail" }] } });
  for (const f of [disconnected, connected]) {
    assert.deepEqual(
      controls(f.find("Additional shortcuts")).map(({ props }) => props.to),
      ["/library"],
    );
    assert.equal(
      f.deps.availableShortcuts.some((item) => item.id === "inbox"),
      false,
    );
  }
});

test("guest/auth and scheduling gates are unchanged and hidden expanded rail is inert", () => {
  assert.equal(fixture({ signedIn: false }).tree, null);

  const nav = fixture({ collapsed: false, open: true }).find("Collapsed navigation");
  assert.equal(nav.props["aria-hidden"], true);
  assert.equal(nav.props.inert, true);
  assert.equal(nav.props["data-state"], "closed");
  assert.match(source, /const signedIn = isLoaded && isSignedIn;/);
});

for (const [path, label] of [
  ["/projects/project-1", "Projects"],
  ["/scheduled-tasks/task-1", "Scheduled tasks"],
  ["/library", "Library"],
  ["/apps/plugin-1", "Connections"],
]) {
  test(`selected destination remains marked on ${path}`, () => {
    const f = fixture({ path, railShortcuts: SIDEBAR_ITEMS.map((item) => item.id) });
    assert.deepEqual(
      controls(f.tree)
        .filter(({ props }) => props["aria-current"] === "page")
        .map(({ props }) => props["aria-label"]),
      [label],
    );
    assert.match(
      f.find(label).props.className,
      /\brelative\b/,
      "2px marker is positioned on its own target",
    );
  });
}

test("New chat, Search, customization and Settings invoke their existing callbacks once", () => {
  const f = fixture();
  f.find("New chat").props.onClick();
  f.search.props.onClick();
  const opener = {};
  f.find("Customize sidebar").props.onClick({ currentTarget: opener });
  const menu = all(f.tree).find(({ type }) => type === "DropdownMenuContent");
  const settings = all(menu).find(
    ({ type, children }) => type === "DropdownMenuItem" && children.includes("Settings"),
  );
  settings.props.onSelect();
  assert.deepEqual(f.calls, [
    ["new"],
    ["local-search", true],
    ["customize", opener],
    ["settings", undefined],
  ]);
});

test("Search without a workspace callback opens the existing chat search", () => {
  const f = fixture({ onOpenWorkspaceSearch: undefined });
  f.search.props.onClick();
  assert.deepEqual(f.calls, [["local-search", true]]);
});

test("legacy Images is filtered without losing other stored choices", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
  };
  const previous = ["projects", "library", "apps", "scheduled-tasks", "maps", "images"];
  storage.setItem(
    sidebarShortcutsKey("owner"),
    JSON.stringify({ version: 1, shortcuts: previous }),
  );
  const loaded = readSidebarShortcuts(storage, "owner");
  assert.deepEqual(
    loaded,
    previous.filter((id) => id !== "images"),
  );
  assert.ok(storage.getItem(sidebarShortcutsKey("owner")).includes("images"));
  const handler = nodes
    .find(
      (node) =>
        ts.isJsxAttribute(node) &&
        node.name.getText(file) === "onCheckedChange" &&
        node.initializer.getText(file).includes("changeRailShortcuts"),
    )
    .initializer.expression.getText(file);
  let changed;
  compile(`return (${handler});`, {
    railShortcuts: loaded,
    shortcut: { id: "maps" },
    changeRailShortcuts: (next) => {
      changed = next;
    },
  })(false);
  assert.deepEqual(
    changed,
    previous.filter((id) => id !== "images" && id !== "maps"),
  );
  assert.deepEqual(
    controls(fixture({ railShortcuts: changed }).find("Primary destinations")).map(
      ({ props }) => props["aria-label"],
    ),
    primaryLabels,
  );
  assert.match(source, /Make this space yours/);
  assert.match(source, /<legend>Navigation items<\/legend>/);
});

test("collapsed destinations use shared tooltips while the opener stays independently operable", () => {
  const f = fixture({
    railShortcuts: ["images", "discovery", "maps"],
    mapsReleaseApproved: true,
  });
  const wrappers = all(f.tree).filter(({ type }) => type === "RailTooltip");
  // The account menu and WebKit-safe opener own their native event handling.
  const opener = f.find("Expand sidebar");
  assert.equal(opener.props.title, "Expand sidebar");
  assert.equal(typeof opener.props.onPointerUp, "function");
  const navigationControls = controls(f.tree).filter(
    ({ props }) =>
      props["aria-label"] && !["Account menu", "Expand sidebar"].includes(props["aria-label"]),
  );
  assert.equal(wrappers.length, navigationControls.length);
  for (const wrapper of wrappers) {
    assert.equal(wrapper.props.label, controls(wrapper)[0].props["aria-label"]);
    assert.equal(
      controls(wrapper)[0].props.title,
      undefined,
      `${wrapper.props.label} must not show a second native title tooltip`,
    );
  }
  const component = nodes
    .find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "RailTooltip")
    .getText(file);
  const tooltip = compile(`${component}\nreturn RailTooltip;`, {
    React,
    Tooltip: "Tooltip",
    TooltipTrigger: "TooltipTrigger",
    TooltipContent: "TooltipContent",
  })({ label: "Search", children: { type: "button", props: {}, children: [] } });
  assert.equal(tooltip.type, "Tooltip");
  assert.equal(tooltip.children[0].props.asChild, true);
  assert.equal(tooltip.children[1].props.side, "right");
  assert.equal(tooltip.children[1].children[0], "Search");
  assert.equal(f.tree.type, "TooltipProvider");
});

test("collapsed rail hides search and retains its expand control", () => {
  const f = fixture();
  const header = all(f.tree).find(({ props }) => props.className === "kova-rail-header");
  assert.deepEqual(
    controls(header).map(({ props }) => props["aria-label"]),
    ["Expand sidebar"],
  );
  assert.equal(all(header).filter(({ type }) => type === "PanelLeft").length, 1);
  f.find("Expand sidebar").props.onClick({ detail: 1 });
  assert.deepEqual(f.calls, [["toggle"]]);
  const moved = fixture({ layout: { searchPosition: "navigation", newChat: false } });
  assert.deepEqual(
    controls(moved.find("Primary destinations")).map(({ props }) => props["aria-label"]),
    ["Chat"],
  );
});

test("rail geometry has a single shared owner and expands touch controls without forced strokes", () => {
  const core = postcss.parse(readFileSync("src/styles/sidebar-core.css", "utf8"));
  const dialog = postcss.parse(readFileSync("src/styles/sidebar-personalization.css", "utf8"));
  const rules = [];
  core.walkRules((rule) => rules.push(rule));
  const property = (rule, name) => rule.nodes.findLast((node) => node.prop === name)?.value;
  const shape = rules.find((rule) => rule.selector === ".kova-sidebar-rail .kova-rail-button");
  assert.equal(property(shape, "min-width"), "36px");
  assert.equal(property(shape, "min-height"), "36px");
  assert.equal(property(shape, "border-radius"), "14px");
  const width = rules.find((rule) => rule.selector === ".kova-sidebar-rail[data-kova-core-rail]");
  assert.equal(property(width, "width"), "var(--kova-sidebar-rail-width, 60px)");
  const touch = rules.find(
    (rule) =>
      rule.parent.params === "(width < 1024px)" &&
      rule.selector.includes(".kova-sidebar-rail .kova-rail-button"),
  );
  assert.equal(property(touch, "min-width"), "44px");
  assert.equal(property(touch, "min-height"), "44px");
  dialog.walkRules((rule) => assert.ok(!rule.selector.includes(".kova-sidebar-rail")));
  assert.equal(fixture().find("Collapsed navigation").props["aria-label"], "Collapsed navigation");
});

test("collapsed rail explicitly opens rather than toggling a restored sidebar closed", () => {
  let open = true;
  let expansions = 0;
  const f = fixture({
    onExpand: () => {
      expansions++;
      open = true;
    },
    onToggle: () => (open = !open),
  });
  f.find("Expand sidebar").props.onClick({ detail: 1 });
  assert.equal(expansions, 1);
  assert.equal(open, true);
});

test("keyboard rail activation records the trigger for the committed sidebar focus handoff", () => {
  const trigger = {};
  const f = fixture();
  f.find("Expand sidebar").props.onClick({ detail: 0, currentTarget: trigger });
  assert.equal(f.deps.railKeyboardTriggerRef.current, trigger);
  assert.deepEqual(f.calls, [["toggle"]]);
  f.find("Expand sidebar").props.onClick({ detail: 1, currentTarget: trigger });
  assert.equal(f.deps.railKeyboardTriggerRef.current, null);
});
