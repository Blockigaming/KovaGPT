import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../../src/routes/summary.tsx", import.meta.url), "utf8");

test("Summary images fall back to the icon when the file fails to load", () => {
  assert.match(source, /function SummaryImageTile/);
  assert.match(source, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(source, /<SummaryImageTile url=\{img\.file_url\} title=\{img\.title\} \/>/);
});

test("Summary's chats card has a short title that fits on one line beside the others", () => {
  assert.match(source, /title="Recent chats"/);
  assert.doesNotMatch(source, /Continue where you left off/);
});
