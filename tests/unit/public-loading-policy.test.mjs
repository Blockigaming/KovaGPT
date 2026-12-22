import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import {
  normalizeAppAccessPathname,
  requiresAppAccount,
} from "../../src/lib/app-access-policy.mjs";
import { publicLoadingLayout } from "../../src/lib/public-loading-policy.mjs";
import { PUBLIC_WEBSITE_NOINDEX_PATHS } from "../../src/lib/public-website-paths.mjs";
import { elements, loadUiModule } from "../helpers/ui-state-harness.mjs";

test("account classification follows case and trailing-slash aliases accepted by the router", () => {
  const root = createRootRoute();
  const route = createRoute({ getParentRoute: () => root, path: "apps" });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/APPS/"] }),
  });
  assert.equal(router.state.location.pathname, "/APPS/");
  assert.ok(router.matchRoutes("/APPS/").some((match) => match.routeId === "/apps"));
  for (const path of [
    "/Apps",
    "/APPS/",
    "/Projects/Example",
    "/DEVELOPERS/CONNECTIONS/",
    "/developers/Console/private",
    "/apps/gmail/CONNECT",
    "/Code-Helper/private",
    "/%61pps",
  ])
    assert.equal(requiresAppAccount(path), true, path);
  for (const path of [
    "/apps/gmail/",
    "/APPS/GMAIL/",
    "/Code-Helper/",
    "/Connect/?from=learn",
    "/Research-Assistant/#examples",
    "/About/",
  ])
    assert.equal(requiresAppAccount(path), false, path);
  assert.equal(normalizeAppAccessPathname("/Apps/Gmail///?from=learn#read"), "/apps/gmail");
});

test("invalid and ambiguous paths fail closed without widening public exceptions", () => {
  for (const path of [
    undefined,
    null,
    42,
    {},
    "",
    "apps",
    "https://kovagpt.com/apps",
    "//apps",
    "/\\apps",
    "/apps\u0000",
    "/apps/../about",
    "/apps//gmail",
    "/apps%2fgmail",
    "/apps%5cgmail",
    "/apps/%ZZ",
    "/apps/%2e%2e/about",
  ])
    assert.equal(requiresAppAccount(path), true, String(path));
  for (const path of [
    "/apps/gmail/private",
    "/apps/github/connect",
    "/connect/action",
    "/code-helper/private-action",
    "/research-assistant/private-action",
  ])
    assert.equal(requiresAppAccount(path.toUpperCase() + "/"), true, path);
});

test("known noindex public pages retain their actual shell without borrowing it for other layouts", () => {
  for (const path of PUBLIC_WEBSITE_NOINDEX_PATHS)
    assert.equal(publicLoadingLayout(path), "public-shell", path);
  for (const path of ["/about", "/pricing", "/connect", "/apps/gmail/", "/DEVELOPERS/DOCS/"])
    assert.equal(publicLoadingLayout(path), "public-shell", path);
  assert.equal(publicLoadingLayout("/OVERVIEW/"), "overview");
  for (const path of [
    "/",
    "/Apps/",
    "/developers/connections",
    "/login",
    "/signup",
    "/share/opaque",
    "/unknown-page",
    "//about",
  ])
    assert.equal(publicLoadingLayout(path), null, path);
});

test("the rendered pending public shell preserves overview styling and keeps private aliases gated", () => {
  const state = { location: { pathname: "/", searchStr: "" } };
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
    "@/lib/app-access-policy.mjs": { normalizeAppAccessPathname, requiresAppAccount },
    "@/lib/public-loading-policy.mjs": { publicLoadingLayout },
  });
  for (const path of [
    "/legal/terms",
    "/developers/docs",
    "/connect",
    "/apps/gmail/",
    "/overview/",
  ]) {
    const tree = RouteLoading({ pathname: path });
    assert.equal(elements(tree, (node) => node.type === "PublicShell").length, 1, path);
    assert.equal(elements(tree, (node) => node.type === "WorkspaceStartupSidebar").length, 0, path);
    const main = elements(tree, (node) => node.type === "main")[0];
    assert.equal(main.props.className.includes("public-overview"), path === "/overview/");
  }
  const privateTree = RouteLoading({ pathname: "/Apps/" });
  assert.equal(elements(privateTree, (node) => node.type === "WorkspaceStartupSidebar").length, 1);
  assert.equal(
    elements(privateTree, (node) => node.type === "DestinationLoadingBody")[0].props.pathname,
    "/apps",
  );
  for (const path of ["/login", "/signup", "/share/opaque", "/unknown-page"]) {
    const tree = RouteLoading({ pathname: path });
    assert.equal(elements(tree, (node) => node.type === "PublicShell").length, 0, path);
    assert.equal(elements(tree, (node) => node.type === "WorkspaceStartupSidebar").length, 0, path);
  }
});
