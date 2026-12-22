import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(new URL("../../src/routes/context-packs.tsx", import.meta.url), "utf8");

test("Context Packs shows a cut memory title on a word with an ellipsis, as Memory does", () => {
  assert.match(route, /import \{ memoryHeading \} from "@\/lib\/memory-title";/);
  assert.match(
    route,
    /type: "memory" as const,\s+id: memory\.id,\s+title: memoryHeading\(memory\.title\),/,
  );
});
