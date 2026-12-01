import assert from "node:assert/strict";
import test from "node:test";
import {
  developerAgentRunView,
  parseDeveloperAgentRunQuery,
} from "../../src/lib/pricing/developer-agent-run-view.mjs";

const uuid = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const [id, batchId, projectId, agentId, requestId, foreign] = [1, 2, 3, 4, 5, 6].map(uuid);
const scope = { id, batchId, projectId };
const row = {
  object: "batch.item",
  id,
  batch_id: batchId,
  project_id: projectId,
  operation_kind: "agent-turns",
  state: "completed",
  settlement_state: "settled",
  request_id: requestId,
  finished_at: "2026-11-28T20:00:00Z",
  input: { agent_id: agentId, version: 2, input: "private-prompt", skills: ["private-skill"] },
  authorization: "private-token",
  lease_token: "private-lease",
  output: {
    id: "private-provider-id",
    output: [
      { type: "reasoning", summary: [{ text: "private-reasoning" }] },
      { type: "web_search_call", id: "private-tool-id" },
      { type: "message", role: "user", content: [{ type: "output_text", text: "private-user" }] },
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "Answer", annotations: [{ url: "private-url" }] }],
      },
    ],
  },
};

test("query accepts exactly the two canonical IDs", () => {
  assert.deepEqual(parseDeveloperAgentRunQuery(new URLSearchParams({ batch_id: batchId, id })), {
    batchId,
    id,
  });
  for (const query of [
    `id=${id}`,
    `batch_id=${batchId}&id=${id}&id=${foreign}`,
    `batch_id=${batchId}&id=${id}&project_id=${foreign}`,
    `batch_id=${batchId}&id=consumer-chat`,
    `batch_id=${batchId}&id=${id}&owner_id=${foreign}`,
  ])
    assert.throws(() => parseDeveloperAgentRunQuery(new URLSearchParams(query)), /agent_invalid/);
});

test("settled run returns persisted assistant text and a redacted trace", () => {
  const result = developerAgentRunView(row, scope);
  assert.deepEqual(result, {
    object: "agent.run",
    id,
    batch_id: batchId,
    agent_id: agentId,
    version: 2,
    status: "completed",
    artifacts: [{ type: "output_text", text: "Answer" }],
    trace: {
      status: "completed",
      settlement_state: "settled",
      request_id: requestId,
      finished_at: row.finished_at,
      tool_observations: [],
    },
  });
  assert.doesNotMatch(JSON.stringify(result), /private-|project_id|authorization|lease_token/);
});

for (const [label, patch] of [
  ["foreign project", { project_id: foreign }],
  ["foreign batch", { batch_id: foreign }],
  ["substituted run ID", { id: foreign }],
  ["consumer response", { operation_kind: "responses" }],
  ["missing agent metadata", { input: { id: foreign } }],
  ["invalid state", { state: "private-state" }],
  ["unsettled completed run", { settlement_state: "uncertain" }],
  ["missing accounting link", { request_id: null }],
  ["unrecognized accounting state", { settlement_state: "private-state" }],
]) {
  test(`rejects ${label}`, () => {
    assert.throws(
      () => developerAgentRunView({ ...row, ...patch }, scope),
      /agent_run_unavailable/,
    );
  });
}

test("noncompleted runs never expose stale or unsettled output", () => {
  for (const state of ["queued", "running", "uncertain", "canceled"]) {
    const view = developerAgentRunView({ ...row, state }, scope);
    assert.deepEqual(view.artifacts, []);
    assert.doesNotMatch(JSON.stringify(view), /Answer|private-/);
    if (["queued", "running"].includes(state)) assert.equal(view.trace.finished_at, null);
  }
});

test("malformed and oversized settled artifacts fail closed", () => {
  const output = (text) => ({
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }],
  });
  for (const value of [null, {}, output(123), output("é".repeat(48001))]) {
    assert.throws(
      () => developerAgentRunView({ ...row, output: value }, scope),
      /agent_run_unavailable/,
    );
  }
});
