import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("the inbox header keeps room for the mail account picker at tablet widths", () => {
  const css = readFileSync("src/styles/inbox.css", "utf8");
  const header = css.match(/\.kova-mail-header \{[^}]*\}/)[0];
  const columns = header.match(/grid-template-columns: ([^;]+);/)[1];
  const last = columns.match(/minmax\((\d+)px, 1fr\)$/);
  assert.ok(last, columns);
  // 768px wide minus the workspace's 16px right padding leaves 752px for the header.
  const fixed = 200 + 12 + 12 + Number(last[1]);
  assert.ok(Number(last[1]) >= 160, "picker needs room for an address and its arrow");
  assert.ok(752 - fixed >= 300, "search keeps a usable width at 768px");
});
