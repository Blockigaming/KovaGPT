import assert from "node:assert/strict";
import test from "node:test";
import {
  createChatHistoryState,
  seedChatHistory,
  updateChatHistoryList,
  allowChatHistoryMigration,
  nextChatHistoryRequest,
  captureChatHistoryRequest,
  acknowledgeChatHistory,
  applyChatHistoryPage,
  resolveChatHistoryConflict,
  restoreChatHistoryState,
  chatHistoryHash,
} from "../../src/lib/chat-history-state.mjs";
import { normalizeResponseFollowups } from "../../src/lib/response-followups.mjs";
import { createChatHistoryController } from "../../src/lib/chat-history-controller.mjs";
import { normalizeChatHistory } from "../../src/lib/chat-history-policy.mjs";
const OWNER = "123e4567-e89b-42d3-a456-426614174000",
  OTHER = "223e4567-e89b-42d3-a456-426614174000",
  EPOCH = "323e4567-e89b-42d3-a456-426614174000";
const chat = (id = "chat", content = "hello") => ({
  id,
  title: id,
  mode: "instant",
  createdAt: 1,
  updatedAt: 2,
  messages: [{ id: "m", role: "user", content }],
});
const page = (records = [], options = {}) => ({
  ownerId: OWNER,
  epoch: EPOCH,
  reset: false,
  records,
  nextCursor: records.at(-1)?.sync_version ?? 0,
  currentVersion: records.at(-1)?.sync_version ?? 0,
  hasMore: false,
  ...options,
});
const row = (payload, revision = 1, sync_version = 1, mutation_id = crypto.randomUUID()) => ({
  id: payload?.id ?? "chat",
  payload,
  revision,
  sync_version,
  mutation_id,
  archived: false,
  deleted_at: payload ? null : new Date().toISOString(),
});
const loaded = async () => applyChatHistoryPage(createChatHistoryState(OWNER), page());
const defer = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

