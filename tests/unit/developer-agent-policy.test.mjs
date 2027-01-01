import assert from "node:assert/strict";
import test from "node:test";
import {
  expandDeveloperAgentTurn,
  parseDeveloperAgentRequest,
  parseDeveloperAgentTurn,
  projectDeveloperAgentReceipt,
} from "../../src/lib/pricing/developer-agent-policy.mjs";
const id = "11111111-1111-4111-8111-111111111111";
const definition = {
  name: "Review",
  model: "kova-fast",
  instructions: "Summarize evidence.",
  max_output_tokens: 100,
};
const parse = (method, query = "", body) =>
  parseDeveloperAgentRequest(method, new URLSearchParams(query), body);
test("definition revisions and bounds", () => {
  const create = { operation: "create", id, definition };
  assert.deepEqual(parse("POST", "", create).input, { id, definition });
  const update = { ...create, operation: "update", expected_version: 1 };
  assert.equal(parse("POST", "", update).input.expected_version, 1);
  for (const patch of [
    { expected_version: 20 },
    { expected_version: "1" },
    { definition: { ...definition, tools: [] } },
    { definition: { ...definition, max_output_tokens: 8193 } },
    { definition: { ...definition, instructions: "é".repeat(4001) } },
    { owner_id: id },
  ])
    assert.throws(() => parse("POST", "", { ...update, ...patch }), /agent_invalid/);
});
test("query validation", () => {
  assert.deepEqual(parse("GET"), { operation: "list", input: {} });
  assert.deepEqual(parse("GET", "id=" + id + "&version=2").input, { id, version: 2 });
  assert.equal(parse("DELETE", "id=" + id).operation, "delete");
  for (const query of ["version=1", "id=" + id + "&version=0", "id=" + id + "&id=" + id])
    assert.throws(() => parse("GET", query), /agent_invalid/);
  assert.throws(() => parse("DELETE", "id=" + id + "&version=1"), /agent_invalid/);
});
test("turn uses exact immutable profile", () => {
  const raw = { agent_id: id, version: 1, input: "hello" };
  const turn = parseDeveloperAgentTurn(raw);
  const saved = { id, version: 1, definition };
  assert.deepEqual(expandDeveloperAgentTurn(turn, saved), {
    model: definition.model,
    instructions: definition.instructions,
    input: raw.input,
    max_output_tokens: 100,
    stream: false,
  });
  for (const extra of [{ model: "other" }, { instructions: "changed" }, { stream: true }])
    assert.throws(() => parseDeveloperAgentTurn({ ...raw, ...extra }), /agent_invalid/);
  assert.throws(() => expandDeveloperAgentTurn(turn, { ...saved, version: 2 }), /agent_conflict/);
});

test("agent sessions bind an existing conversation revision without changing the agent definition", () => {
  const raw = { agent_id: id, version: 1, input: "Continue", conversation: { id, revision: 3 } };
  const parsed = parseDeveloperAgentTurn(raw);
  assert.deepEqual(parsed.conversation, raw.conversation);
  assert.deepEqual(
    expandDeveloperAgentTurn(parsed, { id, version: 1, definition }).conversation,
    raw.conversation,
  );
  for (const conversation of [
    { id, revision: -1 },
    { id, revision: 3, owner_id: id },
    { id: "foreign", revision: 3 },
    null,
  ])
    assert.throws(() => parseDeveloperAgentTurn({ ...raw, conversation }), /agent_invalid/);
});

test("hosted search is an explicit bounded turn option, not arbitrary tool authority", () => {
  const raw = { agent_id: id, version: 1, input: "Find evidence", web_search_calls: 2 };
  const saved = { id, version: 1, definition };
  const expanded = expandDeveloperAgentTurn(parseDeveloperAgentTurn(raw), saved);
  assert.deepEqual(expanded.tools, [{ type: "web_search", search_context_size: "low" }]);
  assert.equal(expanded.tool_choice, "required");
  assert.equal(expanded.max_tool_calls, 2);
  assert.equal(expanded.model, definition.model);
  for (const web_search_calls of [0, 4, -1, 1.5, "2", null, {}])
    assert.throws(() => parseDeveloperAgentTurn({ ...raw, web_search_calls }), /agent_invalid/);
  assert.throws(() => parseDeveloperAgentTurn({ ...raw, tools: [] }), /agent_invalid/);
});

const project = "22222222-2222-4222-8222-222222222222";
const owner = "33333333-3333-4333-8333-333333333333";
const other = "44444444-4444-4444-8444-444444444444";
const created = "2026-11-28T20:00:00Z";
const receipt = {
  object: "agent.definition",
  id,
  version: 1,
  project_id: project,
  owner_id: owner,
  created_at: created,
  definition,
  secret_digest: "synthetic-secret",
};
const readReceipt = (row) =>
  projectDeveloperAgentReceipt("get", { id, version: 1 }, row, project, owner);

test("agent receipt is bound to the exact project, ID and revision before use", () => {
  const safe = readReceipt(receipt);
  assert.deepEqual(safe.definition, definition);
  assert.equal(safe.project_id, project);
  assert.equal(safe.owner_id, undefined);
  assert.equal(safe.secret_digest, undefined);
  for (const patch of [
    { project_id: other },
    { project_id: undefined },
    { owner_id: other },
    { id: other },
    { version: 2 },
    { object: "conversation" },
    { definition: { ...definition, tool_secret: "synthetic-secret" } },
  ])
    assert.throws(() => readReceipt({ ...receipt, ...patch }), /agent_unavailable/);
});

test("agent list projection excludes raw instructions and fails closed for mixed scope", () => {
  const item = {
    id,
    version: 1,
    created_at: created,
    name: definition.name,
    model: definition.model,
    definition,
    authorization: "synthetic-secret",
  };
  const list = (data) =>
    projectDeveloperAgentReceipt("list", {}, { object: "list", data }, project, owner);
  assert.deepEqual(list([item]), {
    object: "list",
    data: [{ id, version: 1, created_at: created, name: definition.name, model: definition.model }],
  });
  assert.throws(() => list([item, { ...item, id: other, project_id: other }]), /agent_unavailable/);
  assert.throws(() => list([item, item]), /agent_unavailable/);
});

test("agent mutations accept only the requested definition and revision or deletion receipt", () => {
  const mutate = (op, input, row) => projectDeveloperAgentReceipt(op, input, row, project, owner);
  assert.equal(mutate("create", { id, definition }, receipt).version, 1);
  assert.equal(
    mutate("update", { id, definition, expected_version: 1 }, { ...receipt, version: 2 }).version,
    2,
  );
  assert.throws(
    () => mutate("update", { id, definition, expected_version: 1 }, receipt),
    /agent_unavailable/,
  );
  assert.throws(
    () =>
      mutate(
        "create",
        { id, definition },
        { ...receipt, definition: { ...definition, name: "Other" } },
      ),
    /agent_unavailable/,
  );
  assert.deepEqual(mutate("delete", { id }, { id, deleted: true, secret: "synthetic-secret" }), {
    id,
    deleted: true,
  });
  assert.throws(() => mutate("delete", { id }, { id: other, deleted: true }), /agent_unavailable/);
});
