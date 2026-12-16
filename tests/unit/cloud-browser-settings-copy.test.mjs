import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/components/CloudBrowserSettings.tsx", import.meta.url),
  "utf8",
);

test("Cloud Browser settings use plain words, not internal terms", () => {
  for (const internal of [
    /runner/i,
    /site-rules update/,
    /browser images/,
    /device permission prompts/,
  ]) {
    assert.doesNotMatch(source, internal);
  }
});

test("Cloud Browser settings do not repeat the section title as a card heading", () => {
  assert.doesNotMatch(source, /<Globe2 className="size-4" \/>\s*Cloud Browser\s*<\/h3>/);
});

test("the site rule field, rule picker and save button share one height", () => {
  assert.match(source, /className="h-11"\s*\/>/);
  assert.match(source, /kova-cloud-browser-rule-select block h-11/);
  assert.match(source, /<Button type="submit" className="h-11"/);
});

test("every Cloud Browser card uses the same surface", () => {
  const cards = source.match(/rounded-2xl border border-border bg-card\/60 p-5/g) ?? [];
  assert.equal(cards.length, 3);
});
