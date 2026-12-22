import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const dialog = readFileSync(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);
const icons = readFileSync(
  new URL("../../src/components/ui/product-icons.tsx", import.meta.url),
  "utf8",
);

function glyphFor(name) {
  const path = icons.match(
    new RegExp(`export \\{ ${name} \\} from "\\./product-icons/icons/(\\w+)"`),
  )?.[1];
  assert.ok(path, `${name} is a product icon`);
  const file = readFileSync(
    new URL(`../../src/components/ui/product-icons/icons/${path}.tsx`, import.meta.url),
    "utf8",
  );
  return file.match(/Glyph(\w+)/)[1];
}

test("each tab in the Settings menu draws its own glyph", () => {
  const menu = dialog.slice(dialog.lastIndexOf('label: "Appearance", icon: Palette'));
  const tabs = [...menu.matchAll(/v: "([\w-]+)",\s*label: "([^"]+)",\s*icon: (\w+)/g)].slice(0, 21);
  assert.ok(tabs.length >= 15);
  const seen = new Map();
  for (const [, , label, icon] of tabs) {
    const glyph = glyphFor(icon);
    assert.equal(
      seen.get(glyph),
      undefined,
      `${label} and ${seen.get(glyph)} share the ${glyph} glyph`,
    );
    seen.set(glyph, label);
  }
});
