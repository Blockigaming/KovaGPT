import assert from "node:assert/strict";
import test from "node:test";
import * as preferences from "../../src/lib/management-list-preferences.mjs";
import { principalScopedStorageKey } from "../../src/lib/principal-browser-storage.mjs";
import { normalizeAppAccessPathname } from "../../src/lib/app-access-policy.mjs";
import * as colors from "../../src/lib/connection-colors.ts";
import { elements, loadUiModule, text } from "../helpers/ui-state-harness.mjs";

// Executes the real loading components with inert presentation bindings. These
// are state/route-contract checks; actual browser geometry has its own spec.
function fixture() {
  const state = { loaded: false, user: { id: "owner-a" }, reads: [], failStorage: false };
  const connector = { id: "gmail", label: "Gmail", description: "Read mail.", category: "Email" };
  const review = { connector, brandAsset: { src: "/gmail.svg", accent: "#ff0000" } };
  const dependencies = {
    "@/components/PagePlaceholder": { PagePlaceholder: "PagePlaceholder" },
    "lucide-react": new Proxy({}, { get: (_, key) => String(key) }),
    "@/components/auth/ClerkSafe": {
      useUser: () => ({ isLoaded: state.loaded, user: state.user }),
    },
    "@/components/WorkspacePageHeader": { WorkspacePageHeader: "WorkspacePageHeader" },
    "@/components/MemoryPageLayout": {
      MemoryPageLayout: "MemoryPageLayout",
      MemorySummaryLoading: "MemorySummaryLoading",
    },
    "@/components/ui/button": { Button: "button" },
    "@/components/ui/input": { Input: "input" },
    "@/components/ui/select": { Select: "Select", SelectTrigger: "SelectTrigger" },
    "@/components/ui/tabs": {
      Tabs: "Tabs",
      TabsContent: "TabsContent",
      TabsList: "TabsList",
      TabsTrigger: "TabsTrigger",
    },
    "@/components/DirectoryViewToggle": { DirectoryViewToggle: "DirectoryViewToggle" },
    "@/components/states": { SkeletonLine: "SkeletonLine" },
    "@/lib/principal-browser-storage.mjs": {
      principalScopedStorageKey,
      safeBrowserStorage: () => ({
        getItem(key) {
          state.reads.push(key);
          if (state.failStorage) throw new Error("Storage denied");
          return JSON.stringify({
            connectionFilter: "connected",
            query: "Owner's saved query",
            category: "Email",
          });
        },
      }),
    },
    "@/lib/management-list-preferences.mjs": preferences,
    "@/lib/plugin-review-catalog": {
      MASTER_PLUGIN_REVIEW_CATALOG: [review],
      getPluginReview: (id) => (id === "gmail" ? review : undefined),
    },
    "@/lib/connection-colors": colors,
    "@/lib/connector-page-profiles": {
      getConnectorPageProfile: () => ({
        publisher: "Google",
        overview: "Public Gmail overview.",
        write: [],
      }),
    },
  };
  for (const name of [
    "file-directories",
    "spec400-management",
    "project-directory",
    "spec400-plugins",
    "images-collection",
    "destination-loading",
  ])
    dependencies[`@/styles/${name}.css`] = {};
  const ui = loadUiModule("src/components/DestinationLoading.tsx", dependencies, {
    URLSearchParams,
  });
  return { ui, state };
}

test("Connections query destinations resolve before authentication without invoking provider code", () => {
  const { ui, state } = fixture();
  for (const [search, view] of [
    ["?connection_view=health", "health"],
    ["?integration_connected=oura", "health"],
    ["?integration_connected=whoop", "health"],
    ["?connection_view=finances", "finances"],
    ["?oauth_state_id=opaque-state", "finances"],
  ]) {
    const tree = ui.ConnectionsLoadingDirectory({ search });
    assert.equal(tree.props["data-kova-connections-pending-view"], view);
    assert.equal(elements(tree, (node) => node.type === "input").length, 0);
  }
  for (const [search, component, flag] of [
    ["?directory=submissions", "ConnectionDeveloperLoading", false],
    ["?directory=guide&plugin=gmail", "ConnectionDeveloperLoading", true],
    ["?plugin=gmail", "ConnectionDetailLoading", "gmail"],
  ]) {
    const tree = ui.ConnectionsLoading({ search });
    const destination = elements(
      tree,
      (node) => typeof node.type === "function" && node.type.name === component,
    )[0];
    assert.ok(destination, `${search} resolves to its destination surface`);
    assert.equal(
      component === "ConnectionDetailLoading" ? destination.props.id : destination.props.guide,
      flag,
    );
  }
  const unknown = ui.ConnectionsLoading({ search: "?plugin=unknown" });
  assert.ok(elements(unknown, (node) => node.type === ui.ConnectionsLoadingDirectory).length);
  assert.deepEqual(state.reads, []);
});

