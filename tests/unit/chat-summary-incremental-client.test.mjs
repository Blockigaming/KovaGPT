import assert from "node:assert/strict";
import test from "node:test";
import {
  createChatSummarySnapshot,
  createChatHistoryPayload,
  writeMemoryForPrincipal,
  fetchForPrincipal,
} from "../../src/lib/chat-summary-snapshot.mjs";
import { acceptChatSummary } from "../../src/lib/chat-summary-policy.server.mjs";
import { normalizeChatPayload } from "../../src/lib/chat-ingress.server.mjs";
const id = "11111111-1111-4111-8111-111111111111";
const chatId = "22222222-2222-4222-8222-222222222222";
const history = Array.from({ length: 1201 }, (_, index) => ({
  role: index % 2 ? "assistant" : "user",
  content: `Turn ${index}`,
}));
const session = { user: { id }, access_token: "owner-token" };
const dependencies = (descriptor) => ({
  getSession: async () => ({ data: { session } }),
  fetchImpl: async () => Response.json({ enabled: true, descriptor }),
});

test("a delayed foreground request refuses account retargeting and pins the original token", async () => {
  const calls = [];
  const fetchImpl = async (input, init) => {
    calls.push(init);
    return Response.json({ ok: true });
  };
  await assert.rejects(
    fetchForPrincipal(
      id,
      "/api/chat",
      { method: "POST", body: "private chat" },
      {
        getSession: async () => ({
          data: { session: { user: { id: chatId }, access_token: "other-token" } },
        }),
        fetchImpl,
      },
    ),
    (error) => error.name === "AbortError",
  );
  assert.equal(calls.length, 0);
  await fetchForPrincipal(
    id,
    "/api/chat",
    { method: "POST", body: "private chat" },
    { getSession: async () => ({ data: { session } }), fetchImpl },
  );
  assert.equal(calls[0].headers.get("authorization"), "Bearer owner-token");
  assert.equal(calls[0].credentials, "same-origin");
  assert.equal(calls[0].headers.get("x-kova-owner"), id);
  assert.equal(calls[0].mode, "same-origin");
  assert.equal(calls[0].redirect, "error");
});
function completed(snapshot) {
  return {
    id: chatId,
    completed_start: snapshot.start,
    completed_count: snapshot.count,
    completed_digest: snapshot.digest,
    completed_summary: "Earlier context",
    completed_at: "2026-09-05T00:00:00Z",
    requested_start: snapshot.start,
    requested_count: snapshot.count,
    requested_digest: snapshot.digest,
    status: "completed",
  };
}

test("short chats skip the memory descriptor lookup until a summary proof can fit", async () => {
  const options = {
    principal: id,
    chatId,
    memoryEnabled: true,
    getSession: async () => ({ data: { session } }),
  };
  let lookups = 0;
  const fetchImpl = async () => {
    lookups++;
    return Response.json({ enabled: false });
  };

  const shortHistory = history.slice(0, 17);
  const payload = await createChatHistoryPayload(shortHistory, 2, { ...options, fetchImpl });
  assert.deepEqual(payload, { messages: shortHistory, historyOffset: 0, memoryStartIndex: 2 });
  assert.equal(lookups, 0);

  await createChatHistoryPayload(history.slice(0, 18), 2, { ...options, fetchImpl });
  assert.equal(lookups, 1);
});

