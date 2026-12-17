import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dialog = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("General settings field labels share one size, like Format and Tone", () => {
  assert.doesNotMatch(dialog, /text-xs text-muted-foreground mb-1 block/);
  for (const label of [
    "Additional response style",
    "Custom instructions for this account on this device",
    "Anything KovaGPT should know about you",
  ]) {
    const at = dialog.search(new RegExp(`>\\s*${label}\\s*</label>`));
    assert.ok(at > 0, label);
    const opening = dialog.lastIndexOf("<label", at);
    assert.match(dialog.slice(opening, at), /className="mb-2 block"/, label);
  }
});
