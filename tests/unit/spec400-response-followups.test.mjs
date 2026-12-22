import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeResponseFollowups,
  appendFollowupToDraft,
  extractResponseFollowups,
  completedChatReply,
} from "../../src/lib/response-followups.mjs";
test("only bounded supplied suggestions render, never inferred from prose", () => {
  assert.deepEqual(normalizeResponseFollowups(undefined), []);
  assert.deepEqual(
    normalizeResponseFollowups([" one ", "one", {}, "", "x".repeat(241), "two", "three", "four"]),
    ["one", "two"],
  );
});
test("draft-only response actions still append without replacing the draft", () => {
  assert.equal(
    appendFollowupToDraft("Keep this draft ", "Explain more"),
    "Keep this draft \n\nExplain more",
  );
  const source = readFileSync("src/routes/index.tsx", "utf8");
  assert.match(source, /restoreDialogFocus\(target, responseDraftUrl\)/);
});
test("only terminal metadata is removed from a finished answer", () => {
  const block = '\n```kova-followups\n["Show an example","Compare the options"]\n```';
  assert.deepEqual(extractResponseFollowups("An answer" + block + "\n"), {
    content: "An answer",
    followups: ["Show an example", "Compare the options"],
  });
  for (const content of [
    block,
    "An answer" + block + "\nMore text",
    "An answer" + block.replace("[", ""),
  ]) {
    assert.deepEqual(extractResponseFollowups(content), { content, followups: [] });
  }
});
test("contextual followups use the existing interactive response action", () => {
  const source = readFileSync("src/components/ChatMessage.tsx", "utf8");
  assert.match(source, /kova-response-followups/);
  assert.match(source, /normalizeResponseFollowups/);
  assert.match(source, /const submitInteractive = onFollowUp/);
  const route = readFileSync("src/routes/api/chat.ts", "utf8");
  assert.match(
    route,
    /ingress\.voice \|\| selfContainedTurn \? "" : RESPONSE_FOLLOWUP_INSTRUCTIONS/,
  );
  const headers = readFileSync("src/lib/chat-summary-snapshot.mjs", "utf8");
  assert.doesNotMatch(headers, /X-Kova-Response-Followups/);
});

test("completed text replies retain suggestions but voice replies do not", () => {
  const block = '\n```kova-followups\n["First","Second","Third"]\n```';
  assert.deepEqual(completedChatReply("Answer" + block, false).followups, ["First", "Second"]);
  assert.equal(completedChatReply("Answer", true).followups, undefined);
  assert.equal(completedChatReply("Answer", false).followups, undefined);
});
