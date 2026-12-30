import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { deferred, settle } from "../helpers/ui-state-harness.mjs";
import {
  CONNECTION_FLOWS,
  canReadConnection,
  connectionAccounts,
  hasConnectionScopes,
} from "../../src/integrations/connection-flows.mjs";

const source = readFileSync("src/routes/apps.tsx", "utf8");
const file = ts.createSourceFile(
  "apps.tsx",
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
  nodes.find((node) => ts.isVariableDeclaration(node) && node.name.getText(file) === name)
    .initializer;
const contextGuard = nodes
  .find(
    (node) =>
      ts.isIfStatement(node) &&
      node.expression.getText(file) ===
        "googleRefreshScopeRef.current.context !== googleRefreshContext",
  )
  .getText(file);
const cleanup = nodes
  .find(
    (node) =>
      ts.isCallExpression(node) &&
      node.expression.getText(file) === "useEffect" &&
      node.arguments[0]?.getText(file).includes("googleRefreshScopeRef.current.epoch += 1"),
  )
  .arguments[0].getText(file);
const elementWith = (attribute, value) =>
  nodes.find(
    (node) =>
      ts.isJsxElement(node) &&
      node.openingElement.attributes.properties.some(
        (attr) =>
          ts.isJsxAttribute(attr) &&
          attr.name.getText(file) === attribute &&
          attr.initializer?.text === value,
      ),
  );
function compile(text, deps) {
  return new Function(
    ...Object.keys(deps),
    ts.transpileModule(text, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText,
  )(...Object.values(deps));
}
const googleServiceAccess = compile(
  `${nodes
    .find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "googleServiceAccess")
    .getText(file)}; return googleServiceAccess;`,
  {},
);
const hasGoogleServiceGrant = compile(
  `${nodes
    .find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "hasGoogleServiceGrant")
    .getText(file)}; return hasGoogleServiceGrant;`,
  { googleServiceAccess },
);
const all = (tree) =>
  !tree || typeof tree !== "object" ? [] : [tree, ...(tree.children ?? []).flatMap(all)];
const textOf = (tree) =>
  typeof tree === "string" || typeof tree === "number"
    ? String(tree)
    : (tree?.children ?? []).map(textOf).join(" ");
const React = {
  createElement: (type, props, ...children) => ({
    type,
    props: props ?? {},
    children: children.flat(Infinity).filter((child) => child !== false && child != null),
  }),
};
function focusFixture() {
  const calls = [],
    pending = [];
  const document = { body: {}, activeElement: null };
  const element = (name) => ({
    name,
    isConnected: true,
    hidden: false,
    inert: false,
    disabled: false,
    getClientRects() {
      return this.hidden ? [] : [{}];
    },
    closest() {
      return this.inert ? {} : null;
    },
    focus(options) {
      calls.push(["focus", name, options]);
      document.activeElement = this;
    },
  });
  const target = element("Google connection status"),
    trigger = element("Refresh status"),
    later = element("Close details");
  document.activeElement = trigger;
  const state = {
    googleLoading: false,
    googleStatus: { connected: false, state: "temporarily_unavailable" },
  };
  const deps = {
    React,
    document,
    window: { location: { href: "https://local.invalid/apps" } },
    isLoaded: true,
    isSignedIn: true,
    activityReady: true,
    principal: "user:owner-a",
    userKey: "owner-a",
    principalRef: { current: "user:owner-a" },
    generationRef: { current: 0 },
    googleRequestRef: { current: 0 },
    googleBusyRef: { current: false },
    googleStatusRef: { current: target },
    googleRefreshScopeRef: { current: { context: "user:owner-a:gmail:0", epoch: 0 } },
    googleRefreshContext: "user:owner-a:gmail:0",
    googleRefreshEpoch: 0,
    googleRefreshGeneration: 0,
    googleRefreshRequest: 0,
    googleRefreshUrl: "https://local.invalid/apps",
    visibleSelectedApp: { id: "gmail" },
    tierStatus: "ready",
    tier: "plus",
    visibleGoogleLoading: false,
    isGoogleId: (id) => ["google", "gmail", "google-drive", "google-calendar"].includes(id),
    setGoogleLoading(value) {
      calls.push(["loading", value]);
      state.googleLoading = value;
    },
    setGoogleStatus(value) {
      state.googleStatus = value;
    },
    getGoogleStatus() {
      calls.push(["request"]);
      const request = deferred();
      pending.push(request);
      return request.promise;
    },
  };
  deps.refreshGoogle = compile(
    `return (${variable("refreshGoogle").arguments[0].getText(file)});`,
    deps,
  );
  const refresh = () =>
    compile(
      `return (${variable("refreshGoogleStatus").getText(file)});`,
      deps,
    )({ currentTarget: trigger });
  const unmount = compile(`return (${cleanup});`, deps)();
  return {
    calls,
    pending,
    document,
    target,
    trigger,
    later,
    state,
    deps,
    refresh,
    unmount,
    context(next) {
      compile(contextGuard, { ...deps, googleRefreshContext: next });
    },
    render() {
      return compile(
        `return (${elementWith("aria-label", "Google connection status").getText(file)});`,
        {
          ...deps,
          visibleGoogleLoading: state.googleLoading,
          visibleGoogleStatus: state.googleStatus,
          isGoogleConnected: (id) =>
            !!state.googleStatus?.connected &&
            (id === "google" || googleServiceAccess(id, state.googleStatus).read === true),
          googleBusy: false,
          Button: "button",
          handleConnect() {},
          handleUseInChat() {},
          stateOf: () => "temporarily_unavailable",
          refreshGoogleStatus: refresh,
        },
      );
    },
  };
}

test("explicit Google Refresh focuses a stable named region before disabling its button", async () => {
  const f = focusFixture();
  const unavailable = f.render();
  f.refresh();
  assert.deepEqual(f.calls.slice(0, 3), [
    ["focus", "Google connection status", { preventScroll: true }],
    ["loading", true],
    ["request"],
  ]);
  const pending = f.render();
  assert.equal(pending.props["aria-busy"], true);
  assert.match(textOf(pending), /Updating Google accounts/);
  assert.equal(
    all(pending).find((node) => node.type === "button" && textOf(node).includes("Refresh status"))
      .props.disabled,
    true,
  );
  f.pending[0].reject(new Error("Synthetic unavailable"));
  await settle();
  const failed = f.render();
  assert.match(textOf(failed), /Google account status is unavailable/);
  assert.equal(
    all(failed).find((node) => node.type === "button" && textOf(node) === "Connect").props.disabled,
    true,
  );
  for (const view of [unavailable, pending, failed]) {
    assert.equal(view.type, "section");
    assert.equal(view.props.ref, f.deps.googleStatusRef);
    assert.equal(view.props.role, "region");
    assert.equal(view.props["aria-label"], "Google connection status");
    assert.equal(view.props.tabIndex, -1);
  }
  assert.equal(f.document.activeElement, f.target);
  assert.equal(f.calls.filter(([kind]) => kind === "focus").length, 1);
});

for (const outcome of ["success", "failure"]) {
  test(`Google ${outcome} preserves focus after later user interaction`, async () => {
    const f = focusFixture();
    f.refresh();
    f.document.activeElement = f.later;
    if (outcome === "success") f.pending[0].resolve({ connected: false, state: "disconnected" });
    else f.pending[0].reject(new Error("Synthetic unavailable"));
    await settle();
    assert.equal(f.document.activeElement, f.later);
    assert.equal(f.calls.filter(([kind]) => kind === "focus").length, 1);
  });
}

test("initial status reads never take focus and repeated explicit clicks do not duplicate reads", async () => {
  const initial = focusFixture();
  const request = initial.deps.refreshGoogle();
  initial.pending[0].resolve({ connected: false, state: "disconnected" });
  await request;
  assert.equal(initial.calls.filter(([kind]) => kind === "focus").length, 0);
  const explicit = focusFixture();
  explicit.refresh();
  explicit.refresh();
  assert.equal(explicit.pending.length, 1);
  assert.equal(explicit.calls.filter(([kind]) => kind === "focus").length, 1);
});

for (const change of [
  "account",
  "provider",
  "closed",
  "closed-reopened",
  "route",
  "cleared",
  "unmounted",
  "busy",
  "loading",
  "disabled",
  "detached-trigger",
  "signed-out",
]) {
  test(`stale Google Refresh is inert after ${change}`, () => {
    const f = focusFixture();
    if (change === "account") f.deps.principalRef.current = "user:owner-b";
    if (change === "provider") f.context("user:owner-a:google-drive:0");
    if (change === "closed" || change === "closed-reopened") f.context("user:owner-a:closed:0");
    if (change === "closed-reopened") f.context("user:owner-a:gmail:0");
    if (change === "route") f.deps.window.location.href = "https://local.invalid/library";
    if (change === "cleared") f.deps.generationRef.current += 1;
    if (change === "unmounted") f.unmount();
    if (change === "busy") f.deps.googleBusyRef.current = true;
    if (change === "loading") f.deps.visibleGoogleLoading = true;
    if (change === "disabled") f.trigger.disabled = true;
    if (change === "detached-trigger") f.trigger.isConnected = false;
    if (change === "signed-out") f.deps.isSignedIn = false;
    f.refresh();
    assert.deepEqual(f.calls, []);
  });
}

for (const invalid of ["hidden", "inert", "detached", "missing", "later-focus"]) {
  test(`Google Refresh does not take focus for ${invalid}`, () => {
    const f = focusFixture();
    if (invalid === "hidden") f.target.hidden = true;
    if (invalid === "inert") f.target.inert = true;
    if (invalid === "detached") f.target.isConnected = false;
    if (invalid === "missing") f.deps.googleStatusRef.current = null;
    if (invalid === "later-focus") f.document.activeElement = f.later;
    f.refresh();
    assert.equal(f.calls.filter(([kind]) => kind === "focus").length, 0);
    assert.equal(f.pending.length, 1);
  });
}

test("pointer activation starting from body moves focus to Google status", () => {
  const f = focusFixture();
  f.document.activeElement = f.document.body;
  f.refresh();
  assert.equal(f.document.activeElement, f.target);
});

function countFixture(overrides = {}) {
  const ids = ["google", "gmail", "google-drive", "google-docs", "google-calendar", "github"];
  const deps = {
    React,
    CONNECTION_FLOWS,
    canReadConnection,
    connectionAccounts,
    hasConnectionScopes,
    configuredOf: () => false,
    NATIVE_HEALTH_IDS: new Set(["apple-health", "android-health-connect"]),
    googleServiceAccess,
    hasGoogleServiceGrant,
    otherConnections: {
      data: { accounts: [], configuredProviders: [] },
      loading: false,
      error: false,
    },
    WORKING_IDS: new Set([...ids, "plaid"]),
    isLoaded: true,
    isSignedIn: true,
    activityReady: true,
    visibleGoogleLoading: false,
    googleBusy: false,
    githubLoading: false,
    githubLoadError: false,
    visibleGoogleStatus: { connected: false, state: "disconnected", accounts: [] },
    visibleGithubData: { configured: true, health: "healthy", accounts: [] },
    connecting: {},
    failed: {},
    isGoogleId: (id) => id !== "github" && ids.includes(id),
    connectionFilter: "connected",
    query: "",
    category: "all",
    filtered: [],
    ...overrides,
  };
  if (!("providerListPending" in overrides))
    deps.providerListPending = compile(
      `return (${variable("providerListPending").getText(file)});`,
      deps,
    );
  for (const name of ["isGoogleConnected", "stateOf", "hasConnection"])
    deps[name] = compile(`return (${variable(name).getText(file)});`, deps);
  deps.catalog = [...ids, "slack"].map((id) => ({ id }));
  for (const name of [
    "connectionCountState",
    "connectedStatusMessage",
    "connectedStatusUnverified",
  ]) {
    deps[name] = compile(`return (${variable(name).getText(file)});`, deps);
  }
  // The directory no longer prints a running total; count the providers it treats as connected.
  deps.connectedCount = deps.catalog.filter((item) => deps.hasConnection(item.id)).length;
  return {
    ...deps,
    empty: () =>
      compile(`return (${elementWith("className", "spec400-plugin-empty").getText(file)});`, {
        ...deps,
        Search: "icon",
        Button: "button",
        setQuery() {},
        setCategory() {},
        setConnectionFilter() {},
      }),
  };
}

test("verified disconnected providers alone produce a zero count and disconnected empty state", () => {
  const f = countFixture();
  assert.equal(f.connectionCountState, "ready");
  assert.equal(f.connectedCount, 0);
  assert.match(textOf(f.empty()), /No connections yet/);
});

for (const [name, overrides, expected] of [
  ["unresolved auth", { isLoaded: false }, "Unknown"],
  ["principal transition", { activityReady: false }, "Checking…"],
  ["Google pending", { visibleGoogleLoading: true }, "Checking…"],
  ["GitHub pending", { githubLoading: true }, "Checking…"],
  ["Google busy", { googleBusy: true }, "Checking…"],
  [
    "Google failed",
    { visibleGoogleStatus: { connected: false, state: "temporarily_unavailable" } },
    "Unavailable",
  ],
  ["GitHub failed", { githubLoadError: true, visibleGithubData: null }, "Unavailable"],
  ["missing Google status", { visibleGoogleStatus: null }, "Unknown"],
  [
    "unconfigured GitHub",
    { visibleGithubData: { configured: false, accounts: [] } },
    "Unavailable",
  ],
]) {
  test(`${name} does not claim Connected 0 or No connections yet`, () => {
    const f = countFixture(overrides);
    assert.equal(
      f.connectionCountState,
      { Unknown: "unknown", "Checking…": "checking", Unavailable: "unavailable" }[expected],
    );
    assert.equal(f.connectedStatusUnverified, true);
    assert.doesNotMatch(textOf(f.empty()), /No connections yet|connect an account/);
  });
}

test("pending/error counts never re-label stale retained records as current totals", () => {
  const accounts = [
    {
      id: "account-a",
      state: "reauthorization_required",
      has: {
        gmail: true,
        gmailWrite: false,
        calendar: true,
        calendarWrite: false,
        drive: true,
        driveWrite: false,
      },
    },
  ];
  const ready = countFixture({
    visibleGoogleStatus: { connected: false, state: "reauthorization_required", accounts },
  });
  // The aggregate Google record and the four services its scopes cover.
  assert.equal(ready.connectedCount, 5);
  assert.equal(ready.hasConnection("google-docs"), true);
  assert.equal(ready.hasConnection("gmail"), true);
  const pending = countFixture({
    visibleGoogleStatus: ready.visibleGoogleStatus,
    visibleGoogleLoading: true,
  });
  assert.equal(pending.connectionCountState, "checking");
  const failed = countFixture({
    visibleGoogleStatus: { ...ready.visibleGoogleStatus, state: "temporarily_unavailable" },
  });
  assert.equal(failed.connectionCountState, "unavailable");
  assert.equal(failed.hasConnection("gmail"), true);
});

test("expired Google credentials remain manageable only for previously granted services", () => {
  for (const [has, services] of [
    [undefined, []],
    [{ gmail: true }, ["gmail"]],
    [{ calendar: true }, ["google-calendar"]],
    [{ drive: true }, ["google-drive", "google-docs"]],
    [{ gmail: true, drive: true }, ["gmail", "google-drive", "google-docs"]],
  ]) {
    const account = { id: "account-a", connected: false, state: "reauthorization_required", has };
    const f = countFixture({ visibleGoogleStatus: { ...account, accounts: [account] } });
    assert.equal(f.connectedCount, 1 + services.length);
    assert.equal(f.hasConnection("google"), true);
    for (const id of ["gmail", "google-calendar", "google-drive", "google-docs"]) {
      assert.equal(f.hasConnection(id), services.includes(id), id);
      assert.equal(f.stateOf(id), services.includes(id) ? "reauthorize" : "idle", id);
    }
  }
});

test("All retains its catalog result count while Connected is unverified", () => {
  const f = countFixture({
    connectionFilter: "all",
    visibleGoogleLoading: true,
    filtered: [{}, {}],
  });
  assert.equal(f.connectedStatusUnverified, false);
  assert.equal(f.filtered.length, 2);
});

test("the separate bank adapter cannot mark verified directory status unavailable", () => {
  const f = countFixture({
    WORKING_IDS: new Set(["google", "gmail", "google-drive", "google-calendar", "github", "plaid"]),
  });
  assert.equal(f.connectionCountState, "ready");
  assert.equal(f.connectedCount, 0);
  assert.equal(f.connectedStatusUnverified, false);
});

test("verified connected providers report their real total without planned plugins affecting availability", () => {
  const f = countFixture({
    visibleGoogleStatus: {
      connected: true,
      state: "connected",
      has: { gmail: true, calendar: true, drive: true },
      accounts: [{ id: "google-a", state: "connected" }],
    },
    visibleGithubData: {
      configured: true,
      health: "healthy",
      accounts: [{ id: "github-a", status: "connected" }],
    },
  });
  assert.equal(f.connectionCountState, "ready");
  assert.equal(f.connectedCount, 6);
  assert.equal(f.stateOf("google-docs"), "connected");
  assert.equal(f.hasConnection("google-docs"), true);
  assert.equal(f.stateOf("slack"), "temporarily_unavailable");
  assert.equal(f.hasConnection("slack"), false);
});

test("a successful Google refresh retains the same focus region and enables Connect only after verification", async () => {
  const f = focusFixture();
  f.refresh();
  f.pending[0].resolve({ connected: false, state: "disconnected", accounts: [] });
  await settle();
  const ready = f.render();
  assert.equal(ready.props.ref, f.deps.googleStatusRef);
  assert.equal(ready.props["aria-label"], "Google connection status");
  assert.equal(ready.props["aria-busy"], false);
  assert.equal(f.document.activeElement, f.target);
  assert.match(textOf(ready), /No Google accounts are connected/);
  assert.equal(
    all(ready).find((node) => node.type === "button" && textOf(node) === "Connect").props.disabled,
    false,
  );
});

test("provider-backed connections read as being checked, not Coming soon, before the provider list arrives", () => {
  const loading = countFixture({
    otherConnections: { data: null, loading: false, error: false },
  });
  assert.equal(loading.providerListPending, true);
  const configuredOf = compile(`return (${variable("configuredOf").getText(file)});`, {
    ...loading,
    notionKeyConfigured: false,
    notionOAuthConfigured: false,
    CONFIGURED_CONNECTORS: new Set(),
  });
  const stateOf = compile(`return (${variable("stateOf").getText(file)});`, {
    ...loading,
    configuredOf,
    notionKeyConfigured: false,
  });
  for (const id of ["slack", "notion", "oura"]) {
    assert.equal(configuredOf(id), true, id);
    assert.equal(stateOf(id), "syncing", id);
  }
  const loaded = countFixture();
  assert.equal(loaded.providerListPending, false);
  const loadedConfiguredOf = compile(`return (${variable("configuredOf").getText(file)});`, {
    ...loaded,
    notionKeyConfigured: false,
    notionOAuthConfigured: false,
    CONFIGURED_CONNECTORS: new Set(),
  });
  assert.equal(loadedConfiguredOf("slack"), false);
});
