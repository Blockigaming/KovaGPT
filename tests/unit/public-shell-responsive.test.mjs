import * as publicCatalog from "../../src/lib/public-website-catalog.mjs";
import * as seoPolicy from "../../src/lib/seo-policy.mjs";
import * as appAccess from "../../src/lib/app-access-policy.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { createHookHarness, elements, loadUiModule, text } from "../helpers/ui-state-harness.mjs";

function fixture(initialPath = "/features", frame = (callback) => callback()) {
  const hooks = createHookHarness();
  let pathname = initialPath;
  const listeners = new Map();
  let focusCount = 0;
  const dependencies = {
    "./public/public-website.css": {},
    "@/lib/public-website-footer.mjs": publicCatalog,
    "@/lib/seo-policy.mjs": seoPolicy,
    "@/lib/app-access-policy.mjs": appAccess,
    react: { ...hooks.react, useMemo: (factory) => factory() },
    "@tanstack/react-router": {
      Link: "Link",
      useRouterState: ({ select }) => select({ location: { pathname } }),
    },
    "lucide-react": { Menu: "Menu", X: "X", ChevronDown: "ChevronDown" },
    "@/components/NovaLogo": { NovaLogo: "NovaLogo" },
    "@/hooks/use-ios-app": { useIOSApp: () => false },
    "@/lib/drawer-navigation-focus": { requestDrawerNavigationFocus: () => true },
  };
  const { PublicFooter } = loadUiModule("src/components/PublicFooter.tsx", dependencies);
  const { PublicHeader } = loadUiModule(
    "src/components/public/PublicShell.tsx",
    {
      ...dependencies,
      "@/components/PublicFooter": { PublicFooter },
      "./public-foundation.css": {},
      "./public-language-fonts.css": {},
      "./spec400-public.css": {},
      "./public-size-normalization.css": {},
    },
    {
      document: {
        addEventListener: (name, handler) => listeners.set(name, handler),
        removeEventListener: (name, handler) => {
          if (listeners.get(name) === handler) listeners.delete(name);
        },
      },
      window: {
        matchMedia(query) {
          assert.equal(query, "(min-width: 64rem)");
          return {
            matches: false,
            addEventListener: (name, listener) => listeners.set(name, listener),
            removeEventListener: (name, listener) => {
              if (listeners.get(name) === listener) listeners.delete(name);
            },
          };
        },
      },
      Node: class {},
      requestAnimationFrame: frame,
    },
  );
  // Expand only the hook-free local navigation link component, not browser primitives.
  const expand = (node) => {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== "object" || !node.props) return node;
    if (typeof node.type === "function") return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  };
  return {
    listeners,
    hooks,
    setPath: (value) => {
      pathname = value;
    },
    header: () => expand(hooks.render(PublicHeader)),
    footer: () => expand(hooks.render(PublicFooter)),
    attachToggle: (tree) => {
      const toggle = elements(tree, (node) => node.type === "button")[0];
      toggle.props.ref.current = {
        focus() {
          focusCount++;
        },
      };
      return toggle;
    },
    focusCount: () => focusCount,
  };
}

function includesClasses(node, required) {
  const classes = node.props.className.split(/\s+/);
  for (const token of required) assert.ok(classes.includes(token), `Missing ${token}`);
}

test("public header wraps without losing navigation destinations or bounded controls", () => {
  const f = fixture();
  const tree = f.header();
  includesClasses(tree, [
    "flex",
    "flex-col",
    "max-h-screen",
    "supports-[height:100dvh]:max-h-dvh",
    "min-w-0",
    "[overflow-wrap:anywhere]",
  ]);
  const navigation = elements(tree, (node) => node.props["aria-label"] === "Public navigation")[0];
  includesClasses(navigation, ["flex-wrap", "min-w-0", "w-full", "shrink-0"]);
  const desktop = elements(
    navigation,
    (node) => node.type === "div" && node.props.className?.includes("lg:flex"),
  )[0];
  includesClasses(desktop, ["flex-wrap", "min-w-0", "flex-1"]);
  const links = elements(desktop, (node) => node.type === "Link");
  assert.deepEqual(
    links.map((node) => node.props.to),
    ["/about", "/features", "/use-cases", "/business", "/pricing", "/download", "/review"],
  );
  for (const link of links) {
    assert.ok(text(link).trim());
    includesClasses(link, ["min-h-11", "min-w-0", "max-w-full", "py-2.5"]);
  }
  const toggle = f.attachToggle(tree);
  assert.equal(toggle.props.variant, "ghost");
  assert.equal(toggle.props.size, "icon");
  includesClasses(toggle, ["ml-auto", "lg:hidden"]);
});

