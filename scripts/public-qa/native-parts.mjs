import { verifyNavigationLinks } from "./native-navigation.mjs";
import { artworkSummary } from "./coverage.mjs";
import { groups, transitions, switchbacks, triples } from "./paths.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routes, themes } from "./matrix.mjs";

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

function verifyState(state, route) {
  verifyNavigationLinks(state.navigation, route, state.width);
  assert.deepEqual(state.review, artworkSummary(state.artwork, route));
  assert.match(state.image.sha256, /^[a-f0-9]{64}$/);
  assert.ok(Array.isArray(state.nativeControls));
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
    const start = record.pairs[0][0];
    const pairSteps = [start, ...transitions(names.length, start)];
    const tripleSteps = triples(names.length, start);
    assert.deepEqual(record.returns, switchbacks(names.length));
    assert.equal(
      record.outputs,
      names.length ** 2 + tripleSteps.length + 4 * record.returns.length + 2,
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
  for (let part = 1; part <= parts(target); part++) {
    const pages = new Map(nativePages(target, part));
    for (const row of read(part)) {
      assert.equal(row.sha, sha);
      assert.equal(row.target, target);
      assert.ok(pages.has(row.page - 1));
      assert.equal(row.route, pages.get(row.page - 1));
      assert.ok(themes.includes(row.theme));
      assert.ok(row.state && !("failure" in row));
      verifyState(row.state, row.route);
      if (target === "Android") {
        assert.ok(row.touchState);
        verifyState(row.touchState, row.route);
        assert.deepEqual(row.touchState.nativeControls, row.state.nativeControls);
      }
      const key = row.theme + " " + row.route;
      assert.ok(!seen.has(key), key);
      seen.add(key);
    }
  }
  assert.equal(seen.size, 100);
}

if (import.meta.main) {
  for (const target of ["Mac", "iPhone", "iPad", "Android"]) {
    verifyNative(target, process.env.KOVA_BUILD_SHA, (part) => {
      const file = `receipts/native-${target}-${part}/native-evidence/${target}.jsonl`;
      return readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
    });
    console.log(target, "verified all 100 native results");
  }
}
