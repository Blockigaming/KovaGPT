import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Keyboard shortcut buttons are wide enough for Ctrl+Shift combos so the column lines up", () => {
  const row = source.slice(source.indexOf("function ShortcutRow("));
  const width = row.match(/font-mono min-w-\[(\d+(?:\.\d+)?)rem\]/);
  assert.ok(width, "shortcut button has a rem minimum width");
  assert.ok(Number(width[1]) >= 8, `minimum width ${width[1]}rem fits Ctrl+Shift+O`);
});
