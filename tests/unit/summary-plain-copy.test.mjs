import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/summary.tsx", import.meta.url), "utf8");

test("Summary headings and empty states read as plain sentences, not hyphen fragments", () => {
  assert.match(source, /title="Unread Gmail"/);
  assert.match(source, /"No recent chats yet\. Start one from the composer above\."/);
  assert.doesNotMatch(source, /"Gmail - unread"|yet - start/);
});
