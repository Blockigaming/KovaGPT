import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("src/styles/assistant-overlays.css", "utf8");

test("sign-in provider buttons keep their outline after the hairline cleanup", () => {
  const cleanup = css.indexOf('button[data-slot="button"],');
  const restore = css.indexOf("button.border.border-border");
  assert.ok(cleanup > -1, "hairline cleanup rule is present");
  assert.ok(restore > cleanup, "outline restore follows the cleanup rule");
  const rule = css.slice(restore, css.indexOf("}", restore));
  assert.match(css.slice(cleanup, restore), /border-color: transparent !important/);
  assert.match(rule, /button\[data-variant="outline"\]/);
  assert.match(rule, /:not\(:focus-visible\)/);
  assert.match(rule, /border-color: var\(--input\) !important/);
});

test("restore rule is scoped to authentication surfaces only", () => {
  const restore = css.indexOf("button.border.border-border");
  const selector = css.slice(css.lastIndexOf("\n", css.lastIndexOf("{", restore)), restore);
  assert.match(selector, /\.kova-auth-surface/);
  assert.match(selector, /\.kova-auth-page/);
});

test("both sign-in surfaces render provider buttons the rule targets", () => {
  const dialog = readFileSync("src/components/auth/AuthDialog.tsx", "utf8");
  const page = readFileSync("src/routes/auth.tsx", "utf8");
  assert.match(dialog, /rounded-full border border-border bg-background/);
  assert.match(page, /variant="outline"/);
  assert.match(page, /Continue with GitHub/);
});