test("fresh devices pull every ordered owner row and advance a bounded cursor", async () => {
  let state = createChatHistoryState(OWNER);
  state = await applyChatHistoryPage(
    state,
    page([row(chat("one"))], { hasMore: true, currentVersion: 2 }),
  );
  assert.equal(state.complete, false);
  assert.equal(state.cursor, 1);
  state = await applyChatHistoryPage(state, page([row(chat("two"), 1, 2)]));
  assert.equal(state.complete, true);
  assert.equal(state.cursor, 2);
  assert.deepEqual(Object.keys(state.records), ["one", "two"]);
  await assert.rejects(
    applyChatHistoryPage(state, page([], { ownerId: OTHER, nextCursor: 2, currentVersion: 2 })),
    /invalid_response/,
  );
  await assert.rejects(
    applyChatHistoryPage(state, page([row(chat("one"), 1, 1)])),
    /invalid_response/,
  );
});
test("legacy migration requires an explicit choice and Temporary chats have no outbox", async () => {
  let state = await seedChatHistory(
    await loaded(),
    [chat(), { ...chat("secret"), temporary: true }],
    [],
  );
  assert.equal(nextChatHistoryRequest(state), null);
  assert.deepEqual(Object.keys(state.records), ["chat"]);
  state = allowChatHistoryMigration(state);
  assert.equal(nextChatHistoryRequest(state).id, "chat");
  state = await updateChatHistoryList(
    state,
    [chat(), { ...chat("secret"), temporary: true }],
    false,
  );
  assert.equal(state.records.secret, undefined);
  assert.throws(() => normalizeChatHistory({ ...chat(), temporary: true }, OWNER), /invalid/);
});
test("legacy Pro history is accepted and normalized to Max", () => {
  assert.equal(normalizeChatHistory({ ...chat(), mode: "pro" }, OWNER).mode, "max");
});
test("Library generations remain attached across durable history without forcing them onto legacy references", () => {
  const attachment = {
    kind: "library_file",
    name: "inventory.csv",
    libraryItemId: OTHER,
    libraryContentGeneration: EPOCH,
  };
  const value = { ...chat(), messages: [{ ...chat().messages[0], attachments: [attachment] }] };
  assert.deepEqual(normalizeChatHistory(value, OWNER).messages[0].attachments[0], attachment);
  const legacy = { ...attachment };
  delete legacy.libraryContentGeneration;
  assert.deepEqual(
    normalizeChatHistory(
      { ...value, messages: [{ ...value.messages[0], attachments: [legacy] }] },
      OWNER,
    ).messages[0].attachments[0],
    legacy,
  );
  assert.throws(
    () =>
      normalizeChatHistory(
        {
          ...value,
          messages: [
            {
              ...value.messages[0],
              attachments: [{ ...attachment, libraryContentGeneration: "invalid" }],
            },
          ],
        },
        OWNER,
      ),
    /chat_history_invalid/,
  );
});
test("history carries only bounded assistant voice receipts; speech must still verify their signature", () => {
  const receipt = `${"a".repeat(64)}.${"b".repeat(43)}`;
  const response = { id: "reply", role: "assistant", content: "hello", voiceModelReceipt: receipt };
  const value = { ...chat(), messages: [chat().messages[0], response] };
  assert.equal(normalizeChatHistory(value, OWNER).messages[1].voiceModelReceipt, receipt);
  for (const invalid of ["", "not-a-receipt", `${"a".repeat(1801)}.${"b".repeat(43)}`])
    assert.throws(
      () =>
        normalizeChatHistory(
          { ...value, messages: [value.messages[0], { ...response, voiceModelReceipt: invalid }] },
          OWNER,
        ),
      /invalid/,
    );
  assert.throws(
    () =>
      normalizeChatHistory(
        { ...chat(), messages: [{ ...chat().messages[0], voiceModelReceipt: receipt }] },
        OWNER,
      ),
    /invalid/,
  );
});
test("durable history preserves only the exact workflow skill selection tuple", () => {
  const skill = {
    installationId: "423e4567-e89b-42d3-a456-426614174000",
    versionId: "523e4567-e89b-42d3-a456-426614174000",
    name: "  Editorial review  ",
  };
  assert.deepEqual(normalizeChatHistory({ ...chat(), skill }, OWNER).skill, {
    ...skill,
    name: "Editorial review",
  });
  assert.throws(
    () => normalizeChatHistory({ ...chat(), skill: { ...skill, instructions: "Injected" } }, OWNER),
    /invalid/,
  );
});
test("durable history validates and preserves assistant retry states", () => {
  const stopped = normalizeChatHistory(
    {
      ...chat(),
      messages: [
        { id: "prompt", role: "user", content: "Help" },
        {
          id: "response",
          role: "assistant",
          content: "",
          generationStatus: "stopped",
          requestedTool: "image",
        },
      ],
    },
    OWNER,
  );
  assert.equal(stopped.messages[1].generationStatus, "stopped");
  assert.equal(stopped.messages[1].requestedTool, "image");
  const failed = normalizeChatHistory(
    {
      ...chat(),
      messages: [
        { id: "prompt", role: "user", content: "Help" },
        {
          id: "response",
          role: "assistant",
          content: "The request failed. Retry.",
          generationStatus: "failed",
        },
      ],
    },
    OWNER,
  );
  assert.equal(failed.messages[1].generationStatus, "failed");
  assert.throws(
    () =>
      normalizeChatHistory(
        {
          ...chat(),
          messages: [{ id: "prompt", role: "user", content: "Help", generationStatus: "stopped" }],
        },
        OWNER,
      ),
    /invalid/,
  );
  assert.throws(
    () =>
      normalizeChatHistory(
        {
          ...chat(),
          messages: [{ id: "prompt", role: "user", content: "Help", requestedTool: "image" }],
        },
        OWNER,
      ),
    /invalid/,
  );
  assert.throws(
    () =>
      normalizeChatHistory(
        {
          ...chat(),
          messages: [
            {
              id: "response",
              role: "assistant",
              content: "Expanded URL",
              sources: [
                {
                  id: "expanded",
                  title: "Expanded URL",
                  url: `https://example.com/${"é".repeat(400)}`,
                  domain: "example.com",
                },
              ],
            },
          ],
        },
        OWNER,
      ),
    /invalid/,
  );
});

