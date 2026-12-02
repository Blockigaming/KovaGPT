import assert from "node:assert/strict";
import test from "node:test";
import { canResumeBrowserPage, readableBrowserLink } from "../../src/lib/chat-browser-resume.ts";
import {
  parseCloudBrowserControl,
  parseCloudBrowserRelayAction,
} from "../../src/lib/cloud-browser-control.ts";

const chatId = "75361397-312d-4be8-8123-9f6de919b17a";
const state = {
  actualChatId: chatId,
  chatId,
  origin: "https://example.com",
  pageUrl: "https://example.com/account",
  takeover: true,
  busy: false,
  sleeping: false,
  privateInputPending: false,
};
test("same-session evidence requires the original chat and website and no private input", () => {
  assert.equal(canResumeBrowserPage(state), true);
  for (const change of [
    { actualChatId: undefined },
    { chatId: "other-chat" },
    { takeover: false },
    { busy: true },
    { sleeping: true },
    { privateInputPending: true },
    { pageUrl: "https://elsewhere.example/account" },
    { pageUrl: "https://example.com/login" },
    { pageUrl: "https://example.com/oauth/callback?code=private" },
    { pageUrl: "https://user:password@example.com/account" },
  ])
    assert.equal(canResumeBrowserPage({ ...state, ...change }), false);
});
test("the private relay action is unavailable through the public browser parser", () => {
  const action = { kind: "resume", chatId };
  assert.equal(parseCloudBrowserControl(action), null);
  assert.deepEqual(parseCloudBrowserRelayAction(action), action);
  for (const invalid of [
    null,
    { kind: "resume" },
    { kind: "resume", chatId: "foreign" },
    { ...action, ownerId: chatId },
  ])
    assert.equal(parseCloudBrowserRelayAction(invalid), null);
});

test("one-step continuation rejects arbitrary destinations, credential paths and query data", () => {
  assert.equal(readableBrowserLink("https://example.com", "https://example.com/docs/chapter-2"), "https://example.com/docs/chapter-2");
  for (const url of ["https://other.example/docs", "http://example.com/docs", "https://example.com/docs?secret=1", "https://example.com/logout", "https://example.com/account/delete", "https://example.com/%6cogin", "https://example.com/docs#token", "https://user:pass@example.com/docs"])
    assert.equal(readableBrowserLink("https://example.com", url), null);
  const action = {kind: "read-link", chatId, linkId: chatId};
  assert.deepEqual(parseCloudBrowserRelayAction(action), action);
  assert.equal(parseCloudBrowserControl(action), null);
  assert.equal(parseCloudBrowserRelayAction({...action, url: "https://example.com/docs"}), null);
  assert.deepEqual(parseCloudBrowserRelayAction({kind:"resume", chatId, followLinks: true}), {kind:"resume", chatId, followLinks:true});
});