test("Voice skips only redundant descriptors and the server still verifies the exact history", async () => {
  for (const [length, start] of [
    [16, 0],
    [59, 3],
    [100, 2],
    [101, 1],
  ]) {
    const turns = history.slice(0, length);
    turns[length - 1] = { role: "user", content: "What did I ask?" };
    const row = completed(await createChatSummarySnapshot(turns, start));
    let sessions = 0;
    let lookups = 0;
    const options = {
      principal: id,
      chatId,
      memoryEnabled: true,
      voice: true,
      getSession: async () => {
        sessions++;
        return { data: { session } };
      },
      fetchImpl: async () => {
        lookups++;
        return Response.json({ enabled: true, descriptor: row });
      },
    };
    const build = async (messages) =>
      normalizeChatPayload(await createChatHistoryPayload(messages, start, options));
    const payload = await build(turns);
    assert.equal(lookups, length > 100 ? 1 : 0);
    if (length <= 100) assert.equal(sessions, 0);
    assert.equal(Boolean(payload.summaryProof), length > 100);
    assert.equal(payload.memoryStartIndex, start);
    assert.deepEqual(payload.messages, turns.slice(-100));
    const accept = (request) =>
      acceptChatSummary(row, { ...request, temporary: false, memoryEnabled: true });
    assert.ok(accept(payload));
    const edited = structuredClone(turns);
    edited[start].content = "Edited since the summary was created";
    assert.equal(accept(await build(edited)), null);
  }
});

test("a 1201-message archive catches up through bounded increments without truncating local history", async () => {
  const before = structuredClone(history);
  let descriptor = null;
  let turns = 0;
  for (let step = 0; step < 20; step++) {
    const next = await createChatSummarySnapshot(history, 0, descriptor);
    if (!next) break;
    assert.ok(next.messages.length <= 88);
    assert.equal(next.messages.length, next.count - (descriptor?.completed_count ?? 0));
    if (descriptor) {
      assert.equal(next.baseId, descriptor.id);
      assert.equal(next.baseDigest, descriptor.completed_digest);
    }
    turns += next.messages.length;
    descriptor = completed(next);
  }
  assert.equal(turns, 1189);
  assert.equal(descriptor.completed_count, 1189);
  assert.deepEqual(history, before);
  const payload = await createChatHistoryPayload(history, 0, {
    principal: id,
    chatId,
    memoryEnabled: true,
    ...dependencies(descriptor),
  });
  assert.equal(payload.messages.length, 100);
  assert.equal(payload.historyOffset, 1101);
  assert.equal(payload.messages.at(-1).content, "Turn 1200");
  assert.equal(normalizeChatPayload(payload).messages.length, 100);
  assert.ok(acceptChatSummary(descriptor, { ...payload, temporary: false, memoryEnabled: true }));
});

test("editing a prefix outside the transport window restarts incremental work and rejects its stale proof", async () => {
  const snapshot = await createChatSummarySnapshot(history);
  const descriptor = completed(snapshot);
  const edited = structuredClone(history);
  edited[0].content = "Changed after summarization";
  const next = await createChatSummarySnapshot(edited, 0, descriptor);
  assert.equal(next.baseCount, undefined);
  assert.equal(next.count, 88);
  assert.notEqual(next.digest, descriptor.completed_digest);
  const payload = await createChatHistoryPayload(edited, 0, {
    principal: id,
    chatId,
    memoryEnabled: true,
    ...dependencies(descriptor),
  });
  assert.equal(payload.summaryProof, undefined);
});

test("converted Temporary history stays excluded after the transport window advances", async () => {
  const snapshot = await createChatSummarySnapshot(history, 1000);
  assert.equal(snapshot.start, 1000);
  assert.equal(snapshot.messages[0].content, "Turn 1000");
  const payload = await createChatHistoryPayload(history, 1000, {
    temporary: true,
    principal: id,
    chatId,
    memoryEnabled: true,
    ...dependencies(completed(snapshot)),
  });
  assert.equal(payload.memoryStartIndex, 1000);
  assert.equal(payload.historyOffset, 1101);
  assert.equal(payload.summaryProof, undefined);
  assert.equal(normalizeChatPayload(payload).memoryStartIndex, 1000);
});

