import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const read = (name) => readFileSync(new URL("../../src/" + name, import.meta.url), "utf8");
test("Work objective controls align on a 44px bottom edge and execution has separation", () => {
  const source = read("components/WorkSessionPanel.tsx");
  assert.match(source, /const button = "min-h-11/);
  assert.match(source, /mt-3 flex flex-wrap items-end gap-2/);
  assert.match(source, /mt-1 block min-h-11 w-full/);
  assert.match(source, /<div className="mt-4">\s*<WorkExecutionPanel/);
});
test("Library preview title matches desktop body left inset without encroaching on close control", () => {
  const source = read("routes/library.tsx");
  assert.match(source, /border-b border-border p-4 pr-16 sm:pl-6/);
  assert.match(source, /overflow-auto p-4[^"\n]+sm:p-6/);
});
test("Scheduled Tasks does not render unrelated workspace browsing or errors", () => {
  const source = read("routes/scheduled-tasks.tsx");
  assert.doesNotMatch(source, /RelatedWorkspaceItems|relatedWorkspaceOpen|Context for automations/);
  assert.match(source, /<Tabs value=\{filter\}/);
});

test("legacy image history announces loading and routes generation to chat", () => {
  const source = read("routes/images.tsx");
  assert.match(source, /role="status"[\s\S]*?Loading image history/);
  assert.match(source, /navigate\(\{ to: "\/", search: \{ compose: "image" \} \}\)/);
  assert.doesNotMatch(source, /id="image-generation-error"|\/api\/generate-image/);
});
