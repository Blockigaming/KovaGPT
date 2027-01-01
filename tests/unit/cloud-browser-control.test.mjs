import assert from "node:assert/strict";
import test from "node:test";
import {
  cloudBrowserTabLimit,
  manageCloudBrowserTabs,
  parseCloudBrowserControl as parse,
  resolveCloudBrowserPath,
  setCloudPageLifecycle,
  transitionCloudBrowserPages,
} from "../../src/lib/cloud-browser-control.ts";

test("Browserbase control accepts bounded viewport changes and same-frame pointer input", () => {
  const frame = "75361397-312d-4be8-8123-9f6de919b17a";
  for (const action of [
    { kind: "takeover" },
    { kind: "release" },
    { kind: "back" },
    { kind: "forward" },
    { kind: "reload" },
    { kind: "new-tab" },
    { kind: "sleep" },
    { kind: "wake" },
    { kind: "switch-tab", tabId: frame },
    { kind: "close-tab", tabId: frame },
    { kind: "navigate", path: "/docs?view=guide" },
    { kind: "frame" },
    { kind: "frame", width: 320, height: 644 },
    { kind: "click", frame, x: 100, y: 20 },
    { kind: "scroll", frame, x: 100, y: 20, deltaX: 0, deltaY: 200 },
    { kind: "input", text: "public search" },
  ]) {
    assert.deepEqual(parse(action), action);
  }
});

test("Browserbase input rejects URLs, unknown actions, and oversized or malformed activity", () => {
  for (const action of [
    { kind: "navigate", url: "https://example.com" },
    { kind: "navigate", path: "https://other.example" },
    { kind: "navigate", path: "//other.example" },
    { kind: "navigate", path: "/\\other.example" },
    { kind: "navigate", path: "/\t/other.example" },
    { kind: "navigate", path: "/" + "x".repeat(2048) },
    { kind: "reload", ownerId: "another-principal" },
    { kind: "new-tab", url: "https://other.example" },
    { kind: "sleep", ownerId: "another-principal" },
    { kind: "wake", sessionId: "another-session" },
    { kind: "switch-tab", tabId: "not-a-tab" },
    { kind: "close-tab" },
    {
      kind: "switch-tab",
      tabId: "75361397-312d-4be8-8123-9f6de919b17a",
      ownerId: "another-principal",
    },
    { kind: "close-tab", tabId: 42 },
    { kind: "takeover", ownerId: "another-principal" },
    { kind: "frame", width: 1601, height: 644 },
    { kind: "frame", width: 320 },
    { kind: "click", frame: "unverified", x: 100, y: 20 },
    { kind: "input", text: "\u{1f60a}".repeat(800) },
    { kind: "key", key: "Control+L" },
  ]) {
    assert.equal(parse(action), null);
  }
});

test("address controls cannot change the authorized origin", () => {
  const origin = "https://example.com";
  assert.equal(
    resolveCloudBrowserPath(origin, "/docs?q=test")?.href,
    "https://example.com/docs?q=test",
  );
  for (const path of [
    "//other.example",
    "/\\other.example",
    "https://other.example/",
    "javascript:alert(1)",
  ])
    assert.equal(resolveCloudBrowserPath(origin, path), null);
  assert.equal(resolveCloudBrowserPath("http://example.com", "/"), null);
  assert.equal(resolveCloudBrowserPath("https://user:secret@example.com", "/"), null);
});

function tabFixture(failOpen = false) {
  let activeTabId = "tab-1";
  let sequence = 1;
  const tabIds = [activeTabId];
  const opened = [];
  const adapter = {
    state: () => ({ tabIds: [...tabIds], activeTabId }),
    create: async () => {
      activeTabId = `tab-${++sequence}`;
      tabIds.push(activeTabId);
      return activeTabId;
    },
    openHome: async (id) => {
      if (failOpen) throw new Error("provider_unavailable");
      opened.push(id);
    },
    select: (id) => {
      activeTabId = id;
    },
    close: async (id) => {
      tabIds.splice(tabIds.indexOf(id), 1);
      if (activeTabId === id) activeTabId = tabIds[0];
    },
  };
  return { adapter, opened };
}

