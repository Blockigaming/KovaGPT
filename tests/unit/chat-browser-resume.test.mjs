import { reactFixture } from "../helpers/kova-react-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  canResumeBrowserPage,
  readableBrowserLink,
  issueBrowserLinkGrant,
  consumeBrowserLinkGrant,
  consumeBrowserDisclosureGrant,
} from "../../src/lib/chat-browser-resume.ts";
import {
  parseCloudBrowserControl,
  parseCloudBrowserRelayAction,
  sameShareableBrowserFrame,
} from "../../src/lib/cloud-browser-control.ts";

const chatId = "75361397-312d-4be8-8123-9f6de919b17a";
test("a passive refresh preserves share consent only for the same visible public page", () => {
  const frame = {
    id: "first",
    siteOrigin: "https://example.com",
    activeTabId: "a",
    jpeg: "visible",
  };
  assert.equal(sameShareableBrowserFrame(frame, { ...frame }), true);
  assert.equal(sameShareableBrowserFrame(frame, null), false);
  for (const change of [
    { id: "second" },
    { activeTabId: "b" },
    { jpeg: "changed" },
    { siteOrigin: "https://elsewhere.example" },
    { sleeping: true },
    { identityRedirect: {} },
    { deviceReviewId: "pending" },
    { deviceLogin: "remote" },
  ])
    assert.equal(sameShareableBrowserFrame(frame, { ...frame, ...change }), false);
});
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

test("native disclosure inspection uses an opaque page-bound grant and shares the navigation budget", () => {
  const origin = "https://application.net";
  let next = 0;
  const issued = issueBrowserLinkGrant({
    turnId: chatId,
    origin,
    source: origin + "/account",
    expiresAt: 50,
    now: 1,
    remaining: 2,
    visited: new Set(),
    candidates: [{ href: origin + "/reports", label: "Reports" }],
    disclosures: [
      { index: 1, label: "Order details" },
      { index: -1, label: "Invalid" },
    ],
    nextId: () => String(++next),
  });
  assert.equal(issued.controls.length, 1);
  const id = issued.controls[0].id;
  assert.equal(consumeBrowserLinkGrant(issued.grant, chatId, origin + "/account", id, 2), null);
  for (const [turn, page, now] of [
    ["other", origin + "/account", 2],
    [chatId, origin + "/reports", 2],
    [chatId, origin + "/account", 50],
  ])
    assert.equal(consumeBrowserDisclosureGrant(issued.grant, turn, page, id, now), null);
  const selected = consumeBrowserDisclosureGrant(issued.grant, chatId, origin + "/account", id, 2);
  assert.deepEqual(selected.disclosure, { index: 1, label: "Order details" });
  assert.equal(selected.remaining, 1);
  const nextPage = issueBrowserLinkGrant({
    turnId: chatId,
    origin,
    source: selected.target,
    expiresAt: selected.expiresAt,
    now: 3,
    remaining: selected.remaining,
    visited: selected.visited,
    candidates: [{ href: origin + "/reports", label: "Reports" }],
    disclosures: [],
    nextId: () => String(++next),
  });
  const final = consumeBrowserLinkGrant(
    nextPage.grant,
    chatId,
    selected.target,
    nextPage.links[0].id,
    4,
  );
  assert.equal(final.remaining, 0);
  const action = { kind: "read-control", chatId, controlId: chatId, turnId: chatId };
  assert.deepEqual(parseCloudBrowserRelayAction(action), action);
  assert.equal(parseCloudBrowserControl(action), null);
  assert.equal(parseCloudBrowserRelayAction({ ...action, selector: "button" }), null);
  assert.equal(parseCloudBrowserRelayAction({ ...action, controlId: "details" }), null);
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
  assert.equal(
    readableBrowserLink("https://example.com", "https://example.com/docs/chapter-2"),
    "https://example.com/docs/chapter-2",
  );
  for (const url of [
    "https://other.example/docs",
    "http://example.com/docs",
    "https://example.com/docs?secret=1",
    "https://example.com/logout",
    "https://example.com/account/delete",
    "https://example.com/%6cogin",
    "https://example.com/docs#token",
    "https://user:pass@example.com/docs",
  ])
    assert.equal(readableBrowserLink("https://example.com", url), null);
  const action = { kind: "read-link", chatId, linkId: chatId, turnId: chatId };
  assert.deepEqual(parseCloudBrowserRelayAction(action), action);
  assert.equal(parseCloudBrowserControl(action), null);
  assert.equal(parseCloudBrowserRelayAction({ ...action, url: "https://example.com/docs" }), null);
  const resume = { kind: "resume", chatId, continuation: { turnId: chatId, limit: 3 } };
  assert.deepEqual(parseCloudBrowserRelayAction(resume), resume);
  assert.equal(
    parseCloudBrowserRelayAction({ ...resume, continuation: { turnId: chatId, limit: 4 } }),
    null,
  );
  assert.equal(parseCloudBrowserRelayAction({ kind: "read-link", chatId, linkId: chatId }), null);
});

