import assert from "node:assert/strict";
import test from "node:test";
import { createChatHistoryController } from "../../src/lib/chat-history-controller.mjs";

const OWNER = "123e4567-e89b-42d3-a456-426614174000";
const EPOCH = "323e4567-e89b-42d3-a456-426614174000";
const DEVICE_ERROR = "chat_history_device_unavailable";

function chat(content = "hello") {
  return {
    id: "chat",
    title: "chat",
    mode: "instant",
    createdAt: 1,
    updatedAt: 2,
    messages: [{ id: "m", role: "user", content }],
  };
}

function harness(commitDevice) {
  let clock = Date.now();
  const statuses = [];
  const abort = new AbortController();
  const controller = createChatHistoryController({
    ownerId: OWNER,
    now: () => clock,
    signal: abort.signal,
    loadDevice: async () => null,
    commitDevice,
    getLegacy: () => ({ active: [], archived: [] }),
    transport: async ({ method }) => {
      if (method === "POST") throw Error("offline");
      return {
        ownerId: OWNER,
        epoch: EPOCH,
        reset: false,
        records: [],
        nextCursor: 0,
        currentVersion: 0,
        hasMore: false,
      };
    },
    status: (value) => statuses.push(value),
  });
  return {
    controller,
    statuses,
    advance() {
      clock += 4000;
    },
  };
}

test("transient local write recovers before reporting failure", async () => {
  let attempts = 0;
  const commitDevice = async (_previous, next) => {
    if (next.records.chat && ++attempts === 1) {
      throw Error(DEVICE_ERROR);
    }
  };
  const h = harness(commitDevice);
  await h.controller.initialize();
  h.controller.markDirty();
  const saved = await h.controller.write([chat()], false, true);
  assert.equal(saved, true);
  assert.equal(attempts, 2);
  assert.equal(h.controller.dirty, false);
  const reportedError = h.statuses.some((status) => status.phase === "device_error");
  assert.equal(reportedError, false);
  assert.equal(h.controller.getState().records.chat.local.id, "chat");
});

test("background recovery saves the failed autosave", async () => {
  let unavailable = false;
  const commitDevice = async (_previous, next) => {
    if (unavailable && next.records.chat) {
      throw Error(DEVICE_ERROR);
    }
  };
  const h = harness(commitDevice);
  await h.controller.initialize();
  h.controller.markDirty();
  unavailable = true;
  const saved = await h.controller.write([chat("unsaved draft")], false, true);
  assert.equal(saved, false);
  assert.equal(h.controller.dirty, true);
  assert.equal(h.statuses.at(-1).phase, "device_error");
  unavailable = false;
  h.advance();
  await h.controller.pump();
  assert.equal(h.controller.dirty, false);
  const local = h.controller.getState().records.chat.local;
  assert.equal(local.messages[0].content, "unsaved draft");
});

test("newer edits prevent replay of a stale autosave", async () => {
  let unavailable = false;
  const commitDevice = async (_previous, next) => {
    if (unavailable && next.records.chat) {
      throw Error(DEVICE_ERROR);
    }
  };
  const h = harness(commitDevice);
  await h.controller.initialize();
  h.controller.markDirty();
  unavailable = true;
  const saved = await h.controller.write([chat("old draft")], false, true);
  assert.equal(saved, false);
  h.controller.markDirty();
  unavailable = false;
  h.advance();
  await h.controller.pump();
  assert.equal(h.controller.getState().records.chat, undefined);
  assert.equal(h.controller.dirty, true);
  const savedNew = await h.controller.write([chat("new draft")], false, true);
  assert.equal(savedNew, true);
  const local = h.controller.getState().records.chat.local;
  assert.equal(local.messages[0].content, "new draft");
});

test("manual retry recovers an autosave after a native IndexedDB connection failure", async () => {
  let closed = false;
  const h = harness(async () => {
    if (closed) throw new DOMException("Connection closing", "InvalidStateError");
  });
  await h.controller.initialize();
  closed = true;
  h.controller.markDirty();
  assert.equal(await h.controller.write([chat("keep me")], false, true), false);
  assert.equal(h.statuses.at(-1).phase, "device_error");
  closed = false;
  await h.controller.retry();
  assert.equal(h.controller.dirty, false);
  assert.equal(h.controller.getState().records.chat.local.messages[0].content, "keep me");
  assert.ok(h.statuses.some((s) => s.deviceSaved && s.phase === "pending"));
});

test("startup acknowledges durable recovery only after a successful device commit", async () => {
  let blocked = true;
  const { controller, statuses } = harness(async () => {
    if (blocked) throw new DOMException("Interrupted", "InvalidStateError");
  });
  await assert.rejects(controller.initialize(), /Interrupted/);
  assert.equal(
    statuses.some((s) => s.deviceSaved),
    false,
  );
  assert.ok(!controller.getState());
  blocked = false;
  await controller.initialize();
  assert.equal(statuses.at(-1).deviceSaved, true);
});

test("failed initialization exposes only its stage and clears it on recovery", async () => {
  let fail = true;
  const { controller } = harness(async () => {
    if (fail) throw new Error("private draft");
  });
  await assert.rejects(controller.initialize(), /private draft/);
  assert.equal(controller.initializationStage, "write");
  fail = false;
  await controller.initialize();
  assert.equal(controller.initializationStage, null);
});