test("mobile public navigation is scrollable and Escape closes it and restores toggle focus", () => {
  const f = fixture();
  const closed = f.header();
  const toggle = f.attachToggle(closed);
  assert.equal(toggle.props["aria-expanded"], false);
  toggle.props.onClick();
  const open = f.header();
  assert.equal(f.attachToggle(open).props["aria-expanded"], true);
  const panel = elements(open, (node) => node.props.id === toggle.props["aria-controls"])[0];
  assert.ok(panel);
  assert.equal(panel.props["aria-label"], "Mobile public navigation");
  includesClasses(panel, ["min-h-0", "overflow-y-auto", "overscroll-contain"]);
  assert.equal(elements(panel, (node) => node.type === "Link").length, 8);
  let prevented = false;
  f.listeners.get("keydown")({
    key: "Escape",
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(f.focusCount(), 1);
  assert.equal(
    elements(f.header(), (node) => node.props.id === "public-mobile-navigation").length,
    0,
  );
  assert.equal(f.listeners.has("keydown"), false);
});

test("public navigation closes after route changes and names only the exact current page", () => {
  const f = fixture("/business/enterprise");
  let tree = f.header();
  const business = elements(
    tree,
    (node) => node.type === "Link" && node.props.to === "/business",
  )[0];
  assert.equal(business.props["aria-current"], undefined);
  assert.ok(business.props.className.includes("bg-muted"));
  f.attachToggle(tree).props.onClick();
  f.header();
  f.setPath("/pricing");
  f.header();
  tree = f.header();
  assert.equal(f.attachToggle(tree).props["aria-expanded"], false);
  const current = elements(tree, (node) => node.props["aria-current"] === "page");
  assert.equal(current.length, 1);
  assert.equal(current[0].props.to, "/pricing");
  f.hooks.unmount();
  assert.equal(f.listeners.has("keydown"), false);
});

test("footer columns adapt to available text width while preserving legal and help links", () => {
  const f = fixture("/help");
  const tree = f.footer();
  includesClasses(tree, ["kova-public-footer"]);
  const css = readFileSync("src/components/public/public-website.css", "utf8");
  assert.match(css, /overflow-wrap: anywhere/);
  assert.match(css, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  const nav = elements(tree, (node) => node.props["aria-label"] === "Footer navigation")[0];
  includesClasses(nav, ["kova-footer-nav"]);
  const links = elements(nav, (node) => node.type === "Link");
  const expected = publicCatalog.PUBLIC_WEBSITE_FOOTER.flatMap((group) => group.links);
  assert.equal(links.length, expected.length);
  assert.deepEqual(
    links.map((link) => ({ label: text(link).trim(), to: link.props.to })),
    expected,
  );
  for (const link of links) {
    assert.ok(text(link).trim());
    includesClasses(link, ["min-h-11"]);
  }
  const paths = new Set(links.map((node) => node.props.to));
  for (const required of [
    "/help",
    "/contact-support",
    "/legal",
    "/privacy",
    "/terms",
    "/refund",
    "/features/reasoning",
    "/security",
    "/accessibility",
  ]) {
    assert.ok(paths.has(required));
  }
  const current = links.filter((node) => node.props["aria-current"] === "page");
  assert.equal(current.length, 1);
  assert.equal(current[0].props.to, "/help");
});

test("advertising destinations retain the borderless desktop treatment and current links", () => {
  const destinations = [
    "/about",
    "/features",
    "/use-cases",
    "/business",
    "/pricing",
    "/download",
    "/review",
  ];
  for (const pathname of destinations) {
    const tree = fixture(pathname).header();
    assert.equal(tree.props["data-marketing-header"], "true");
    const desktop = elements(tree, (node) =>
      node.props.className?.includes("kova-public-desktop-links"),
    )[0];
    const selected = elements(desktop, (node) => node.props["data-current-section"] === "true");
    assert.equal(selected.length, 1);
    assert.equal(selected[0].props.to, pathname);
  }
  for (const pathname of [
    "/help",
    "/contact-support",
    "/status",
    "/privacy",
    "/terms",
    "/refund",
    "/legal",
  ]) {
    assert.equal(fixture(pathname).header().props["data-marketing-header"], undefined);
  }
});

test("product overview retains the marketing header without marking About current", () => {
  const tree = fixture("/overview").header();
  assert.equal(tree.props["data-marketing-header"], "true");
  const about = elements(tree, (node) => node.type === "Link" && node.props.to === "/about")[0];
  assert.equal(about.props["aria-current"], undefined);
  assert.equal(about.props["data-current-section"], undefined);
});

test("every public header uses the shared logo and compact mobile launch control", () => {
  for (const pathname of [
    "/about",
    "/features",
    "/use-cases",
    "/getting-started",
    "/pricing",
    "/download",
    "/help",
    "/contact-support",
    "/privacy",
    "/developers",
    "/legal/acceptable-use",
    "/blog/ai-market-research-guide",
  ]) {
    const tree = fixture(pathname).header();
    assert.equal(tree.props["data-public-header-layout"], "edge", pathname);
    assert.equal(tree.props["data-compact-launch"], "true", pathname);
    const logo = elements(tree, (node) => node.type === "NovaLogo")[0];
    assert.ok(logo, pathname);
    includesClasses(logo, ["h-6", "w-6"]);
  }
  const css = readFileSync("src/components/public/spec400-public.css", "utf8");
  assert.match(
    css,
    /data-public-header-layout="edge"\] > nav:first-child\s*\{[^}]*max-width: none/,
  );
  assert.match(
    css,
    /data-public-header-layout="edge"\] \.kova-public-launch\s*\{[^}]*justify-self: end/,
  );
});

test("Escape returns focus before the next input and never reclaims it on a later frame", () => {
  const frames = [];
  const f = fixture("/refund", (callback) => frames.push(callback));
  f.attachToggle(f.header()).props.onClick();
  f.attachToggle(f.header());
  f.listeners.get("keydown")({ key: "Escape", preventDefault() {} });
  assert.equal(f.focusCount(), 1, "focus must return during the Escape event");
  f.header();
  for (const callback of frames) callback();
  assert.equal(f.focusCount(), 1, "a later frame must not steal the next focus");
});

test("a desktop breakpoint closes the drawer permanently without moving focus", () => {
  const f = fixture();
  f.attachToggle(f.header()).props.onClick();
  assert.equal(f.attachToggle(f.header()).props["aria-expanded"], true);
  const change = f.listeners.get("change");
  assert.equal(typeof change, "function");
  change({ matches: true });
  assert.equal(f.attachToggle(f.header()).props["aria-expanded"], false);
  for (const event of ["focusin", "keydown", "pointerdown", "change"])
    assert.equal(f.listeners.has(event), false);
  assert.equal(f.focusCount(), 0);
});