test("sequential browser capabilities bind to the authorized turn, page and expiry", () => {
  const origin = "https://example.com";
  let n = 0;
  const base = { turnId: chatId, origin, expiresAt: 100, now: 1, nextId: () => String(++n) };
  const a = issueBrowserLinkGrant({
    ...base,
    source: origin + "/a",
    remaining: 3,
    visited: new Set(),
    candidates: [
      { href: origin + "/b", label: "B" },
      { href: origin + "/b", label: "duplicate" },
      { href: origin + "/logout", label: "Sign out" },
      { href: "https://elsewhere.example", label: "External" },
    ],
  });
  assert.equal(a.links.length, 1);
  const id = a.links[0].id;
  assert.equal(consumeBrowserLinkGrant(a.grant, "other", origin + "/a", id, 2), null);
  assert.equal(consumeBrowserLinkGrant(a.grant, chatId, origin + "/c", id, 2), null);
  assert.equal(consumeBrowserLinkGrant(a.grant, chatId, origin + "/a", id, 100), null);
  const step = consumeBrowserLinkGrant(a.grant, chatId, origin + "/a", id, 2);
  assert.equal(step.remaining, 2);
  const b = issueBrowserLinkGrant({
    ...base,
    source: step.target,
    remaining: step.remaining,
    visited: step.visited,
    candidates: [
      { href: origin + "/a", label: "Back" },
      { href: origin + "/c", label: "C" },
    ],
  });
  assert.equal(b.links.length, 1);
  assert.equal(consumeBrowserLinkGrant(b.grant, chatId, step.target, id, 3), null);
  const second = consumeBrowserLinkGrant(b.grant, chatId, step.target, b.links[0].id, 3);
  assert.equal(second.remaining, 1);
  assert.equal(
    issueBrowserLinkGrant({
      ...base,
      source: second.target,
      remaining: 0,
      visited: second.visited,
      candidates: [{ href: origin + "/d", label: "D" }],
    }).grant,
    undefined,
  );
});

test("Share waits for a passive refresh once and cancels if the frame changes or the panel closes", async () => {
  for (const scenario of ["unchanged", "changed", "closed", "input"]) {
    const frame = { id: "one", jpeg: "page", siteOrigin: state.origin, width: 700, height: 500 };
    let refresh;
    const resumed = [];
    const pending = Promise.withResolvers();
    const props = {
      browser: { hostname: "example.com", previewPath: "/api/browser/preview/" + chatId },
      ownerId: "owner",
      initialFrame: frame,
      onClose: () => {},
      onResume: (follow) => {
        resumed.push(follow);
        return true;
      },
    };
    const ui = reactFixture(
      "src/components/CloudBrowserTakeover.tsx",
      (m) => () => m.CloudBrowserTakeover(props),
      {
        globals: {
          AbortController,
          window: {
            setTimeout: (fn) => {
              refresh = fn;
              return 1;
            },
            clearTimeout: () => {},
          },
          document: {
            visibilityState: "visible",
            addEventListener: () => {},
            removeEventListener: () => {},
          },
        },
        modules: {
          "./BrowserWorkspace": { BrowserWorkspace: "workspace" },
          "./BrowserDormantScreen": {},
          "./CloudBrowserDeviceLogin": {},
          "./CloudBrowserViewport": { CloudBrowserViewport: "viewport" },
          "./CloudBrowserPreview": {},
          "@/lib/auth-fetch": { fetchWithTimeoutAuthenticated: () => pending.promise },
          "@/lib/browser-activity-contract.mjs": {},
          "@/lib/cloud-browser-control": { sameShareableBrowserFrame, cloudBrowserTabLimit: 4 },
        },
      },
    );
    await ui.flush();
    refresh();
    await ui.click("Share page and continue");
    await ui.click("Share page and allow up to 3 reading steps");
    assert.deepEqual(resumed, []);
    if (scenario === "closed") ui.unmount();
    if (scenario === "input") ui.find("viewport").props.onInput({ kind: "key", key: "Enter" });
    pending.resolve(
      Response.json({
        frame: scenario === "changed" ? { ...frame, id: "two", jpeg: "other" } : frame,
      }),
    );
    await ui.flush();
    assert.deepEqual(resumed, scenario === "unchanged" ? [false] : [], scenario);
    ui.unmount();
  }
});
