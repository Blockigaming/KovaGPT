import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("the memory off note names its switch and sits with the switches, above the summary", () => {
  const note = source.indexOf("Turning off Use saved memory stops Kova");
  assert.ok(note > 0);
  assert.doesNotMatch(source, /Turning this off stops Kova/);
  const update = source.indexOf('title="Update memory from conversations"');
  const overview = source.indexOf("<MemoryOverview", update);
  assert.ok(update < note && note < overview);
});
