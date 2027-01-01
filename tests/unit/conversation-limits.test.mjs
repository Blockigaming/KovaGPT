import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationTextTokens,
  conversationTokenLimit,
  conversationTokens,
} from "../../src/lib/conversation-limits.mjs";

test("conversation ceilings follow the plan and response mode", () => {
  assert.equal(conversationTokenLimit("free", false), 27_000);
  assert.equal(conversationTokenLimit("free", true), 27_000);
  assert.equal(conversationTokenLimit("plus", false), 54_000);
  assert.equal(conversationTokenLimit("plus", true), 256_000);
  assert.equal(conversationTokenLimit("pro", false), 128_000);
  assert.equal(conversationTokenLimit("pro", true), 400_000);
  assert.equal(conversationTokenLimit("constructor", true), 27_000);
});

test("transcript counts sum text from both participants and account for UTF-8", () => {
  assert.equal(conversationTokens([]), 0);
  assert.equal(conversationTextTokens("😀"), 2);
  assert.equal(conversationTokens([{ content: "abcdef" }, { content: "😀" }]), 4);
});
