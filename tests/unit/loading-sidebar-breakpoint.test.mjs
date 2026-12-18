import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHookHarness, loadUiModule } from "../helpers/ui-state-harness.mjs";
import { SIDEBAR_DRAWER_QUERY } from "../../src/lib/sidebar-viewport.ts";

test("loading screens show a sidebar only where the real sidebar is pinned", () => {
  const topBar = readFileSync("src/components/MobileTopBar.tsx", "utf8");
  assert.match(topBar, /kova-topbar[^"]*lg:hidden/);
  const gate = readFileSync("src/components/auth/ClerkSafe.tsx", "utf8");
  // Account checks use the destination surface. A generic sidebar here also
  // appeared over public pages, which never have workspace navigation.
  assert.doesNotMatch(gate, /<aside\b/);
  assert.match(gate, /data-kova-account-destination-loading/);
  const root = readFileSync("src/routes/__root.tsx", "utf8");
  assert.match(root, /blockWhileCheckingAccount=\{requiresAppAccount\(pathname\)\}/);
  const loading = readFileSync("src/components/RouteLoading.tsx", "utf8");
  assert.match(loading, /if \(!privateDestination\)/);
  assert.match(loading, /<PublicShell\b/);
  assert.match(loading, /<WorkspaceStartupSidebar\s*\/>/);
  const css = readFileSync("src/styles/spec400-chat.css", "utf8");
  assert.match(
    css,
    /@media \(min-width: 1024px\) \{\s*\.kova-loading-sidebar \{\s*display: block;/,
  );
  assert.doesNotMatch(css, /@media \(min-width: 768px\) \{\s*\.kova-loading-sidebar/);
  assert.match(css, /\.kova-startup-sidebar \{\s*display: none;/);
  assert.match(css, /@media \(min-width: 1024px\) \{\s*\.kova-startup-sidebar \{\s*display: flex;/);
  assert.doesNotMatch(css, /@media \(min-width: 768px\) \{\s*\.kova-startup-sidebar/);
});

test("pre-paint startup sidebar marker respects the saved device preference without auth data", () => {
  const root = readFileSync("src/routes/__root.tsx", "utf8");
  const script = root.match(/const EARLY_THEME_BOOTSTRAP = String\.raw`([\s\S]*?)`;/)?.[1];
  assert.ok(script);
  for (const saved of ["0", "1", null, "denied"]) {
    const attributes = new Map();
    const reads = [];
    vm.runInNewContext(script, {
      navigator: { userAgent: "Browser fixture" },
      localStorage: {
        getItem(key) {
          reads.push(key);
          if (key === "kova-theme-mode") return "light";
          if (saved === "denied") throw new Error("Storage denied");
          return saved;
        },
      },
      document: {
        documentElement: { setAttribute: (key, value) => attributes.set(key, value) },
        querySelector: () => ({ content: "" }),
      },
      window: { matchMedia: () => ({ matches: false }) },
    });
    assert.equal(attributes.get("data-kova-startup-sidebar"), saved === "0" ? "closed" : undefined);
    assert.deepEqual(reads, ["kova-sidebar-open", "kova-theme-mode"]);
  }
  const css = readFileSync("src/styles/spec400-chat.css", "utf8");
  assert.match(
    css,
    /:root\[data-kova-startup-sidebar="closed"\]\s+\.kova-startup-sidebar:not\(\[data-preference-ready="true"\]\)\s*\{\s*display: none;/,
  );
});

test("hydrated startup sidebar follows desktop preference and never opens the phone drawer", () => {
  for (const saved of ["0", "1"]) {
    const hooks = createHookHarness();
    let change;
    const writes = [];
    const media = {
      matches: false,
      addEventListener(_event, callback) {
        change = callback;
      },
      removeEventListener() {},
    };
    const { useSidebarPreference } = loadUiModule(
      "src/hooks/use-sidebar-preference.ts",
      {
        react: { ...hooks.react, useLayoutEffect: hooks.react.useEffect },
        "@/lib/sidebar-viewport": { SIDEBAR_DRAWER_QUERY },
      },
      {
        window: {
          matchMedia: () => media,
          localStorage: { getItem: () => saved, setItem: (...args) => writes.push(args) },
        },
        document: { querySelector: () => null },
      },
    );
    const { WorkspaceStartupSidebar } = loadUiModule("src/components/HomeChatStartup.tsx", {
      "lucide-react": new Proxy({}, { get: (_, key) => String(key) }),
      "@/components/NovaLogo": { NovaLogo: "NovaLogo" },
      "@/components/SidebarIcons": new Proxy({}, { get: (_, key) => String(key) }),
      "@/components/HomeChatFrame": { HomeChatFrame: "HomeChatFrame" },
      "./TemporaryChatIcon": { TemporaryChatIcon: "TemporaryChatIcon" },
      "@/hooks/use-sidebar-preference": { useSidebarPreference },
    });
    const initial = hooks.render(WorkspaceStartupSidebar);
    assert.equal(
      initial.props["data-preference-ready"],
      undefined,
      "initial server and hydration markup agree",
    );
    assert.equal(initial.props.style, undefined, "pre-paint CSS owns the unresolved placeholder");
    let tree = hooks.render(WorkspaceStartupSidebar);
    assert.equal(tree.props["data-preference-ready"], "true");
    assert.equal(tree.props.style?.display, saved === "0" ? "none" : undefined);
    assert.deepEqual(writes, [["kova-sidebar-open", saved]]);
    media.matches = true;
    change();
    tree = hooks.render(WorkspaceStartupSidebar);
    assert.equal(tree.props.style?.display, "none");
    assert.equal(
      writes.length,
      1,
      "compact drawer state does not overwrite the desktop preference",
    );
    media.matches = false;
    change();
    tree = hooks.render(WorkspaceStartupSidebar);
    assert.equal(tree.props.style?.display, saved === "0" ? "none" : undefined);
  }
});
