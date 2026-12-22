import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../../src/routes/context-packs.tsx", import.meta.url), "utf8");

test("Context Packs names item types in plain words", () => {
  assert.match(page, /artifact: "Saved item"/);
  assert.match(page, /\{CONTEXT_TYPE_LABELS\[item\.type\]\}/);
  assert.doesNotMatch(page, />\s*\{item\.type\}\s*</);
});

test("Context Packs shows Library titles without Markdown marks", () => {
  assert.match(page, /title: displayLibraryTitle\(item\.title\)/);
});

test("Context Packs says 1 context item, not 1 context items", () => {
  assert.match(page, /"1 context item selected"/);
  assert.match(page, /"1 context item"/);
});
