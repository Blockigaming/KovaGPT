import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/memory.tsx", import.meta.url), "utf8");

test("Memory row actions leave room for Work, Ask Kova, Context, Edit and Delete on one line", () => {
  // At 256px the Delete button wrapped onto a line of its own beside every memory.
  assert.doesNotMatch(source, /sm:max-w-64/);
  assert.match(source, /sm:col-start-auto sm:max-w-72 sm:justify-end/);
});
