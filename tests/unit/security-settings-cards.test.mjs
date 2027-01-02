import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);
const panel = source.slice(
  source.indexOf('value="security">'),
  source.indexOf("{/* DATA CONTROL */}"),
);

test("Security and login cards share the same card style as the panels below them", () => {
  assert.ok(panel.length > 0);
  assert.doesNotMatch(panel, /rounded-lg border/);
  assert.equal((panel.match(/rounded-2xl border border-border bg-card\/60 p-5/g) ?? []).length, 3);
  assert.match(panel, /to="\/computer-control"[^>]*>\s*Computer Control\s*<\/Link>/);
});

test("Security and login names the trusted contacts page the way that page names itself", () => {
  assert.match(panel, />\s*Manage trusted contacts\s*</);
  assert.doesNotMatch(source, /voluntary trusted contacts/);
});

test("Account describes only what the Account section shows", () => {
  const account = source.slice(source.indexOf('value="email">'), source.indexOf("{/* USAGE */}"));
  assert.match(source, /email: "Your account email address\.",/);
  assert.doesNotMatch(account, /AccountEmailPreferences/);
  assert.match(account, /rounded-2xl border border-border bg-card\/60 p-5/);
});
