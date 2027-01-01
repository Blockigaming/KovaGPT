import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = readFileSync("src/components/ChatHistorySync.tsx", "utf8");
const ast = ts.createSourceFile(
  "ChatHistorySync.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let callback;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "acquire") callback = node;
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(callback, "exercise the production lock callback");
const executable = ts.transpileModule(`const acquire = ${callback.getText(ast)}; acquire;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

function harness() {
  const lifetime = new AbortController();
  const requests = [];
  const events = [];
  const retryTimers = new Map();
  const view = { writable: false };
  let initialized = 0;
  const context = {
    lifetime,
    ownerId: "owner-a",
    view,
    controller: null,
    legacy: { active: [], archived: [] },
    controls: new Map(),
    channel: null,
    AbortController,
    AbortSignal,
    setTimeout(callback, delay) {
      const id = Symbol();
      retryTimers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) {
      retryTimers.delete(id);
    },
    timer: undefined,
    handoffTimer: undefined,
    releaseWriter: undefined,
    document: { hasFocus: () => true },
    requestWriter: () => events.push("requested"),
    onLockError: (error) => {
      throw error;
    },
    event: (phase) => events.push(phase),
    readOnlyRefresh: async () => {},
    loadChatHistoryDevice: async () => null,
    commitChatHistoryDevice: async () => {},
    requestWorkSync: async () => {},
    notifyChatHistoryChanged: () => {},
    tick: async () => {},
    createChatHistoryController: () => ({
      initialize: async () => {
        initialized += 1;
      },
    }),
    navigator: {
      locks: {
        request(name, options, acquire) {
          assert.equal(name, "kova-chat-history:owner-a");
          assert.equal(options.signal, lifetime.signal);
          assert.equal(options.steal, undefined);
          assert.equal(options.ifAvailable, undefined);
          return new Promise((resolve, reject) => {
            const abort = () => reject(new DOMException("Aborted", "AbortError"));
            options.signal.addEventListener("abort", abort, { once: true });
            requests.push({
              acquire(lock) {
                options.signal.removeEventListener("abort", abort);
                return acquire(lock);
              },
              resolve,
              reject,
            });
          });
        },
      },
    },
  };
  const acquire = vm.runInNewContext(executable, context);
  return {
    acquire,
    context,
    lifetime,
    requests,
    events,
    view,
    retryTimers,
    initialized: () => initialized,
  };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

test("a blocked tab waits without stealing or writing and resumes on release", async () => {
  const h = harness();
  const waiting = h.acquire(null);
  await flush();
  assert.equal(h.view.writable, false);
  assert.equal(h.initialized(), 0);
  assert.deepEqual(h.events, ["other_tab", "requested"]);
  assert.equal(h.requests.length, 1);
  const request = h.requests[0];
  const owned = request.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  assert.equal(h.initialized(), 1);
  assert.equal(h.view.writable, true);
  assert.deepEqual(h.events, ["other_tab", "requested", "connecting"]);
  h.lifetime.abort();
  await owned;
  request.resolve();
  await waiting;
});

test("unmount cancels a queued writer without initializing or becoming writable", async () => {
  const h = harness();
  const waiting = h.acquire(null);
  const rejection = assert.rejects(waiting, { name: "AbortError" });
  await flush();
  h.lifetime.abort();
  await rejection;
  assert.equal(h.initialized(), 0);
  assert.equal(h.view.writable, false);
});

test("an already stopped owner neither queues nor initializes", async () => {
  const h = harness();
  h.lifetime.abort();
  await h.acquire(null);
  await h.acquire({ name: "kova-chat-history:owner-a" });
  assert.equal(h.requests.length, 0);
  assert.equal(h.initialized(), 0);
});

test("ownership initialization must finish before the composer becomes writable", async () => {
  const h = harness();
  let finish;
  h.context.createChatHistoryController = () => ({
    initialize: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  assert.equal(h.view.writable, false);
  finish();
  await flush();
  assert.equal(h.view.writable, true);
  h.lifetime.abort();
  await owned;
});

test("an owner stopped during initialization cannot enable editing", async () => {
  const h = harness();
  let finish;
  h.context.createChatHistoryController = () => ({
    initialize: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  h.lifetime.abort();
  finish();
  await owned;
  assert.equal(h.view.writable, false);
});

test("cancelled initialization cannot restore a stopped owner's writable state", async () => {
  const h = harness();
  let fail;
  h.context.createChatHistoryController = () => ({
    initialize: () =>
      new Promise((resolve, reject) => {
        fail = reject;
      }),
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  h.lifetime.abort();
  fail(new DOMException("Aborted", "AbortError"));
  await owned;
  assert.equal(h.view.writable, false);
  assert.deepEqual(h.events, ["connecting"]);
});

test("a live writer yields and rejoins behind the requesting tab", async () => {
  const h = harness();
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  assert.equal(h.view.writable, true);
  const writer = h.context.controller;
  h.context.releaseWriter();
  assert.equal(h.view.writable, false);
  await owned;
  assert.notEqual(h.context.controller, writer);
  assert.equal(h.context.controls.size, 0);
  assert.equal(h.requests.length, 1);
  const nextOwner = h.requests[0].acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  assert.equal(h.view.writable, true);
  assert.equal(h.initialized(), 2);
  h.lifetime.abort();
  await nextOwner;
  h.requests[0].resolve();
});

test("a transient device failure recovers without displaying an error or requiring a click", async () => {
  const h = harness();
  let attempts = 0;
  h.context.createChatHistoryController = () => ({
    initialize: async () => {
      if (++attempts === 1) throw new Error("chat_history_device_unavailable");
    },
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  assert.equal(attempts, 1);
  assert.equal(h.view.writable, false);
  assert.deepEqual(h.events, ["connecting"]);
  const retry = [...h.retryTimers.values()][0];
  assert.equal(retry.delay, 250);
  retry.callback();
  await flush();
  assert.equal(attempts, 2);
  assert.equal(h.view.writable, true);
  assert.deepEqual(h.events, ["connecting"]);
  assert.equal(h.retryTimers.size, 0);
  h.lifetime.abort();
  await owned;
});

test("persistent initialization failures surface a warning only after bounded retries", async () => {
  const h = harness();
  let attempts = 0;
  h.context.createChatHistoryController = () => ({
    initialize: async () => {
      attempts++;
      if (attempts <= 4) throw new Error("chat_history_device_unavailable");
    },
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  for (const delay of [250, 750, 1500]) {
    assert.deepEqual(h.events, ["connecting"]);
    const retry = [...h.retryTimers.values()][0];
    assert.equal(retry.delay, delay);
    retry.callback();
    await flush();
  }
  assert.equal(attempts, 4);
  assert.equal(h.view.writable, false);
  assert.deepEqual(h.events, ["connecting", "device_error"]);
  const recovery = [...h.retryTimers.values()][0];
  assert.equal(recovery.delay, 15000);
  recovery.callback();
  await flush();
  assert.equal(attempts, 5);
  assert.equal(h.view.writable, true);
  assert.equal(h.retryTimers.size, 0);
  h.lifetime.abort();
  await owned;
});

test("sign-out cancels the scheduled retry without restoring the old owner's writer", async () => {
  const h = harness();
  let attempts = 0;
  h.context.createChatHistoryController = () => ({
    initialize: async () => {
      attempts++;
      throw new Error("chat_history_device_unavailable");
    },
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  assert.equal(h.retryTimers.size, 1);
  h.lifetime.abort();
  await owned;
  assert.equal(attempts, 1);
  assert.equal(h.view.writable, false);
  assert.equal(h.retryTimers.size, 0);
  assert.deepEqual(h.events, ["connecting"]);
});

test("a failed writer can reopen on send without another retry ladder", async () => {
  const h = harness();
  let attempts = 0;
  h.context.createChatHistoryController = () => ({
    initialize: async () => {
      if (++attempts <= 5) throw new Error("chat_history_device_unavailable");
      h.view.ready = true;
    },
  });
  const owned = h.acquire({ name: "kova-chat-history:owner-a" });
  await flush();
  for (let i = 0; i < 3; i++) {
    [...h.retryTimers.values()][0].callback();
    await flush();
  }
  await h.view.retryInitialization();
  assert.equal(attempts, 5);
  assert.equal(h.view.writable, false);
  assert.deepEqual(
    [...h.retryTimers.values()].map((t) => t.delay),
    [15000],
  );
  await h.view.retryInitialization();
  assert.equal(attempts, 6);
  assert.equal(h.view.writable, true);
  assert.equal(h.retryTimers.size, 0);
  assert.equal(h.view.retryInitialization, undefined);
  h.lifetime.abort();
  await owned;
});

test("a stalled cache read cannot delay a focused tab's writer request", async () => {
  const h = harness();
  h.context.readOnlyRefresh = () => new Promise(() => {});
  const waiting = h.acquire(null);
  await flush();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.events, ["other_tab", "requested"]);
  assert.equal(h.view.writable, false);
  h.lifetime.abort();
  await assert.rejects(waiting, { name: "AbortError" });
});
