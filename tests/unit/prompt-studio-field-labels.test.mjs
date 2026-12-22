import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/prompt-studio.tsx", import.meta.url), "utf8");

test("the prefilled Folder and Category fields have visible labels", () => {
  assert.match(source, /Folder\s*<Input[\s\S]*?aria-label="Prompt folder"/);
  assert.match(source, /Category\s*<Input[\s\S]*?aria-label="Prompt category"/);
});

test("the Saved prompts search icon is centered in its field", () => {
  assert.match(
    source,
    /<Search className="absolute left-3 top-1\/2 h-4 w-4 -translate-y-1\/2 text-muted-foreground" \/>\s*<Input\s*value=\{query\}/,
  );
});
