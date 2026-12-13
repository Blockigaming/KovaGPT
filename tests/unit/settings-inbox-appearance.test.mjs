import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);

test("Inbox appearance uses the same menus and switches as the rest of Appearance", () => {
  const start = source.indexOf('<h3 id="inbox-appearance-heading">Inbox appearance</h3>');
  assert.ok(start > 0, "Inbox appearance heading");
  const section = source.slice(start, source.indexOf("</section>", start));
  assert.doesNotMatch(section, /<select\b/);
  assert.doesNotMatch(section, /type="checkbox"/);
  assert.match(section, /<SelectTrigger aria-labelledby="inbox-appearance-density">/);
  assert.match(section, /<ToggleRow\s+title="Show message previews"/);
  assert.match(section, /<ToggleRow\s+title="Show unread messages first"/);
  const opening = source.slice(source.lastIndexOf("<section", start), start);
  assert.match(opening, /className="kova-localization kova-inbox-appearance"/);
});

test("Reset appearance is an outlined button, so its label lines up with a visible edge", () => {
  const appearance = readFileSync(
    new URL("../../src/components/AppearanceSettings.tsx", import.meta.url),
    "utf8",
  );
  const end = appearance.indexOf(">Reset appearance</span>");
  const button = appearance.slice(appearance.lastIndexOf("<Button", end), end);
  assert.match(button, /variant="outline"/);
});
