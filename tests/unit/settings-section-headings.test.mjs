import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

function panel(value) {
  const start = source.indexOf(`value="${value}"`);
  assert.ok(start > 0, value);
  return source.slice(start, source.indexOf("</TabsContent>", start));
}

test("Settings sections don't repeat the page title as their first heading", () => {
  for (const [value, title] of [
    ["parental", "Parental controls"],
    ["shortcuts", "Keyboard shortcuts"],
    ["location", "Location"],
    ["linked", "Connections"],
  ]) {
    assert.doesNotMatch(panel(value), new RegExp(`<h3[^>]*>\\s*${title}\\s*</h3>`), value);
  }
});
