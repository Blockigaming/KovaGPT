import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("loading screens show a sidebar only where the real sidebar is pinned", () => {
  const topBar = readFileSync("src/components/MobileTopBar.tsx", "utf8");
  assert.match(topBar, /kova-topbar[^"]*lg:hidden/);
  const gate = readFileSync("src/components/auth/ClerkSafe.tsx", "utf8");
  assert.match(gate, /<aside className="hidden [^"]*lg:block">/);
  assert.doesNotMatch(gate, /<aside className="hidden [^"]*md:block">/);
  const css = readFileSync("src/styles/spec400-chat.css", "utf8");
  assert.match(
    css,
    /@media \(min-width: 1024px\) \{\s*\.kova-loading-sidebar \{\s*display: block;/,
  );
  assert.doesNotMatch(css, /@media \(min-width: 768px\) \{\s*\.kova-loading-sidebar/);
});
