import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Parental controls doesn't promise controls it lacks or repeat its advice", () => {
  assert.doesNotMatch(source, /Manage parental controls for this account/);
  assert.match(source, /parental: "Where to set up parental controls for now\.",/);
  const panel = source.slice(
    source.indexOf('value="parental">'),
    source.indexOf("</TabsContent>", source.indexOf('value="parental">')),
  );
  assert.match(panel, /<FamilyControlsUnavailable \/>/);
  assert.doesNotMatch(panel, /device-level parental controls/);
});
