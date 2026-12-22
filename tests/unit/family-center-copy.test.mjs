import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const panel = readFileSync(
  new URL("../../src/components/FamilySharingPanel.tsx", import.meta.url),
  "utf8",
);
const dialog = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Family Center describes usage limits, not daily quotas", () => {
  assert.doesNotMatch(panel, /daily quotas/);
  assert.match(panel, /their own usage limits/);
});

test("the upgrade note on Family Center links to the plans page outside the iOS app", () => {
  assert.match(panel, /Upgrade to invite members\.[\s\S]{0,80}\{plansLink\}/);
  assert.match(
    dialog,
    /<FamilySharingPanel\s+plansLink=\{\s*isIOSApp \? null : \(\s*<Link\s+to="\/pricing"/,
  );
});
