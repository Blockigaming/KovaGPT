import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");

test("usage alert defaults and dismissals are account-scoped, not local counters", () => {
  const server = read("src/lib/usage-alerts.functions.ts");
  const ui = read("src/components/UsageAlerts.tsx");
  const chat = read("src/routes/index.tsx");
  assert.match(server, /warningPercent:[^\n]*default\(80\)/);
  assert.match(server, /limitEnabled:[^\n]*default\(true\)/);
  assert.match(server, /context.userId !== data.ownerId/);
  assert.match(server, /from\("user_preferences"\)/);
  assert.match(server, /usage_alerts: next/);
  assert.match(server, /eq\("updated_at", current.data.updated_at\)/);
  assert.match(ui, /getMyPlanUsage/);
  assert.match(ui, /window.costPercentUsed/);
  assert.match(ui, /settings.dismissed.includes\(key\)/);
  assert.match(ui, /kind: "dismiss", key/);
  assert.match(chat, /<UsageAlerts key=\{userKey\}/);
  assert.doesNotMatch(ui, /localStorage|getUsage\(/);
});

test("city context is disabled by default and never sends legacy address fields", () => {
  const settings = read("src/lib/settings-types.ts");
  const profile = read("src/lib/chat-summary-snapshot.mjs");
  const gate = read("src/lib/maps-release-gate.ts");
  assert.match(settings, /locationEnabled: false/);
  assert.match(profile, /settings.locationEnabled === true/);
  assert.match(profile, /settings.locationCity.trim\(\).slice\(0, 120\)/);
  assert.doesNotMatch(profile, /settings.addressLine1|settings.postalCode/);
  assert.match(gate, /MAPS_RELEASE_APPROVED = false/);
});
