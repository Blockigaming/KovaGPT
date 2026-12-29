import test from "node:test";
import assert from "node:assert/strict";
import { createChatHistoryController } from "../../src/lib/chat-history-controller.mjs";
import {
  createChatHistoryState,
  applyChatHistoryPage,
  restoreChatHistoryState,
  updateChatHistoryList,
} from "../../src/lib/chat-history-state.mjs";

const ownerId = crypto.randomUUID(),
  epoch = crypto.randomUUID();
const chat = (id) => ({
  id,
  title: id,
  mode: "instant",
  createdAt: 1,
  updatedAt: 2,
  messages: [{ id: "m", role: "user", content: "saved" }],
});
const page = {
  ownerId,
  epoch,
  hasMore: false,
  nextCursor: 1,
  currentVersion: 1,
  records: [
    {
      id: "a",
      payload: chat("a"),
      revision: 1,
      mutation_id: crypto.randomUUID(),
      sync_version: 1,
      deleted_at: null,
      archived: false,
    },
  ],
};
async function fixture(response = page) {
  let disk = await applyChatHistoryPage(createChatHistoryState(ownerId), page);
  disk.records.a.local.title = "damaged";
  const saved = [],
    calls = [];
  const writer = createChatHistoryController({
    ownerId,
    backgroundRepair: true,
    signal: new AbortController().signal,
    loadDevice: async () => structuredClone(disk),
    commitDevice: async (prev, next) => {
      saved.push(structuredClone(next));
      const records = { ...disk.records, ...structuredClone(next.records) };
      for (const id of Object.keys(prev?.records ?? {})) if (!next.records[id]) delete records[id];
      disk = { ...next, records };
    },
    transport: async (request) => {
      calls.push(request);
      return response;
    },
  });
  return { writer, saved, calls, disk, read: () => disk };
}
test("a damaged synced copy is not rendered or deleted before a verified cloud read", async () => {
  const h = await fixture();
  await assert.rejects(restoreChatHistoryState(h.disk, ownerId));
  await h.writer.initialize();
  assert.equal(h.writer.getState().records.a, undefined);
  assert.equal(h.read().records.a.local.title, "damaged");
  assert.equal(h.writer.getState().complete, false);
  await h.writer.pump();
  assert.deepEqual(
    h.calls.map((x) => [x.method, x.cursor]),
    [["GET", 0]],
  );
  assert.equal((await restoreChatHistoryState(h.read(), ownerId)).records.a.local.title, "a");
  assert.equal(await h.writer.write([chat("a"), chat("b")], false), true);
  assert.equal(
    (await restoreChatHistoryState(h.read(), ownerId)).records.b.local.messages[0].content,
    "saved",
  );
});
test("rebuilding a synced copy preserves an unrelated unsent draft", async () => {
  const h = await fixture();
  const state = await updateChatHistoryList(
    createChatHistoryState(ownerId),
    [chat("draft")],
    false,
  );
  h.disk.records.draft = state.records.draft;
  await h.writer.initialize();
  assert.deepEqual(h.writer.getState().records.draft.local, chat("draft"));
  assert.equal(h.read().records.draft.dirty, true);
});
for (const patch of [
  { dirty: true },
  { migration: true },
  { request: {} },
  { conflict: {} },
  { failure: "blocked" },
  { revision: 0 },
  { serverHash: null },
  { localHash: "0".repeat(64) },
]) {
  test("never discard a suspect or pending copy: " + Object.keys(patch)[0], async () => {
    const h = await fixture();
    Object.assign(h.disk.records.a, patch);
    await assert.rejects(h.writer.initialize());
    assert.equal(h.saved.length, 0);
    assert.equal(h.calls.length, 0);
  });
}
test("never recover an unrelated owner's cache", async () => {
  const h = await fixture();
  h.disk.ownerId = crypto.randomUUID();
  await assert.rejects(h.writer.initialize());
  assert.equal(h.saved.length, 0);
});
test("a foreign account response cannot replace a damaged copy", async () => {
  const h = await fixture({ ...page, ownerId: crypto.randomUUID() });
  await h.writer.initialize();
  await h.writer.pump();
  assert.equal(h.writer.getState().complete, false);
  assert.equal(h.writer.getState().records.a, undefined);
  assert.equal(h.read().records.a.local.title, "damaged");
  assert.deepEqual(
    h.calls.map((c) => c.method),
    ["GET"],
  );
});
test("a discontinued field in a clean cached chat is recovered from the account", async () => {
  const h = await fixture();
  h.disk.records.a.local.mode = "unknown";
  await h.writer.initialize();
  await h.writer.pump();
  assert.equal((await restoreChatHistoryState(h.read(), ownerId)).records.a.local.mode, "instant");
});
test("a healthy saved copy keeps its original cursor", async () => {
  const h = await fixture();
  h.disk.records.a.local.title = "a";
  await h.writer.initialize();
  assert.equal(h.writer.getState().cursor, 1);
  assert.equal(h.writer.getState().records.a.local.title, "a");
  assert.deepEqual(h.calls, []);
});

