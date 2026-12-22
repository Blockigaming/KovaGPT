import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createHookHarness, elements, loadUiModule, text } from "../helpers/ui-state-harness.mjs";
const read = (path) => readFileSync(path, "utf8");

test("shared FAQ is a native, labelled disclosure without invented content", () => {
  const hooks = createHookHarness();
  const { PublicFaq } = loadUiModule("src/components/public/PublicFaq.tsx", {
    react: hooks.react,
    "./public-faq-disclosure.css": {},
  });
  const tree = hooks.render(() => PublicFaq({ items: [{ q: "Question", a: "Original answer" }] }));
  assert.equal(elements(tree, (n) => n.type === "details").length, 1);
  const summary = elements(tree, (n) => n.type === "summary")[0];
  assert.match(summary.props.className, /min-h-11/);
  assert.equal(text(summary).replace("+", "").trim(), "Question");
  const title = elements(tree, (n) => n.type === "h2")[0];
  assert.equal(tree.props["aria-labelledby"], title.props.id);
  assert.match(text(tree), /Original answer/);
  assert.equal(
    hooks.render(() => PublicFaq({ items: [] })),
    null,
  );
});
test("both public content renderers use the same FAQ primitive", () => {
  for (const path of ["src/components/SeoLanding.tsx", "src/components/public/PublicSite.tsx"]) {
    assert.match(read(path), /@\/components\/public\/PublicFaq/);
    assert.match(read(path), /<PublicFaq/);
    assert.doesNotMatch(read(path), /<details/);
  }
});
test("loading, empty, unavailable and error states retain semantics without new main landmarks or network calls", () => {
  const { PublicState } = loadUiModule("src/components/public/PublicState.tsx", {
    "@tanstack/react-router": { Link: "Link" },
  });
  for (const kind of ["loading", "empty", "unavailable", "error"]) {
    const tree = PublicState({
      kind,
      title: "State",
      children: "Actual message",
      action: { label: "Return", to: "/" },
    });
    assert.equal(elements(tree, (n) => n.type === "main").length, 0);
    assert.equal(tree.props["aria-busy"], kind === "loading" ? true : undefined);
    assert.equal(
      elements(tree, (n) => n.props.role === (kind === "error" ? "alert" : "status")).length,
      1,
    );
    assert.equal(elements(tree, (n) => n.type === "Link").length, kind === "loading" ? 0 : 1);
  }
  assert.doesNotMatch(
    read("src/components/public/PublicState.tsx"),
    /fetch\(|useEffect|window\.|document\./,
  );
});
test("public-only CSS handles reading width, native marker, forced colors and reduced motion", () => {
  const css = read("src/components/public/public-foundation.css");
  assert.match(css, /\[data-public-shell\]/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /scroll-margin-block-start/);
  assert.match(css, /summary::-webkit-details-marker/);
  const shell = read("src/components/public/PublicShell.tsx");
  assert.match(shell, /observer\.observe\(header\)/);
  assert.match(shell, /observer\.disconnect\(\)/);
  assert.match(shell, /removeEventListener\("resize", update\)/);
  assert.doesNotMatch(shell, /text-\[15px\]/);
});

test("mobile navigation keeps its scroll container out of the sequential link order", () => {
  const shell = read("src/components/public/PublicShell.tsx");
  assert.match(shell, /id="public-mobile-navigation"\s+tabIndex=\{-1\}/);
  assert.match(shell, /aria-label="Mobile public navigation"/);
});

test("reviewed public pages disable decorative scrolling but preserve control hover feedback", () => {
  const shell = read("src/components/public/PublicShell.tsx");
  const css = read("src/components/public/public-foundation.css");
  const status = read("src/routes/status.css");
  for (const path of [
    "src/routes/contact-support.tsx",
    "src/routes/help.tsx",
    "src/routes/status.tsx",
  ]) {
    assert.match(read(path), /<PublicShell fullWidthHeader decorativeMotion=\{false\}>/);
  }
  assert.match(shell, /decorativeMotion = false/);
  assert.match(shell, /!decorativeMotion/);
  assert.match(shell, /data-public-motion=\{decorativeMotion \? undefined : "none"\}/);
  assert.match(css, /html:has\(\[data-public-motion="none"\]\)\s*\{\s*scroll-behavior: auto/);
  assert.match(status, /main\.kova-service-status > header h1\.kova-status-heading/);
  assert.match(status, /font-family: "Kova DM Sans", Arial, sans-serif/);
  assert.match(status, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(status, /\.kova-status-primary:not\(:disabled\):hover/);
});

test("Privacy Policy has scroll-aware accessible contents navigation and Kova heading", () => {
  const route = read("src/routes/privacy.tsx");
  const legal = read("src/components/public/LegalDoc.tsx");
  const css = read("src/routes/privacy.css");
  const ids = [...route.matchAll(/<section id="([^"]+)" data-legal-section/g)].map((row) => row[1]);
  const toc = [...route.matchAll(/\{ id: "([^"]+)", label: "/g)].map((row) => row[1]);
  assert.equal(ids.length, 15);
  assert.deepEqual(toc, ids);
  assert.match(route, /<PublicShell fullWidthHeader decorativeMotion=\{false\}>/);
  assert.match(route, /trackSectionOnScroll=\{true\}/);
  assert.match(route, /\/fonts\/dm-sans-variable\.woff2/);
  assert.match(legal, /if \(!trackSectionOnScroll\)/);
  assert.match(legal, /window\.addEventListener\("hashchange", update\)/);
  assert.match(legal, /aria-current=\{activeId === section\.id \? "location" : undefined\}/);
  assert.match(css, /font-family: "Kova DM Sans", Arial, sans-serif/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
});

test("Terms of Service shares the approved legal layout and scroll navigation", () => {
  const route = read("src/routes/terms.tsx");
  const ids = [...route.matchAll(/<section id="([^"]+)" data-legal-section/g)].map((row) => row[1]);
  const toc = [...route.matchAll(/\{ id: "([^"]+)", label: "/g)].map((row) => row[1]);
  assert.equal(ids.length, 11);
  assert.deepEqual(toc, ids);
  assert.match(route, /import "\.\/privacy\.css"/);
  assert.match(route, /<PublicShell fullWidthHeader decorativeMotion=\{false\}>/);
  assert.match(route, /trackSectionOnScroll=\{true\}/);
  assert.match(route, /kova-privacy-page/);
});

test("Refund Policy reuses legal layout and exposes its three section anchors", () => {
  const route = read("src/routes/refund.tsx");
  const ids = [...route.matchAll(/<section id="([^"]+)" data-legal-section/g)].map((row) => row[1]);
  const toc = [...route.matchAll(/\{ id: "([^"]+)", label: "/g)].map((row) => row[1]);
  assert.deepEqual(ids, ["refunds", "payments", "cancel-subscription"]);
  assert.deepEqual(toc, ids);
  assert.match(route, /import "\.\/privacy\.css"/);
  assert.match(route, /trackSectionOnScroll=\{true\}/);
  assert.match(route, /<PublicShell fullWidthHeader decorativeMotion=\{false\}>/);
});

test("legal directory preserves catalog coverage and uses canonical published policies", async () => {
  const { PUBLIC_WEBSITE_PAGE_BY_PATH } = await import("../../src/lib/public-website-catalog.mjs");
  const directory = PUBLIC_WEBSITE_PAGE_BY_PATH.get("/legal");
  assert.equal(directory.related.length, 9);
  assert.equal(directory.indexable, false);
  const source = read("src/components/public/LegalDirectory.tsx");
  assert.match(source, /"\/legal\/terms": "\/terms"/);
  assert.match(source, /"\/legal\/privacy": "\/privacy"/);
  assert.match(source, /"\/legal\/refunds": "\/refund"/);
  assert.match(source, /item\.related\.map/);
  assert.match(source, /<PublicShell fullWidthHeader decorativeMotion=\{false\}>/);
  assert.match(
    read("src/components/public/PublicWebsiteArticle.tsx"),
    /if \(item\.path === "\/legal"\) return <LegalDirectory/,
  );
});