test("durable history drops the retired Deep Research tool without rejecting the chat", () => {
  const normalized = normalizeChatHistory(
    {
      ...chat(),
      messages: [
        {
          id: "legacy-research-response",
          role: "assistant",
          content: "Saved result",
          requestedTool: "deep_research",
        },
      ],
    },
    OWNER,
  );
  assert.equal(normalized.messages[0].requestedTool, undefined);
});
test("durable history preserves bounded safe web sources only on assistant responses", () => {
  const normalized = normalizeChatHistory(
    {
      ...chat(),
      messages: [
        {
          id: "response",
          role: "assistant",
          content: "A sourced answer.",
          sources: [
            {
              id: "source-one",
              title: "Example\u0000 report",
              url: "https://reader:secret@example.com/report#private-section",
              domain: "spoofed.invalid",
              snippet: "A short\n supporting summary.",
              publishedAt: "2026-09-10",
            },
          ],
        },
      ],
    },
    OWNER,
  );
  assert.deepEqual(normalized.messages[0].sources, [
    {
      id: "source-one",
      title: "Example  report",
      url: "https://example.com/report",
      domain: "example.com",
      snippet: "A short  supporting summary.",
      publishedAt: "2026-09-10",
    },
  ]);
  assert.throws(
    () =>
      normalizeChatHistory(
        {
          ...chat(),
          messages: [
            {
              id: "prompt",
              role: "user",
              content: "Untrusted",
              sources: [{ id: "bad", title: "Bad", url: "javascript:alert(1)", domain: "bad" }],
            },
          ],
        },
        OWNER,
      ),
    /invalid/,
  );
});
test("an ambiguous save retries the exact captured payload while a newer local edit survives its receipt", async () => {
  let state = await updateChatHistoryList(await loaded(), [chat()], false);
  const request = nextChatHistoryRequest(state);
  state = captureChatHistoryRequest(state, request);
  state = await updateChatHistoryList(state, [chat("chat", "newer draft")], false);
  assert.deepEqual(nextChatHistoryRequest(state), request);
  state = acknowledgeChatHistory(state, request, {
    id: "chat",
    mutationId: request.mutationId,
    revision: 1,
    syncVersion: 1,
  });
  assert.equal(state.records.chat.local.messages[0].content, "newer draft");
  assert.equal(state.records.chat.dirty, true);
  assert.equal(nextChatHistoryRequest(state).expectedRevision, 1);
});
test("another device creates an explicit conflict; keeping uses its current revision and cloud choice preserves its body", async () => {
  let state = await applyChatHistoryPage(await loaded(), page([row(chat())]));
  state = await updateChatHistoryList(state, [chat("chat", "my draft")], false);
  state = await applyChatHistoryPage(state, page([row(chat("chat", "other device"), 2, 2)]));
  assert.equal(nextChatHistoryRequest(state), null);
  assert.equal(state.records.chat.conflict.remote.messages[0].content, "other device");
  const kept = await resolveChatHistoryConflict(state, "chat", "keep");
  assert.equal(nextChatHistoryRequest(kept).expectedRevision, 2);
  const cloud = await resolveChatHistoryConflict(state, "chat", "cloud");
  assert.equal(cloud.records.chat.local.messages[0].content, "other device");
  assert.equal(cloud.records.chat.dirty, false);
});
test("expired deletion journals cannot silently resurrect an old chat identity", async () => {
  let state = await updateChatHistoryList(await loaded(), [chat()], false);
  state = await applyChatHistoryPage(state, page([], { epoch: crypto.randomUUID(), reset: true }));
  assert.equal(state.records.chat.conflict.epochChanged, true);
  assert.equal(nextChatHistoryRequest(state), null);
  const kept = await resolveChatHistoryConflict(state, "chat", "keep");
  assert.equal(kept.records.chat.local, null);
  const request = nextChatHistoryRequest(kept);
  assert.notEqual(request.id, "chat");
  assert.equal(request.expectedRevision, 0);
  assert.match(request.payload.title, /recovered/);
});
test("archive, restore and delete use one canonical identity without intermediate accidental removal", async () => {
  let state = await updateChatHistoryList(await loaded(), [chat()], false);
  state = await updateChatHistoryList(state, [chat()], true);
  state = await updateChatHistoryList(state, [], false);
  assert.ok(state.records.chat.local);
  assert.equal(state.records.chat.archived, true);
  state = await updateChatHistoryList(state, [chat()], false);
  state = await updateChatHistoryList(state, [], true);
  assert.ok(state.records.chat.local);
  assert.equal(state.records.chat.archived, false);
  state = await updateChatHistoryList(state, [], false);
  assert.equal(nextChatHistoryRequest(state).payload, null);
});
test("durable reload rejects foreign owner, altered body hashes and Temporary snapshots", async () => {
  const state = await updateChatHistoryList(await loaded(), [chat()], false);
  assert.equal(
    (await restoreChatHistoryState(structuredClone(state), OWNER)).records.chat.local.id,
    "chat",
  );
  await assert.rejects(restoreChatHistoryState(state, OTHER), /unavailable/);
  const changed = structuredClone(state);
  changed.records.chat.local.messages[0].content = "tampered";
  await assert.rejects(restoreChatHistoryState(changed, OWNER), /unavailable/);
  const temporary = structuredClone(state);
  temporary.records.chat.local.temporary = true;
  await assert.rejects(restoreChatHistoryState(temporary, OWNER), /invalid/);
});
function controllerHarness(transport, commitDevice = async () => {}) {
  let clock = Date.now();
  const abort = new AbortController(),
    changes = [],
    statuses = [];
  const controller = createChatHistoryController({
    ownerId: OWNER,
    now: () => clock,
    signal: abort.signal,
    loadDevice: async () => null,
    commitDevice,
    getLegacy: () => ({ active: [], archived: [] }),
    transport,
    changed: (value) => changes.push(value),
    status: (value) => statuses.push(value),
  });
  return {
    controller,
    abort,
    changes,
    statuses,
    advance: (ms = 61000) => {
      clock += ms;
    },
  };
}
test("local editor dirtiness aborts a pending cloud commit before it can replace the draft", async () => {
  const begun = defer();
  let abortObserved = false;
  const h = controllerHarness(
    async () => page([row(chat("remote"))]),
    async (previous, next, { signal }) => {
      if (!previous) return;
      begun.resolve();
      await new Promise((resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => {
            abortObserved = true;
            reject(new Error("aborted"));
          },
          { once: true },
        ),
      );
    },
  );
  await h.controller.initialize();
  const pumping = h.controller.pump();
  await begun.promise;
  h.controller.markDirty();
  await pumping;
  assert.equal(abortObserved, true);
  assert.equal(h.controller.getState().records.remote, undefined);
  assert.equal(h.controller.dirty, true);
});
test("a late owner A cloud result cannot render after principal lifetime ends", async () => {
  const response = defer();
  const h = controllerHarness(() => response.promise);
  await h.controller.initialize();
  const count = h.changes.length;
  const pumping = h.controller.pump();
  h.abort.abort();
  response.resolve(page([row(chat("private-A"))]));
  await pumping;
  assert.equal(h.changes.length, count);
  assert.equal(h.controller.getState().records["private-A"], undefined);
});
test("failed durable request capture sends no cloud write and preserves the unsaved draft", async () => {
  let fail = false,
    writes = 0;
  const h = controllerHarness(
    async ({ method }) => {
      if (method === "POST") writes++;
      return page();
    },
    async (previous, next) => {
      if (fail && Object.values(next.records).some((r) => r.request)) throw Error("disk full");
    },
  );
  await h.controller.initialize();
  await h.controller.pump();
  h.controller.markDirty();
  assert.equal(await h.controller.write([chat()], false), true);
  fail = true;
  await h.controller.pump();
  assert.equal(writes, 0);
  assert.equal(h.controller.getState().records.chat.local.id, "chat");
});
test("lost accepted response is reconciled by mutation identity without a duplicate write", async () => {
  let accepted = null,
    writes = 0;
  const h = controllerHarness(async ({ method, body, cursor }) => {
    if (method === "POST") {
      writes++;
      accepted = body;
      throw Error("connection lost");
    }
    return accepted && cursor === 0
      ? page([row(accepted.payload, 1, 1, accepted.mutationId)])
      : page([], { nextCursor: cursor, currentVersion: accepted ? 1 : 0 });
  });
  await h.controller.initialize();
  await h.controller.pump();
  h.controller.markDirty();
  await h.controller.write([chat()], false);
  await h.controller.pump();
  assert.ok(h.controller.retryDelay > 0);
  h.advance();
  await h.controller.pump();
  assert.equal(writes, 1);
  assert.equal(h.controller.getState().records.chat.dirty, false);
  assert.equal(h.controller.getState().cursor, 1);
});

