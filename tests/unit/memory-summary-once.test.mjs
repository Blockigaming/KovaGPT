import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/memory.tsx", import.meta.url), "utf8");

test("the Memory page shows the What Kova remembers summary once", () => {
  assert.equal(source.match(/What Kova remembers/g)?.length, 1);
  assert.equal(source.match(/aria-label="Memory summary"/g)?.length, 1);
});

test("long links in memories wrap instead of widening the page", () => {
  const wrapping = source.match(/whitespace-pre-wrap[^"]*\[overflow-wrap:anywhere\]/g) ?? [];
  assert.equal(wrapping.length, 2);
});
