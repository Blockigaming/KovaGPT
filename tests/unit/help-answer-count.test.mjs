import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("the Help answer count uses the same thousands separator as the topic menu", () => {
  const page = readFileSync("src/routes/help.tsx", "utf8");
  assert.match(page, /\{results\.length\.toLocaleString\("en-US"\)\}/);
  assert.match(page, /All topics \(\{VISIBLE_FAQS\.length\.toLocaleString\("en-US"\)\}\)/);
});