test("a definitive storage failure stays blocked after a healthy pull and exposes retry state", async () => {
  const h = controllerHarness(async ({ method, cursor }) => {
    if (method === "POST")
      throw Object.assign(Error("chat_history_storage_limit"), { status: 413 });
    return page([], { nextCursor: cursor, currentVersion: 0 });
  });
  await h.controller.initialize();
  await h.controller.pump();
  h.controller.markDirty();
  await h.controller.write([chat()], false);
  await h.controller.pump();
  await h.controller.pump();
  assert.equal(h.statuses.at(-1).phase, "blocked");
  assert.equal(h.statuses.at(-1).pending, 1);
  assert.equal(h.controller.getState().records.chat.failure, "chat_history_storage_limit");
});
test("reset-scan conflicts cannot discard a draft before the later authoritative row is read", async () => {
  const saved = await updateChatHistoryList(await loaded(), [chat("last", "device draft")], false),
    newEpoch = crypto.randomUUID();
  let count = 0;
  const h = controllerHarness(async () => {
    count++;
    return page([row(chat(`first-${count}`), 1, count)], {
      epoch: newEpoch,
      currentVersion: 20,
      hasMore: true,
      reset: count === 1,
    });
  });
  const c = createChatHistoryController({
    ownerId: OWNER,
    signal: h.abort.signal,
    loadDevice: async () => saved,
    commitDevice: async () => {},
    getLegacy: () => ({ active: [], archived: [] }),
    transport: async ({ cursor }) =>
      page([row(chat(`first-${cursor}`), 1, cursor + 1)], {
        epoch: newEpoch,
        currentVersion: 20,
        hasMore: true,
      }),
    changed: () => {},
    status: (value) => h.statuses.push(value),
  });
  await c.initialize();
  await c.pump();
  assert.equal(c.getState().complete, false);
  assert.deepEqual(h.statuses.at(-1).conflicts, []);
  await assert.rejects(c.resolve("last", "cloud"), /unsaved/);
  assert.equal(c.getState().records.last.local.messages[0].content, "device draft");
});
test("delayed archive followed by an already-captured autosave cannot unarchive and then delete the chat", async () => {
  const begun = defer(),
    release = defer();
  let hold = false;
  const h = controllerHarness(
    async () => page(),
    async (previous, next) => {
      if (hold && next.records.chat?.archived) {
        hold = false;
        begun.resolve();
        await release.promise;
      }
    },
  );
  await h.controller.initialize();
  await h.controller.pump();
  await h.controller.write([chat()], false);
  hold = true;
  const archiving = h.controller.write([chat()], true);
  await begun.promise;
  const oldAutosave = h.controller.write([chat()], false, true);
  release.resolve();
  await archiving;
  await oldAutosave;
  await h.controller.write([], false, true);
  assert.ok(h.controller.getState().records.chat.local);
  assert.equal(h.controller.getState().records.chat.archived, true);
});

