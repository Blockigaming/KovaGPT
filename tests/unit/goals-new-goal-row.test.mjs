import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("the new goal field stretches to the Add button's height", () => {
  const source = readFileSync("src/routes/goals.tsx", "utf8");
  assert.match(
    source,
    /id="new-goal-title"[\s\S]*?className="h-auto min-h-9 min-w-0 flex-1 self-stretch/,
  );
  assert.match(source, /<div className="mt-2 flex gap-2">\s*<Input\s+id="new-goal-title"/);
});
