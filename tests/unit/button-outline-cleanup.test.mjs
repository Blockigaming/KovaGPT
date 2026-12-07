import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("src/styles/assistant-overlays.css", "utf8");
const cleanup = css.slice(css.indexOf('button[data-slot="button"],'));
const rule = cleanup.slice(0, cleanup.indexOf("}") + 1);

test("hairline cleanup never strips the border of a button that declares one", () => {
  assert.match(rule, /:not\(\.border, :focus-visible\)/);
  assert.match(rule, /border-color: transparent !important/);
  for (const surface of [
    "dialog-content",
    "alert-dialog-content",
    "sheet-content",
    "popover-content",
    "menu-content",
  ])
    assert.ok(rule.includes(`[data-slot="${surface}"] button`), `${surface} buttons covered`);
});

test("no auth-specific or fixed-color override is needed or present", () => {
  assert.doesNotMatch(css, /kova-auth-surface[^{]*button\.border/);
  assert.doesNotMatch(css, /border-color: var\(--input\) !important/);
});

test("the shared Button outline variant carries the border utility the cleanup keys on", () => {
  const button = readFileSync("src/components/ui/button.tsx", "utf8");
  assert.match(button, /outline:\s*"border border-input/);
});

test("sign-in providers and help chips use the border utility", () => {
  const dialog = readFileSync("src/components/auth/AuthDialog.tsx", "utf8");
  const page = readFileSync("src/routes/auth.tsx", "utf8");
  assert.match(dialog, /rounded-full border border-border bg-background/);
  assert.match(page, /variant="outline"/);
});