test("first and catch-up writes are context-only and unchanged terminal failures do not restart forever", async () => {
  const active = { id: chatId, messages: history, temporary: false, memoryStartIndex: 0 };
  const calls = [];
  const deps = {
    getSession: async () => ({ data: { session } }),
    fetchImpl: async (url, init) => {
      calls.push([url, init]);
      return init.method === "POST"
        ? Response.json({ ok: true })
        : Response.json({ enabled: true, descriptor: null });
    },
  };
  const result = await writeMemoryForPrincipal(active, id, deps);
  assert.equal(result.continue, true);
  const posted = JSON.parse(calls.find(([, init]) => init.method === "POST")[1].body);
  assert.equal(posted.contextOnly, true);
  assert.equal(posted.contextSummary.messages.length, 88);
  const failed = {
    ...completed(posted.contextSummary),
    status: "failed",
    completed_count: null,
    completed_start: null,
    completed_digest: null,
  };
  calls.length = 0;
  const terminal = await writeMemoryForPrincipal(active, id, {
    ...deps,
    fetchImpl: async (url, init) => {
      calls.push([url, init]);
      return Response.json({ enabled: true, descriptor: failed });
    },
  });
  assert.equal(terminal.continue, false);
  assert.equal(calls.length, 1);
});

for (const state of [
  { enabled: false, descriptor: null },
  { enabled: true, descriptor: null, short: true },
]) {
  test(`automatic memory does not POST without an enabled valid same-chat snapshot: ${JSON.stringify(state)}`, async () => {
    const calls = [];
    const result = await writeMemoryForPrincipal(
      { id: chatId, messages: state.short ? history.slice(0, 4) : history, temporary: false },
      id,
      {
        getSession: async () => ({ data: { session } }),
        fetchImpl: async (url, init) => {
          calls.push(init.method ?? "GET");
          return Response.json(state);
        },
      },
    );
    assert.equal(result.continue, false);
    assert.deepEqual(calls, ["GET"]);
  });
}

test("unchanged pending summaries retry without POSTing a cross-chat fallback", async () => {
  const snapshot = await createChatSummarySnapshot(history);
  const calls = [];
  const result = await writeMemoryForPrincipal(
    { id: chatId, messages: history, temporary: false },
    id,
    {
      getSession: async () => ({ data: { session } }),
      fetchImpl: async (url, init) => {
        calls.push(init.method ?? "GET");
        return Response.json({
          enabled: true,
          descriptor: {
            requested_start: snapshot.start,
            requested_digest: snapshot.digest,
            status: "pending",
          },
        });
      },
    },
  );
  assert.equal(result.continue, true);
  assert.deepEqual(calls, ["GET"]);
});

test("first-exchange conversation memory saves independently of the optional context-summary service", async () => {
  const calls = [];
  await writeMemoryForPrincipal(
    {
      id: chatId,
      temporary: false,
      messages: [
        { role: "user", content: "What is 17 × 23?" },
        { role: "assistant", content: "391." },
      ],
    },
    id,
    {
      getSession: async () => ({ data: { session } }),
      automaticMemory: true,
      contextSummaries: false,
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return Response.json({ saved: true });
      },
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/memory");
  assert.equal(calls[0].body.operation, "update_conversation_notes");
  assert.equal(calls[0].body.chatId, chatId);
});

test("a temporarily unresolved account is not acknowledged as a completed memory update", async () => {
  let posted = false;
  const result = await writeMemoryForPrincipal({ id: chatId, messages: history.slice(0, 2) }, id, {
    automaticMemory: true,
    contextSummaries: false,
    getSession: async () => ({ data: { session: null } }),
    fetchImpl: async () => {
      posted = true;
      return Response.json({ saved: true });
    },
  });
  assert.equal(posted, false);
  assert.notEqual(result.memoryUpdated, true);
});

test("memory progress follows the write receipt and never starts on temporary chats", async () => {
  for (const saved of [true, false]) {
    const events = [];
    const options = {
      ...dependencies(null),
      automaticMemory: true,
      contextSummaries: false,
      onNotes: (value) => events.push(value),
      fetchImpl: async () => Response.json({ saved }),
    };
    const chat = { id: chatId, messages: history.slice(0, 2) };
    await writeMemoryForPrincipal({ ...chat, temporary: true }, id, options);
    assert.deepEqual(events, []);
    await writeMemoryForPrincipal(chat, id, options);
    assert.deepEqual(events, ["running", saved ? "saved" : "unchanged"]);
  }
});
