import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agentName,
  blanks,
  fill,
  filterTags,
  moveFolder,
  prune,
  validAgent,
} from "../../src/components/workspace/model.ts";
import { normalizeChatPayload } from "../../src/lib/chat-ingress.server.mjs";
import {
  createChatHistoryPayload,
  fetchForPrincipal,
} from "../../src/lib/chat-summary-snapshot.mjs";
test("compound tag filters honor precedence, parentheses and invalid input", () => {
  const match = filterTags("tag:Python AND NOT (tag:draft OR tag:archived)");
  assert.ok(match([{ name: "python" }]));
  assert.equal(match([{ name: "python" }, { name: "draft" }]), false);
  assert.ok(filterTags("tag:urgent OR tag:python AND tag:project")([{ name: "urgent" }]));
  for (const query of ["NOT", "tag:x AND", "(tag:x", "a b", "tag:a tag:b"])
    assert.throws(() => filterTags(query));
});
test("moving folders preserves descendants and rejects cycles", () => {
  const folders = Array.from({ length: 250 }, (_, i) => ({
    id: String(i),
    name: String(i),
    parent: i ? String(i - 1) : "",
  }));
  assert.equal(moveFolder(folders, "0", "249"), folders);
  assert.equal(moveFolder(folders, "12", "12"), folders);
  assert.equal(moveFolder(folders, "40", "", "0")[0].id, "40");
});
test("repeated variables preserve literal replacement text and prevent inherited fields", () => {
  const t = "{{a}} / {{b}} / {{a}} / {{constructor}}";
  assert.deepEqual(blanks(t), ["a", "b", "constructor"]);
  assert.equal(fill(t, { a: "$&", b: "X" }), "$& / X / $& / {{constructor}}");
});
test("exclusions retain the visual source and adjust the temporary boundary", () => {
  const history = ["a", "b", "c"].map((id) => ({ id }));
  assert.deepEqual(prune(history, ["b"], 2), {
    kept: [history[0], history[2]],
    offset: 1,
    pruned: true,
  });
  assert.equal(history.length, 3);
});
const agent = {
  name: "editor",
  instructions: "Write clearly",
  schema: "List",
  web: false,
  files: false,
  code: false,
  knowledge: "",
};
test("mention and permissions are explicit, bounded and cannot authorize files by coercion", () => {
  assert.equal(agentName("a@editor.com"), undefined);
  assert.equal(agentName("Ask @Editor now"), "editor");
  assert.ok(validAgent(agent));
  const messages = [{ role: "user", content: "@editor review this" }];
  assert.throws(() => normalizeChatPayload({ messages, workspace: { agent } }), {
    code: "invalid_workspace",
  });
  for (const patch of [
    { files: 1 },
    { code: "true" },
    { web: null },
    { knowledge: "secret" },
    { name: "a b" },
    { instructions: "a".repeat(4001) },
  ])
    assert.throws(() =>
      normalizeChatPayload({ messages, workspace: { agent: { ...agent, ...patch } } }),
    );
});
test("outgoing payload strips excluded messages before building summaries and isolates accounts", async () => {
  const previous = Array.from({ length: 18 }, (_, i) => ({
    id: String(i),
    content: i === 4 ? "discarded" : "ok",
    role: i % 2 ? "assistant" : "user",
  }));
  const messages = [...previous, { role: "user", content: "@editor check this" }];
  globalThis.window = {};
  globalThis.localStorage = {
    getItem: (key) =>
      key.endsWith(":one") ? JSON.stringify({ excluded: { a: ["4"] }, agents: [agent] }) : null,
  };
  try {
    const payload = await createChatHistoryPayload(messages, 9, {
      previous,
      chatId: "a",
      principal: "one",
      memoryEnabled: true,
    });
    assert.equal(payload.messages.length, 18);
    assert.equal(payload.memoryStartIndex, 8);
    assert.ok(!JSON.stringify(payload).includes("discarded"));
    assert.deepEqual(payload.workspace, { pruned: true });
    assert.equal(payload.messages.at(-1).content, "@editor check this");
    assert.equal(payload.summaryProof, undefined);
    const other = await createChatHistoryPayload(messages, 9, {
      previous,
      chatId: "a",
      principal: "two",
    });
    assert.equal(other.messages.length, 19);
    assert.equal(other.workspace, undefined);
  } finally {
    delete globalThis.window;
    delete globalThis.localStorage;
  }
});

test("legacy chat tags resolve to one label without changing another account", async () => {
  const { readDesk } = await import("../../src/components/workspace/store.ts");
  const earlier = { name: "draft", color: "#aaa" };
  const recent = { name: "ready", color: "#333" };
  globalThis.window = {};
  globalThis.localStorage = {
    getItem: (key) =>
      JSON.stringify({
        tags: { chat: key.endsWith(":legacy") ? [earlier, recent] : earlier, empty: [] },
      }),
  };
  try {
    assert.deepEqual(readDesk("legacy").tags, { chat: recent });
    assert.deepEqual(readDesk("normal").tags, { chat: earlier });
    assert.equal(filterTags("tag:draft")([readDesk("legacy").tags.chat]), false);
  } finally {
    delete globalThis.window;
    delete globalThis.localStorage;
  }
});

test("offline chat rejects before session lookup or generation, even on a legacy client", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: false, userAgent: "KovaGPTDesktop/0.1.0" },
  });
  try {
    for (const owner of [null, "member"]) {
      await assert.rejects(
        fetchForPrincipal(
          owner,
          "/api/chat",
          {
            method: "POST",
            body: JSON.stringify({ messages: [{ role: "user", content: "Draft a note" }] }),
          },
          { fetchImpl: () => assert.fail("Offline transport reached the network") },
        ),
        /No internet connection/,
      );
    }
  } finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  }
});