test("tab controls operate only on tabs in the current session", async () => {
  const { adapter, opened } = tabFixture();
  assert.deepEqual(await manageCloudBrowserTabs({ kind: "new-tab" }, adapter), {
    tabIds: ["tab-1", "tab-2"],
    activeTabId: "tab-2",
  });
  assert.deepEqual(opened, ["tab-2"]);
  await assert.rejects(
    manageCloudBrowserTabs({ kind: "switch-tab", tabId: "foreign" }, adapter),
    /cloud_browser_tab_unavailable/,
  );
  await assert.rejects(
    manageCloudBrowserTabs({ kind: "close-tab", tabId: "foreign" }, adapter),
    /cloud_browser_tab_unavailable/,
  );
  assert.equal(
    (await manageCloudBrowserTabs({ kind: "switch-tab", tabId: "tab-1" }, adapter)).activeTabId,
    "tab-1",
  );
  assert.deepEqual(await manageCloudBrowserTabs({ kind: "close-tab", tabId: "tab-1" }, adapter), {
    tabIds: ["tab-2"],
    activeTabId: "tab-2",
  });
  await assert.rejects(
    manageCloudBrowserTabs({ kind: "close-tab", tabId: "tab-2" }, adapter),
    /cloud_browser_last_tab/,
  );
});

test("tab capacity is enforced and a failed new page restores the previous tab", async () => {
  const { adapter } = tabFixture();
  for (let i = 1; i < cloudBrowserTabLimit; i++)
    await manageCloudBrowserTabs({ kind: "new-tab" }, adapter);
  const before = adapter.state();
  await assert.rejects(
    manageCloudBrowserTabs({ kind: "new-tab" }, adapter),
    /cloud_browser_tab_limit/,
  );
  assert.deepEqual(adapter.state(), before);
  const failed = tabFixture(true).adapter;
  await assert.rejects(manageCloudBrowserTabs({ kind: "new-tab" }, failed), /provider_unavailable/);
  assert.deepEqual(failed.state(), { tabIds: ["tab-1"], activeTabId: "tab-1" });
});

test("sleep and wake require acknowledgement from every page in the retained session", async () => {
  const calls = [];
  const transition = async (page, state) => {
    calls.push([page, state]);
  };
  await transitionCloudBrowserPages(["one", "two"], "frozen", transition);
  await transitionCloudBrowserPages(["one", "two"], "active", transition);
  assert.deepEqual(calls, [
    ["one", "frozen"],
    ["two", "frozen"],
    ["one", "active"],
    ["two", "active"],
  ]);
  await assert.rejects(
    transitionCloudBrowserPages([], "frozen", transition),
    /cloud_browser_lifecycle_unavailable/,
  );
  await assert.rejects(
    transitionCloudBrowserPages(["one", "two"], "frozen", async (page) => {
      if (page === "two") throw new Error("provider_rejected");
    }),
    /cloud_browser_lifecycle_unavailable/,
  );
  await assert.rejects(
    transitionCloudBrowserPages(["one"], "frozen", () => new Promise(() => {}), 10),
    /cloud_browser_lifecycle_timeout/,
  );
});

test("browser address accepts same-site shorthand and explicit Google searches", async () => {
  const { resolveCloudBrowserAddress } = await import("../../src/lib/cloud-browser-control.ts");
  assert.equal(
    resolveCloudBrowserAddress("example.com", "example.com/docs")?.href,
    "https://example.com/docs",
  );
  assert.equal(
    resolveCloudBrowserAddress("www.google.com", "? cloud browser")?.href,
    "https://www.google.com/search?q=cloud+browser",
  );
  for (const input of [
    "https://not-google.com/",
    "//example.com/",
    "javascript:alert(1)",
    "example.com@other.com",
  ])
    assert.equal(resolveCloudBrowserAddress("www.google.com", input), null);
  assert.equal(resolveCloudBrowserAddress("example.com", "? send nothing"), null);
});

test("a slow CDP detach cannot discard an acknowledged sleep or wake", async () => {
  const events = [];
  for (const state of ["frozen", "active"]) {
    const client = {
      async send(method, params) {
        assert.equal(method, "Page.setWebLifecycleState");
        events.push(params.state);
      },
      detach() {
        events.push("detach");
        return new Promise(() => {});
      },
    };
    await transitionCloudBrowserPages([client], state, setCloudPageLifecycle, 100);
  }
  assert.deepEqual(events, ["frozen", "detach", "active", "detach"]);
});

test("a failed CDP freeze still rejects the whole transition and releases the client", async () => {
  let detached = false;
  const client = {
    async send() {
      throw new Error("page closed");
    },
    async detach() {
      detached = true;
      throw new Error("connection closed");
    },
  };
  await assert.rejects(
    transitionCloudBrowserPages([client], "frozen", setCloudPageLifecycle),
    /cloud_browser_lifecycle_unavailable/,
  );
  assert.equal(detached, true);
});
