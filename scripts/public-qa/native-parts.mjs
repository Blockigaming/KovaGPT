import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routes, themes } from "./matrix.mjs";

export function parts(target) {
  return ["iPhone", "iPad"].includes(target) ? 10 : 1;
}

export function nativePages(target, part) {
  const count = parts(target);
  if (part === 0) return [...routes.entries()];
  assert.ok(Number.isInteger(part) && part >= 1 && part <= count);
  assert.equal(routes.length, 50);
  return [...routes.entries()].filter(([i]) => i % count === part - 1);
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
      if (target === "Android") assert.ok(row.touchState);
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
