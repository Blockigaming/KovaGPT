import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(
  new URL("../../src/components/FamilySharingPanel.tsx", import.meta.url),
  "utf8",
);

test("Family Sharing says once that only the plan is shared", () => {
  assert.equal(panel.includes("only the plan is shared"), false);
  assert.match(panel, /nothing is shared besides the plan/);
  assert.match(panel, /Share KovaGPT Plus or Pro with up to 5 family members\.\n/);
});