test("rate-limit responses respect Retry-After without discarding pending changes", async () => {
  let calls = 0;
  const h = controllerHarness(async () => {
    calls++;
    throw Object.assign(new Error("chat_history_rate_limited"), { status: 429, retryAfter: 60 });
  });
  await h.controller.initialize();
  await h.controller.pump();
  await h.controller.pump();
  assert.equal(calls, 1);
  assert.equal(h.controller.retryDelay, 60000);
  assert.equal(h.statuses.at(-1).phase, "rate_limited");
  h.advance(60001);
  await h.controller.pump();
  assert.equal(calls, 2);
});

test("confirmed permanent deletion rebases over concurrent cloud edits without restoring content", async () => {
  let state = await applyChatHistoryPage(await loaded(), page([row(chat())]));
  state = await updateChatHistoryList(state, [], false);
  state = await applyChatHistoryPage(state, page([row(chat("chat", "new cloud edit"), 2, 2)]));
  assert.equal(state.records.chat.local, null);
  assert.equal(state.records.chat.conflict, null);
  assert.equal(nextChatHistoryRequest(state).payload, null);
  assert.equal(nextChatHistoryRequest(state).expectedRevision, 2);
});

test("large initial history pulls stay below the deployed per-minute read allowance", async () => {
  let reads = 0;
  const h = controllerHarness(async () => {
    reads++;
    return page([row(chat(`chat-${reads}`), 1, reads)], {
      hasMore: reads < 100,
      currentVersion: 100,
    });
  });
  await h.controller.initialize();
  await h.controller.pump();
  assert.equal(reads, 12);
  assert.equal(h.controller.retryDelay, 8000);
  for (let i = 0; i < 7; i++) {
    h.advance(7999);
    await h.controller.pump();
    assert.equal(reads, (i + 1) * 12);
    h.advance(1);
    await h.controller.pump();
  }
  assert.equal(reads, 96);
  assert.equal(h.controller.getState().cursor, 96);
  h.advance(8000);
  await h.controller.pump();
  assert.equal(reads, 100);
  assert.equal(h.controller.getState().complete, true);
  assert.equal(h.statuses.at(-1).phase, "saved");
});

