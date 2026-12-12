import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const catalog = readFileSync(
  new URL("../../src/lib/connectors-catalog.ts", import.meta.url),
  "utf8",
);
const apps = readFileSync(new URL("../../src/routes/apps.tsx", import.meta.url), "utf8");

function categoryOf(id) {
  const match = catalog.match(new RegExp(`id: "${id}",[\\s\\S]*?category: "([^"]+)"`));
  assert.ok(match, `missing ${id}`);
  return match[1];
}

test("finance connectors are listed under Finance, not Productivity", () => {
  for (const id of ["etoro", "interactive-brokers", "sp-global", "webull", "plaid"]) {
    assert.equal(categoryOf(id), "Finance", id);
  }
});

test("health connectors are listed under Health & Fitness, not Productivity", () => {
  for (const id of ["oura", "apple-health", "android-health-connect"]) {
    assert.equal(categoryOf(id), "Health & Fitness", id);
  }
});

test("the Connections page has an icon for every new category", () => {
  assert.match(apps, /Finance: Landmark/);
  assert.match(apps, /"Health & Fitness": HeartPulse/);
});
