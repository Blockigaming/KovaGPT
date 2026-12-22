import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const panel = readFileSync("src/components/WorkExecutionPanel.tsx", "utf8");

test("Work says a plan requirement shared by every mode once, in its status line", () => {
  assert.match(panel, /role="status"[\s\S]*?selectedModel\?\.reason/);
  assert.match(panel, /option\.reason && option\.reason !== sharedReason/);
  assert.doesNotMatch(
    panel,
    /Reasoning effort can affect response time and token use\.\s*\{selectedModel\?\.reason/,
  );
});
