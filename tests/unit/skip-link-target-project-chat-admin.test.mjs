import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../src/routes/${path}`, import.meta.url), "utf8");

test("every state of a project chat has the skip link's target", () => {
  const page = read("projects.$projectId.chat.$chatId.tsx");
  const shells = page.split("<AppShell>").slice(1);
  assert.equal(shells.length, 5);
  for (const shell of shells)
    assert.match(shell.split("</AppShell>")[0], /<main\s+id="main-content"\s+tabIndex=\{-1\}/);
  assert.equal((page.match(/<main\b/g) ?? []).length, (page.match(/<\/main>/g) ?? []).length);
});

test("the Kova moderation page has the skip link's target", () => {
  const page = read("admin/kovas.tsx");
  assert.match(page, /<AppShell>\s*<main\s+id="main-content"\s+tabIndex=\{-1\}/);
});
