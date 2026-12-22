import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dialog = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);
const labels = readFileSync(
  new URL("../../src/lib/localization-labels.ts", import.meta.url),
  "utf8",
);

test("Location subtitle does not promise controls the section lacks", () => {
  assert.match(dialog, /location: "How Kova uses your location\.",/);
  assert.equal(labels.includes("Control how your location is used."), false);
  assert.equal(labels.split('"How Kova uses your location.":').length - 1, 7);
});
