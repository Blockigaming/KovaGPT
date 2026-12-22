import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const shortcutsSource = await readFile(
  new URL("../../src/lib/shortcuts.ts", import.meta.url),
  "utf8",
);
const settingsSource = await readFile(
  new URL("../../src/components/SettingsDialog.tsx", import.meta.url),
  "utf8",
);
const shortcutStart = settingsSource.indexOf("function ShortcutsEditor");
const shortcutEnd = settingsSource.indexOf("// ---------- Location availability ----------");
assert.ok(shortcutStart >= 0 && shortcutEnd > shortcutStart, "expected the shortcut editor scope");
const shortcutPanel = settingsSource.slice(shortcutStart, shortcutEnd);

test("stored shortcuts are validated before reaching the keyboard listener", () => {
  assert.match(shortcutsSource, /const parsed: unknown = JSON\.parse\(raw\);/);
  assert.match(shortcutsSource, /if \(!Array\.isArray\(parsed\)\) return DEFAULT_SHORTCUTS;/);
  assert.match(shortcutsSource, /KNOWN_SHORTCUT_IDS\.has\(candidate\.id as ShortcutId\)/);
  assert.match(shortcutsSource, /isValidShortcutCombo\(candidate\.combo\)/);
  assert.match(shortcutsSource, /normalizeShortcutCombo\(found\.combo\)/);
  assert.match(
    shortcutsSource,
    /new Set\(resolved\.map\(\(\{ combo \}\) => combo\)\)\.size === resolved\.length/,
  );
  assert.doesNotMatch(shortcutsSource, /JSON\.parse\(raw\) as Partial<Shortcut>\[\]/);
});

test("shortcut bindings are executable and collision-free", () => {
  assert.match(shortcutsSource, /if \(key === " "\) return "Space";/);
  assert.match(shortcutsSource, /if \(key === "\+"\) return "Plus";/);
  assert.match(
    shortcutsSource,
    /export function shortcutComboFromKeyboardEvent\([\s\S]*?normalizedShortcutKey\(event\.key\)/,
  );
  assert.match(
    shortcutsSource,
    /new Set\(saved\.map\(\(\{ combo \}\) => combo\)\)\.size !== saved\.length/,
  );
  assert.match(shortcutsSource, /return normalizedShortcutKey\(e\.key\)\.toLowerCase\(\) === key;/);
  assert.match(
    shortcutPanel,
    /const conflict = visibleList\.find\(\s*\(item\) => item\.id !== action\.id && item\.combo === combo,\s*\);\s*if \(conflict\)\s*throw new Error\([\s\S]*?already assigned to “\$\{conflict\.label\}”/,
  );
  assert.match(
    shortcutPanel,
    /if \(!combo\)\s*throw new Error\([\s\S]*?That key cannot be used for/,
  );
});

test("shortcut persistence reports unavailable or failed browser storage", () => {
  assert.match(
    shortcutsSource,
    /export function saveShortcuts\([\s\S]*?\): boolean \{[\s\S]*?if \(!key \|\| !principal \|\| !storage\) return false;/,
  );
  assert.match(
    shortcutsSource,
    /storage\.setItem\(key, JSON\.stringify\(saved\)\);[\s\S]*?return true;[\s\S]*?catch \{\s*return false;/,
  );
  assert.match(
    shortcutsSource,
    /export function resetShortcuts\([\s\S]*?\): boolean \{[\s\S]*?storage\.removeItem\(key\);[\s\S]*?return true;[\s\S]*?catch \{\s*return false;/,
  );
});

test("Settings commits shortcut state only after persistence succeeds", () => {
  assert.match(
    shortcutPanel,
    /if \(!mod\.saveShortcuts\(userKey, next\)\)\s*throw new Error\([\s\S]*?shortcut could not be saved in this browser\. Your previous shortcut is still shown\.[\s\S]*?\);\s*setList\(next\);/,
  );
  assert.match(
    shortcutPanel,
    /if \(!mod\.resetShortcuts\(userKey\)\)\s*throw new Error\(\s*"Keyboard shortcuts could not be reset in this browser\. Your current shortcuts are still shown\.",\s*\);\s*setList\(mod\.DEFAULT_SHORTCUTS\);/,
  );
  assert.match(shortcutPanel, /if \(!current\(\)\) return;\s*if \(action\.kind === "reset"\)/);
  assert.match(shortcutPanel, /const ready = principal !== null && listPrincipal === principal/);
  assert.match(
    shortcutPanel,
    /const current = \(\) =>\s*activeRef\.current &&\s*principalRef\.current === principal &&\s*operationRef\.current === operation/,
  );
  assert.match(
    shortcutPanel,
    /catch \(cause\) \{\s*if \(current\(\)\)\s*setFailure\(\{\s*principal,\s*retry,/,
  );
  assert.match(
    shortcutPanel,
    /const visibleFailure = failure\?\.principal === principal \? failure : null/,
  );
  assert.match(shortcutPanel, /Shortcuts stay in this browser when storage is available\.\s*</);
  assert.doesNotMatch(shortcutPanel, /"Mod" is/);
});

test("shortcut controls expose loading state and canonical coarse 44px touch targets", async () => {
  assert.match(shortcutPanel, /aria-busy=\{!ready \|\| pending\}/);
  assert.match(shortcutPanel, /<p role="status"[\s\S]*?Loading shortcuts…/);
  assert.match(shortcutPanel, /disabled=\{!ready \|\| pending\}/);
  assert.match(
    shortcutPanel,
    /<Button\s+size="sm"\s+variant="outline"\s+disabled=\{!ready \|\| pending\}\s+onClick=\{\(\) => void perform\(\{ kind: "reset" \}\)\}/,
  );
  const buttonSource = await readFile(
    new URL("../../src/components/ui/button.tsx", import.meta.url),
    "utf8",
  );
  assert.match(buttonSource, /sm: "h-8 /);
  assert.match(buttonSource, /\[@media\(pointer:coarse\)\]:min-h-11/);
  assert.match(shortcutPanel, /className=\{`min-h-11 text-xs[^`]*`\}/);
  assert.match(shortcutPanel, /aria-label=/);
  assert.match(shortcutPanel, /Stop recording/);
});
