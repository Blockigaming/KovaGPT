import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/components/FamilySharingPanel.tsx", import.meta.url),
  "utf8",
);

test("Family Sharing footnote lines up with the card edge instead of sitting indented", () => {
  const note = source.match(/<p className="([^"]*)">\s*Members inherit the owner/);
  assert.ok(note, "footnote found");
  assert.doesNotMatch(note[1], /\bpx-\d/);
});
