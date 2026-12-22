import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../../src/styles/project-directory.css", import.meta.url),
  "utf8",
);

function block(selectorEnd) {
  const re = new RegExp(`spec400-projects\\s+${selectorEnd}\\s*\\{([^}]*)\\}`);
  const m = css.match(re);
  assert.ok(m, `missing rule for ${selectorEnd}`);
  return m[1];
}
const px = (v) =>
  v
    .trim()
    .split(/\s+/)
    .map((n) => Number.parseFloat(n));

test("Projects list headings line up with the row columns below them", () => {
  const heading = block("\\.kova-project-directory-columns");
  const row = block("\\.kova-project-file-row\\s+\\.kova-project-file-link");
  const [, hRight, , hLeft] = px(heading.match(/padding:\s*([^;]+);/)[1]);
  const [, rRight, , rLeft] = px(row.match(/padding:\s*([^;]+);/)[1]);
  const gap = px(row.match(/gap:\s*([^;]+);/)[1])[0];
  const icon = px(row.match(/grid-template-columns:\s*([0-9.]+)px/)[1])[0];
  assert.equal(hLeft, rLeft + icon + gap, "Name heading starts where project names start");
  assert.equal(hRight, rRight, "Access and Last modified headings sit over their values");
  assert.match(heading, /grid-template-columns:\s*minmax\(0, 1fr\) 120px 144px;/);
  assert.match(row, /grid-template-columns:\s*32px minmax\(0, 1fr\) 120px 144px;/);
});