test("pending details and settings preserve the requested layout without live actions or private data", () => {
  const { ui, state } = fixture();
  for (const settings of [false, true]) {
    const page = ui.ConnectionsLoading({
      search: settings ? "?plugin=gmail&panel=settings" : "?plugin=gmail",
    });
    const loading = elements(page, (node) => node.type?.name === "ConnectionDetailLoading")[0];
    const detail = loading.type(loading.props);
    assert.equal(detail.props["data-panel"], settings ? "settings" : "details");
    assert.equal(
      detail.props.style["--connection-example-bg"],
      colors.getConnectionColors("gmail").background,
    );
    assert.equal(text(elements(detail, (node) => node.type === "h1")[0]), "Gmail");
    assert.equal(
      elements(detail, (node) => node.props.className === "kova-example-card").length,
      settings ? 0 : 3,
    );
    assert.ok(
      elements(detail, (node) => node.type === "button").every((node) => node.props.disabled),
    );
    assert.match(
      text(detail),
      settings
        ? /Connection settings.*View details.*Connected accounts.*Skills/u
        : /Connections.*Try in chat/u,
    );
    assert.doesNotMatch(text(detail), /Owner's saved query|owner-a/u);
  }
  assert.deepEqual(state.reads, []);
});

test("cached display preferences remain hidden until the same owner is validated", () => {
  const { ui, state } = fixture();
  let tree = ui.ConnectionsLoadingDirectory({});
  assert.equal(tree.props.value, "all");
  assert.equal(elements(tree, (node) => node.type === "input")[0].props.value, "");
  assert.deepEqual(state.reads, []);
  state.loaded = true;
  tree = ui.ConnectionsLoadingDirectory({});
  assert.equal(tree.props.value, "connected");
  assert.equal(
    elements(tree, (node) => node.type === "input")[0].props.value,
    "Owner's saved query",
  );
  assert.deepEqual(state.reads, [
    principalScopedStorageKey(preferences.PLUGIN_LIST_STORAGE_BASE, "owner-a"),
  ]);
  state.user = null;
  tree = ui.ConnectionsLoadingDirectory({});
  assert.equal(tree.props.value, "all");
  assert.equal(state.reads.length, 1);
});

test("denied optional storage keeps Connections loading usable", () => {
  const { ui, state } = fixture();
  state.loaded = true;
  state.failStorage = true;
  assert.equal(ui.ConnectionsLoadingDirectory({}).props.value, "all");
});

test("RouteLoading forwards the current destination query without reusing another route's query", () => {
  const state = { location: { pathname: "/apps", searchStr: "?connection_view=health" } };
  const { RouteLoading } = loadUiModule("src/components/RouteLoading.tsx", {
    "@tanstack/react-router": { useRouterState: ({ select }) => select(state) },
    react: { lazy: () => "AppShell", Suspense: "Suspense" },
    "lucide-react": { PanelLeft: "PanelLeft" },
    "@/components/HomeChatStartup": {
      HomeChatStartup: "HomeChatStartup",
      WorkspaceStartupSidebar: "WorkspaceStartupSidebar",
    },
    "@/components/public/ContactSupportLoading": { ContactSupportLoading: "ContactSupportLoading" },
    "@/components/public/PublicShell": { PublicShell: "PublicShell" },
    "@/components/DestinationLoading": { DestinationLoadingBody: "DestinationLoadingBody" },
    "@/components/auth/ClerkSafe": { useUser: () => ({ isLoaded: false, isSignedIn: false }) },
    "@/lib/app-access-policy.mjs": { normalizeAppAccessPathname, requiresAppAccount: () => true },
    "@/lib/public-loading-policy.mjs": { publicLoadingLayout: () => null },
  });
  const body = (props) =>
    elements(RouteLoading(props), (node) => node.type === "DestinationLoadingBody")[0];
  assert.equal(body({ pathname: "/apps" }).props.search, "?connection_view=health");
  assert.equal(
    body({ pathname: "/apps", search: "?directory=guide" }).props.search,
    "?directory=guide",
  );
  state.location.pathname = "/library";
  assert.equal(body({ pathname: "/apps" }).props.search, "");
});

test("translation placeholders never duplicate the page landmark during account checks", () => {
  const { ui } = fixture();
  const canvas = ui.DestinationLoadingBody({ pathname: "/translate/english-to-urdu" });
  assert.equal(canvas.type, "div");
  assert.equal(canvas.props.id, undefined);
  assert.equal(canvas.props["aria-hidden"], "true");
});
