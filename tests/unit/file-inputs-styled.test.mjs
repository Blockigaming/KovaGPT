import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const source = readFileSync("src/components/StudyPanel.tsx", "utf8");

test("the Study import field uses the shared input style instead of the bare browser control", () => {
  const label = source.indexOf("Import an exported practice set");
  const field = source.slice(label, label + 400);
  assert.match(field, /<Input\b/);
  assert.doesNotMatch(field, /<input\b/);
});

test("project logo and background uploads use the shared input style", () => {
  const editor = readFileSync("src/components/ProjectAppearanceEditor.tsx", "utf8");
  assert.doesNotMatch(editor, /<input\s+className="mt-2 block w-full text-sm"\s+type="file"/);
  assert.equal(editor.match(/<Input\s+className="[^"]*"\s+type="file"/g)?.length, 2);
});
