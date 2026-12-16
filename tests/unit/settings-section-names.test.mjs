import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Settings text points to sections by the names the navigation shows", () => {
  assert.match(source, /v: "billing",\s*label: "Subscriptions"/);
  assert.match(source, /\{\s*v: "data",[\s\S]{0,80}label: "Data controls"/);
  assert.doesNotMatch(source, /\b(?:use|in) Billing\b/);
  assert.doesNotMatch(source, /Use Privacy and data to schedule deletion/);
});
