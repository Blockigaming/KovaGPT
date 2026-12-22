import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/ProfileSettings.tsx", import.meta.url),
  "utf8",
);

test("Profile shows both Save changes buttons in the same style", () => {
  const saves = [...source.matchAll(/<Button([^>]*)>\s*Save changes\s*<\/Button>/g)];
  assert.equal(saves.length, 2);
  for (const [, attrs] of saves) assert.doesNotMatch(attrs, /variant=/);
});

test("Profile field labels share one weight", () => {
  assert.doesNotMatch(source, /className="block text-sm font-medium"/);
});
