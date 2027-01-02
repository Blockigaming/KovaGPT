import { expectedSecondary } from "./secondary-controls.mjs";
import { requireDestinations } from "./setting-proof.mjs";
import { nativeLayoutWidth, verifyNavigationLinks } from "./native-navigation.mjs";
import { verifyNativeSupport } from "./native-support.mjs";
import { verifyNativeAccount } from "./native-account.mjs";
import { expectedScenarios } from "./native-scenarios.mjs";
import { verifyPresets } from "./native-groups.mjs";
import { artworkSummary } from "./coverage.mjs";
import { groups, transitions, switchbacks, triples } from "./paths.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routes, themes, textSizes } from "./matrix.mjs";

export function parts(target) {
  assert.ok(["Mac", "iPhone", "iPad", "Android"].includes(target));
  return 10;
}

export function nativePages(target, part) {
  const count = parts(target);
  if (part === 0) return [...routes.entries()];
  assert.ok(Number.isInteger(part) && part >= 1 && part <= count);
  assert.equal(routes.length, 50);
  return [...routes.entries()].filter(([i]) => i % count === part - 1);
}

export function verifyNativeSkip(skip, route, pointer) {
  const start = new URL(skip.before);
  assert.equal(start.origin, "http://127.0.0.1:4189");
  assert.equal(start.pathname, route.split("#")[0]);
  // Archive pagination keeps its current filter and page in the query.
  // Fragment navigation must preserve both on the same document.
  assert.deepEqual(skip, {
    before: start.href,
    url: new URL("#main-content", start).href,
    focus: "main-content",
    events: [
      { type: "pointerdown", pointer, trusted: true, onTarget: true },
      { type: "click", trusted: true, onTarget: true },
    ],
  });
}

export function verifyState(state, route, theme, percent, pointer) {
  verifyNativeSupport(state.support, route, pointer);
  verifyNativeAccount(state.account, route, { theme, percent, pointer });
  verifyNativeSkip(state.skip, route, pointer);
  const { base, start, end } = state.text;
  assert.equal(state.text.percent, percent);
  assert.ok(Number.isFinite(base) && base > 0);
  for (const font of [start, end])
    assert.ok(
      Number.isFinite(font) && Math.abs(font - (base * percent) / 100) < 0.05,
      "Missing or incorrect native text scaling",
    );
  assert.ok(state.overflow <= 1);
  assert.ok(state.width > 0 && state.height > 0 && state.dpr > 0);
  for (const image of state.artwork) assert.ok(Math.abs(image.dpr - state.dpr) < 0.005);

  const layoutWidth = nativeLayoutWidth(state);
  verifyNavigationLinks(state.navigation, route, layoutWidth);
  assert.deepEqual(state.secondary, expectedSecondary(route, layoutWidth));
  assert.deepEqual(state.scenarios, expectedScenarios(route), route + " native scenarios");
  assert.deepEqual(state.review, artworkSummary(state.artwork, route));
  assert.match(state.image.sha256, /^[a-f0-9]{64}$/);
  assert.ok(Array.isArray(state.nativeControls));
  requireDestinations(state.nativeControls, route);
  assert.ok(state.nativeControls.length > 0, "No page controls exercised on " + route);
  for (const item of state.nativeControls) {
    if (item.href !== undefined) {
      assert.ok(
        item.href && item.trusted === true && item.intercepted === true && item.onTarget === true,
      );
    } else {
      assert.ok(item.selector && item.restored === true && typeof item.open === "boolean");
    }
  }
  const expected = groups[route] ?? [];
  assert.equal(state.nativeGroups.length, expected.length);
  for (const [index, [selector, names]] of expected.entries()) {
    const record = state.nativeGroups[index];
    assert.equal(record.selector, selector);
    if (route === "/pricing#compare-plans") assert.equal(record.comparisonRestored, true);
    assert.deepEqual(record.names, names);
    if (selector === ".overview-image-options") verifyPresets(record.presets);
    const start = record.pairs[0][0];
    const pairSteps = [start, ...transitions(names.length, start)];
    const tripleSteps = triples(names.length, start);
    assert.deepEqual(record.returns, switchbacks(names.length));
    // Independently reconstruct both directions from the reported seven
    // selections. An extra click count alone cannot establish their order.
    const expectedAlternations = [];
    for (let a = 0; a < names.length; a++)
      for (let b = a + 1; b < names.length; b++) expectedAlternations.push([b, a, b, a, b, a, b]);
    assert.deepEqual(record.alternating, expectedAlternations);
    assert.equal(
      record.outputs,
      names.length ** 2 +
        tripleSteps.length +
        4 * record.returns.length +
        5 * expectedAlternations.length +
        2,
    );
    assert.equal(new Set(record.returns.map(String)).size, names.length * (names.length - 1));
    assert.deepEqual(
      record.pairs,
      pairSteps.slice(1).map((_, i) => pairSteps.slice(i, i + 2)),
    );
    assert.deepEqual(
      record.sequences,
      tripleSteps.slice(2).map((_, i) => tripleSteps.slice(i, i + 3)),
    );
  }
}

export function verifyNative(target, sha, read) {
  assert.match(sha, /^[a-f0-9]{40}$/);
  const seen = new Set();
  const defaults = new Map();
  for (let part = 1; part <= parts(target); part++) {
    const pages = new Map(nativePages(target, part));
    for (const row of read(part)) {
      assert.equal(row.sha, sha);
      assert.equal(row.target, target);
      assert.ok(pages.has(row.page - 1));
      assert.equal(row.route, pages.get(row.page - 1));
      assert.ok(themes.includes(row.theme));
      assert.ok(row.state && !("failure" in row));
      assert.ok(textSizes.includes(row.percent));
      const key = row.theme + " " + row.route;
      const geometry = [row.state.text.base, row.state.width, row.state.dpr];
      if (!defaults.has(key)) defaults.set(key, geometry);
      assert.deepEqual(geometry, defaults.get(key), "Native base size changed between scales");
      verifyState(
        row.state,
        row.route,
        row.theme,
        row.percent,
        ["iPhone", "iPad"].includes(target) ? "touch" : "mouse",
      );
      if (target === "Android") {
        assert.ok(row.touchState);
        verifyState(row.touchState, row.route, row.theme, row.percent, "touch");
        assert.deepEqual(row.touchState.text, row.state.text);
        assert.deepEqual(row.touchState.secondary, row.state.secondary);
        assert.deepEqual(row.touchState.nativeControls, row.state.nativeControls);
      }
      const id = key + " " + row.percent;
      assert.ok(!seen.has(id), id);
      seen.add(id);
    }
  }
  assert.equal(defaults.size, 100);
  assert.equal(seen.size, 400);
}

if (import.meta.main) {
  for (const target of ["Mac", "iPhone", "iPad", "Android"]) {
    verifyNative(target, process.env.KOVA_BUILD_SHA, (part) => {
      const file = `receipts/native-${target}-${part}/native-evidence/${target}.jsonl`;
      return readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
    });
    console.log(target, "verified all 400 native results");
  }
}