test("interrupted recovery restarts from zero without publishing or uploading a stale row", async () => {
  const h = await fixture();
  const original = structuredClone(h.disk.records.a);
  await h.writer.initialize();
  const calls = [];
  const restarted = createChatHistoryController({
    ownerId,
    backgroundRepair: true,
    signal: new AbortController().signal,
    loadDevice: async () => structuredClone(h.read()),
    commitDevice: async () => {},
    transport: async ({ method, cursor }) => {
      calls.push([method, cursor]);
      throw new Error("offline");
    },
  });
  await restarted.initialize();
  await restarted.pump();
  assert.deepEqual(calls, [["GET", 0]]);
  assert.equal(restarted.getState().complete, false);
  assert.equal(restarted.getState().records.a, undefined);
  assert.deepEqual(h.read().records.a, original);
});

test("missing cloud epoch or mismatched chat identity blocks repair without a write", async () => {
  for (const invalid of ["epoch", "id"]) {
    const h = await fixture();
    if (invalid === "epoch") h.disk.epoch = null;
    else h.disk.records.a.local.id = "other";
    await assert.rejects(h.writer.initialize(), /chat_history_device_unavailable/);
    assert.deepEqual(h.saved, []);
    assert.deepEqual(h.calls, []);
  }
});

test("a rejected replay preserves both the suspect row and pending draft without uploading", async () => {
  const h = await fixture({ ...page, ownerId: crypto.randomUUID() });
  const dirty = await updateChatHistoryList(
    createChatHistoryState(ownerId),
    [chat("draft")],
    false,
  );
  h.disk.records.draft = dirty.records.draft;
  const original = structuredClone(h.disk.records);
  await h.writer.initialize();
  await h.writer.pump();
  assert.deepEqual(
    h.calls.map((call) => [call.method, call.cursor]),
    [["GET", 0]],
  );
  assert.equal(h.writer.getState().complete, false);
  assert.deepEqual(h.read().records, original);
});

for (const [name, response] of [
  ["a stale cloud revision", page],
  ["a different epoch", { ...page, epoch: crypto.randomUUID() }],
  ["a missing row", { ...page, records: [], nextCursor: 0, currentVersion: 0 }],
]) {
  test("repair does not replace a newer device snapshot with " + name, async () => {
    const h = await fixture(response);
    h.disk.records.a.revision = 2;
    const original = structuredClone(h.disk.records.a);
    await h.writer.initialize();
    await h.writer.pump();
    assert.equal(h.writer.getState().complete, false);
    assert.equal(h.writer.getState().records.a, undefined);
    assert.deepEqual(h.read().records.a, original);
    assert.deepEqual(
      h.calls.map((req) => req.method),
      ["GET"],
    );
  });
}
