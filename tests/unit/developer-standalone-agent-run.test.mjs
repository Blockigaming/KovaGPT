import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDeveloperStandaloneAgentBatch as assertBatch,
  parseDeveloperStandaloneAgentRun as parse,
} from "../../src/lib/pricing/developer-standalone-agent-run.mjs";

const uuid = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const [id, agentId, projectId, keyId, foreign] = [1, 2, 3, 4, 5].map(uuid);
const scope = { projectId, keyId };
const params = (value = "mode=run") => new URLSearchParams(value);
const input = { agent_id: agentId, version: 1, input: "Example" };
const body = {
  operation: "create",
  id,
  currency: "USD",
  maximum_charge: 0.01,
  input,
  quote_token: "signed-quote",
};
const item = { id, ordinal: 1, operation_kind: "agent-turns" };
const row = {
  object: "batch",
  id,
  project_id: projectId,
  api_key_id: keyId,
  resource_kind: "batch",
  items: [item],
};

test("create maps to exactly one existing metered agent invocation without changing its input", () => {
  const parsed = parse("POST", params(), body);
  assert.equal(parsed.params.size, 0);
  assert.deepEqual(parsed.body, {
    operation: "create",
    id,
    currency: "USD",
    maximum_charge: 0.01,
    items: [{ id, operation: "agent-turns", input, quote_token: body.quote_token }],
  });
});
test("read and cancel map only the requested identifier", () => {
  assert.equal(parse("GET", params(`mode=run&id=${id}`)).params.toString(), `id=${id}`);
  assert.deepEqual(parse("POST", params(), { operation: "cancel", id }).body, {
    operation: "cancel",
    id,
  });
});
test("no alternate operation, additional items or authority can be smuggled into creation", () => {
  for (const patch of [
    { items: [item] },
    { project_id: foreign },
    { owner_id: foreign },
    { operation: "resume" },
    { id: "consumer-chat" },
  ]) {
    assert.throws(() => parse("POST", params(), { ...body, ...patch }), /agent_invalid/);
  }
  const { quote_token, ...missingQuote } = body;
  assert.throws(() => parse("POST", params(), missingQuote), /agent_invalid/);
});
test("rejects duplicate or ambiguous selectors before a resource operation", () => {
  for (const query of [
    `mode=run&id=${id}&id=${foreign}`,
    `mode=run&id=${id}&batch_id=${id}`,
    `mode=run&id=${id}&project_id=${foreign}`,
    `mode=run&mode=run&id=${id}`,
    `mode=other&id=${id}`,
    "mode=run",
  ]) {
    assert.throws(() => parse("GET", params(query)), /agent_invalid/);
  }
  assert.throws(() => parse("POST", params(`mode=run&id=${id}`), body), /agent_invalid/);
  assert.throws(() => parse("DELETE", params(), body), /agent_invalid/);
});
test("only a single exact agent item can be retrieved or canceled as a standalone run", () => {
  assert.doesNotThrow(() => assertBatch(row, id, scope));
  for (const patch of [
    { id: foreign },
    { project_id: foreign },
    { api_key_id: foreign },
    { resource_kind: "response" },
    { items: [] },
    { items: [item, { ...item, id: foreign }] },
    { items: [{ ...item, id: foreign }] },
    { items: [{ ...item, operation_kind: "responses" }] },
    { items: [{ ...item, ordinal: 2 }] },
  ]) {
    assert.throws(() => assertBatch({ ...row, ...patch }, id, scope), /agent_run_unavailable/);
  }
});
