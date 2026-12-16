import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// A red-filled button whose icon is also coloured red shows as a blank red dot.
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (path.endsWith(".tsx")) out.push(path);
  }
  return out;
}

test("no red-filled button also paints its icon red", () => {
  const offenders = [];
  for (const file of walk("src")) {
    const source = readFileSync(file, "utf8");
    const tags = source.match(/<Button\b[\s\S]*?<\/Button>/g) ?? [];
    for (const tag of tags) {
      if (!tag.includes('variant="destructive"')) continue;
      const className = tag.match(/\sclassName="([^"]*)"/)?.[1] ?? "";
      if (/(^|\s)text-destructive(\s|$)/.test(className)) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test("saved pack, prompt and comment delete buttons keep a visible red trash icon", () => {
  for (const [file, label] of [
    ["src/routes/context-packs.tsx", "aria-label={`Delete ${pack.name}`}"],
    ["src/routes/prompt-studio.tsx", "aria-label={`Delete ${item.name}`}"],
    ["src/components/ProjectCollaboration.tsx", 'aria-label="Delete comment"'],
  ]) {
    const source = readFileSync(file, "utf8");
    const at = source.indexOf(label);
    assert.ok(at > 0, file);
    const start = source.lastIndexOf("<Button", at);
    const tag = source.slice(start, source.indexOf("<Trash2", at));
    assert.match(tag, /variant="ghost"/, file);
    assert.match(tag, /text-destructive/, file);
  }
});