test("chats saved with three follow-ups before the two-suggestion limit still restore", async () => {
  const followups = ["Show an example", "Compare the options", "Explain the risks"];
  // Exactly what earlier clients wrote to the device: the payload and its hash
  // both include the third suggestion.
  const payload = {
    ...chat(),
    messages: [{ id: "m", role: "assistant", content: "answer", followups }],
  };
  const localHash = await chatHistoryHash(payload);
  const stored = {
    ...createChatHistoryState(OWNER),
    epoch: EPOCH,
    cursor: 1,
    records: {
      chat: {
        id: "chat",
        revision: 1,
        serverHash: localHash,
        local: payload,
        archived: false,
        localHash,
        dirty: false,
        migration: false,
        request: null,
        conflict: null,
      },
    },
  };
  const restored = await restoreChatHistoryState(stored, OWNER);
  assert.deepEqual(restored.records.chat.local.messages[0].followups, followups);
  assert.equal(restored.records.chat.localHash, localHash);
  // Screens and newly completed replies still offer only two.
  assert.deepEqual(normalizeResponseFollowups(followups), followups.slice(0, 2));
});

test("verified legacy mode migrates once and an edited local draft still fails closed", async () => {
  const state = await updateChatHistoryList(await loaded(), [chat()], false);
  const r = state.records.chat;
  r.local.mode = "pro";
  r.localHash = await chatHistoryHash(r.local);
  const restored = await restoreChatHistoryState(state, OWNER);
  assert.equal(restored.records.chat.local.mode, "max");
  assert.equal(restored.records.chat.dirty, true);
  await restoreChatHistoryState(restored, OWNER);
  r.local.title = "changed";
  await assert.rejects(restoreChatHistoryState(state, OWNER), /unavailable/);
});

async function pendingLegacySave() {
  const base = await applyChatHistoryPage(await loaded(), page([row(chat(), 3)]));
  const state = await updateChatHistoryList(base, [chat("chat", "pending")], false);
  const r = state.records.chat;
  r.local.mode = "pro";
  r.localHash = await chatHistoryHash(r.local);
  return captureChatHistoryRequest(state, nextChatHistoryRequest(state));
}

test("a pending legacy save migrates once and retries with the original mutation and revision", async () => {
  const stored = await pendingLegacySave();
  const original = stored.records.chat.request;
  const restored = await restoreChatHistoryState(stored, OWNER);
  const reloaded = await restoreChatHistoryState(structuredClone(restored), OWNER);
  const ready = await applyChatHistoryPage(
    reloaded,
    page([], { nextCursor: 1, currentVersion: 1 }),
  );
  const retry = nextChatHistoryRequest(ready);
  assert.equal(original.payload.mode, "pro");
  assert.equal(ready.records.chat.local.mode, "max");
  assert.deepEqual(retry, {
    ...original,
    payload: { ...original.payload, mode: "max" },
    hash: await chatHistoryHash(ready.records.chat.local),
  });
  assert.equal(retry.expectedRevision, 3);
  const saved = await applyChatHistoryPage(
    ready,
    page([row(original.payload, 4, 2, retry.mutationId)]),
  );
  assert.equal(saved.records.chat.dirty, false);
  assert.equal(nextChatHistoryRequest(saved), null);
});

