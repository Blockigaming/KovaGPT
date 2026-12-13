import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const dialog = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);
const panelCss = readFileSync(
  new URL("../../src/styles/settings-reference.css", import.meta.url),
  "utf8",
);

test("settings panels lay children out in a stretching column", () => {
  assert.match(panelCss, /\[role="tabpanel"\] \{\s*display: flex;[\s\S]*?flex-direction: column;/);
});

test("Report an issue and Help center buttons keep their own width instead of spanning the panel", () => {
  const links = dialog.match(/<Button[^>]*className="kova-settings-support-link[^"]*"/g) ?? [];
  assert.equal(links.length, 2);
  for (const link of links) assert.match(link, /\bself-start\b/);
});
