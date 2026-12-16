import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const brain = readFileSync(
  new URL("../../src/lib/kova-brain.functions.ts", import.meta.url),
  "utf8",
);

test("Brain counts the same memories that the Memory page lists", () => {
  assert.match(brain, /brainTable\(context\.supabase, "chat_memories"\)/);
  assert.match(
    brain,
    /const memories = \(memoryResult\.count \?\? 0\) \+ \(chatMemoryResult\.count \?\? 0\);/,
  );
});
