import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dialog = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Help center section does not repeat its subtitle in the body", () => {
  assert.match(dialog, /help: "Find answers, get support, or report a problem\.",/);
  assert.equal(dialog.includes("Get help, contact support, or browse common questions."), false);
  const panel = dialog.slice(dialog.indexOf('value="help">'), dialog.indexOf("{/* ABOUT */}"));
  assert.match(panel, /Open help center/);
});
