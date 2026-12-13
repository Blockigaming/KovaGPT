import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Keyboard doesn't show a second title under Keyboard shortcuts unless it is saving", () => {
  const end = source.indexOf('"Keyboard shortcut preferences"}');
  const paragraph = source.slice(source.lastIndexOf("<p", end), end);
  assert.match(paragraph, /className=\{pending \? "text-sm text-muted-foreground" : "sr-only"\}/);
});
