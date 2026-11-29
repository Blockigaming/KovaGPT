import assert from "node:assert/strict";
import test from "node:test";
import { developerAgentRunView } from "../../src/lib/pricing/developer-agent-run-view.mjs";

const uuid = (n) => "11111111-1111-4111-8111-" + String(n).padStart(12, "0");
const [id, batchId, projectId, agentId, requestId] = [1, 2, 3, 4, 5].map(uuid);
const scope = { id, batchId, projectId };
const search = { type: "web_search_call", status: "completed", action: { query: "private" } };
const row = {
  object: "batch.item",
  id,
  batch_id: batchId,
  project_id: projectId,
  operation_kind: "agent-turns",
  state: "completed",
  settlement_state: "settled",
  request_id: requestId,
  input: { agent_id: agentId, version: 1, web_search_calls: 1 },
  output: { output: [search] },
};

test("settled agent view exposes only bounded tool observations", () => {
  const view = developerAgentRunView(row, scope);
  assert.deepEqual(view.trace.tool_observations, [
    { ordinal: 1, type: "web_search", status: "completed" },
  ]);
  assert.doesNotMatch(JSON.stringify(view), /private/);
});
test("unsettled agent views expose no observations even when stored output exists", () => {
  for (const state of ["queued", "running", "uncertain", "canceled"]) {
    assert.deepEqual(developerAgentRunView({ ...row, state }, scope).trace.tool_observations, []);
  }
});
test("over-budget recorded calls fail closed before the result is returned", () => {
  assert.throws(
    () => developerAgentRunView({ ...row, output: { output: [search, search] } }, scope),
    /agent_run_unavailable/,
  );
});
