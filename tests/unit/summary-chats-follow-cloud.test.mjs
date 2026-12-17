import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../../src/routes/summary.tsx", import.meta.url), "utf8");

test("Summary follows chat history changes after the first read", () => {
  assert.match(source, /return subscribeToConversationChanges\(userKey,/);
});

test("Summary shows a loading state, not an empty message, while chats sync", () => {
  assert.match(source, /continueChats\.length === 0 && chatsSyncing \?/);
  assert.match(source, /chatHistoryView\(userKey\)\?\.ready !== true/);
});

test("Summary quick actions wrap to fit their labels instead of cutting them off", () => {
  const quick = source.slice(source.indexOf('id="quick"'), source.indexOf('id="continue"'));
  assert.match(quick, /className="flex flex-wrap gap-2"/);
  assert.doesNotMatch(quick, /grid-cols-2/);
});