test("recovering an older pending save cannot replace a more recent edit", async () => {
  const stored = await updateChatHistoryList(
    await pendingLegacySave(),
    [chat("chat", "newer")],
    false,
  );
  const restored = await restoreChatHistoryState(stored, OWNER);
  const request = restored.records.chat.request;
  assert.equal(request.payload.messages[0].content, "pending");
  assert.equal(request.hash, await chatHistoryHash(request.payload));
  const saved = await applyChatHistoryPage(
    restored,
    page([row(request.payload, 4, 2, request.mutationId)]),
  );
  assert.equal(saved.records.chat.dirty, true);
  const next = nextChatHistoryRequest(saved);
  assert.equal(next.expectedRevision, 4);
  assert.equal(next.payload.messages[0].content, "newer");
  assert.notEqual(next.mutationId, request.mutationId);
});

test("a changed pending payload or archive flag is rejected even with an intact local draft", async () => {
  const stored = await pendingLegacySave();
  for (const change of [{ title: "edited" }, { id: "other" }]) {
    const request = stored.records.chat.request;
    const changed = { ...request, payload: { ...request.payload, ...change } };
    if (change.id) changed.hash = await chatHistoryHash(changed.payload);
    await assert.rejects(
      restoreChatHistoryState(captureChatHistoryRequest(stored, changed), OWNER),
      /unavailable/,
    );
  }
  stored.records.chat.request.archived = true;
  await assert.rejects(restoreChatHistoryState(stored, OWNER), /unavailable/);
});

test("restore repairs only confirmed cloud rows and keeps a pending local edit intact", async () => {
  const base = await applyChatHistoryPage(await loaded(), page([row(chat())]));
  const stored = await updateChatHistoryList(base, [chat(), chat("draft", "private draft")], false);
  stored.records.chat.local.title = "corrupted";
  let committed;
  const controller = (remote) =>
    createChatHistoryController({
      ownerId: OWNER,
      signal: new AbortController().signal,
      loadDevice: async () => structuredClone(stored),
      transport: async ({ method }) => {
        assert.equal(method, "GET");
        return remote;
      },
      commitDevice: async (_, value) => {
        committed = value;
      },
    });
  await assert.rejects(controller(page()).initialize());
  await assert.rejects(controller(page([row(chat())], { ownerId: OTHER })).initialize());
  assert.equal(committed, undefined);
  await controller(page([row(chat())])).initialize();
  assert.equal(committed.records.chat.local.title, "chat");
  assert.deepEqual(committed.records.draft, stored.records.draft);
  committed = undefined;
  stored.records.draft.local.title = "unverified";
  await assert.rejects(controller(page([row(chat())])).initialize());
  assert.equal(committed, undefined);
});

test(
  "browser opens the durable writer during a stalled repair without exposing or replacing damage",
  { timeout: 5000 },
  async () => {
    const stored = await applyChatHistoryPage(await loaded(), page([row(chat())]));
    stored.records.chat.local.title = "damaged";
    const disk = structuredClone(stored);
    const pending = defer();
    const requests = [];
    const writer = createChatHistoryController({
      ownerId: OWNER,
      backgroundRepair: true,
      signal: new AbortController().signal,
      loadDevice: async () => structuredClone(disk),
      commitDevice: async (previous, next) => {
        Object.assign(disk.records, structuredClone(next.records));
        for (const id of Object.keys(previous?.records ?? {}))
          if (!next.records[id]) delete disk.records[id];
      },
      transport: async (request) => {
        requests.push(request);
        if (request.method === "POST") {
          const { id, mutationId } = request.body;
          return { id, mutationId, revision: 1, syncVersion: 2 };
        }
        return pending.promise;
      },
    });
    const init = writer.initialize();

    await init;
    assert.equal(requests.length, 0);
    assert.equal(writer.getState().records.chat, undefined);
    const sync = writer.pump();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(requests[0].cursor, 0);
    assert.equal(await writer.write([chat("voice")], false), true);
    assert.equal(disk.records.voice.dirty, true);
    assert.equal(disk.records.chat.local.title, "damaged");
    assert.equal(await writer.write([chat("voice"), chat()], false), false);
    pending.resolve(page([row(chat())]));
    await sync;
    assert.equal(disk.records.chat.local.title, "chat");
    assert.equal(disk.records.voice.local.id, "voice");
    assert.equal(disk.records.voice.dirty, false);
    assert.deepEqual(
      requests.map((r) => r.method),
      ["GET", "POST"],
    );
  },
);
