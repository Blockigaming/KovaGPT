import assert from "node:assert/strict";
import test from "node:test";
import { projectDeveloperBatchReceipt as project } from "../../src/lib/pricing/developer-batch-receipt.mjs";

const uuid = (n) => "11111111-1111-4111-8111-" + String(n).padStart(12, "0");
const [id, projectId, keyId, ownerId, itemId, foreign] = [1, 2, 3, 4, 5, 6].map(uuid);
const scope = { projectId, keyId, ownerId };
const input = { id, resource_kind: "batch" };
const batch = {
  object: "batch",
  id,
  project_id: projectId,
  api_key_id: keyId,
  resource_kind: "batch",
};
const item = {
  object: "batch.item",
  id: itemId,
  batch_id: id,
  project_id: projectId,
  operation_kind: "agent-turns",
  input: { agent_id: foreign },
  state: "queued",
};
const reject = (operation, args, row) =>
  assert.throws(() => project(operation, args, row, scope), /batch_unavailable/);

test("creation and replay bind the exact key, project, kind and requested ID", () => {
  assert.deepEqual(project("create", input, { ...batch, authorization: "secret" }, scope), batch);
  assert.deepEqual(project("replay", input, { found: true, batch }, scope), { found: true, batch });
  for (const patch of [
    { api_key_id: foreign },
    { project_id: foreign },
    { owner_id: foreign },
    { id: foreign },
    { resource_kind: "automation" },
  ]) {
    reject("create", input, { ...batch, ...patch });
    reject("replay", input, { found: true, batch: { ...batch, ...patch } });
  }
});
test("batch detail strips internal fields and rejects foreign or duplicate child records", () => {
  const row = {
    ...batch,
    items: [{ id: itemId, state: "queued", authorization: "secret", input: { secret: true } }],
  };
  assert.deepEqual(project("get", input, row, scope), {
    ...batch,
    items: [{ id: itemId, state: "queued" }],
  });
  for (const patch of [{ project_id: foreign }, { batch_id: foreign }, { api_key_id: foreign }])
    reject("get", input, { ...row, items: [{ id: itemId, ...patch }] });
  reject("get", input, { ...row, items: [row.items[0], row.items[0]] });
});
test("item reads preserve authorized input but never return execution credentials", () => {
  const args = { ...input, item_id: itemId };
  assert.deepEqual(
    project(
      "get_item",
      args,
      { ...item, authorization: "secret", lease_token: "secret", owner_id: ownerId },
      scope,
    ),
    item,
  );
  for (const patch of [
    { project_id: foreign },
    { id: foreign },
    { batch_id: foreign },
    { object: "response" },
  ])
    reject("get_item", args, { ...item, ...patch });
});
test("background response reads cannot substitute agent or foreign project receipts", () => {
  const args = { id, item_id: id, resource_kind: "response" };
  const row = { ...item, id, operation_kind: "responses" };
  assert.deepEqual(project("get_item", args, row, scope), row);
  reject("get_item", args, { ...row, project_id: foreign });
  reject("get_item", args, { ...row, operation_kind: "agent-turns" });
});
test("research requires its own resource kind and key", () => {
  const args = { id, resource_kind: "research" };
  const row = {
    ...batch,
    object: "research.run",
    resource_kind: "research",
    items: [{ id: itemId, query: "Example", autonomous: true, output: { output: [] } }],
  };
  assert.deepEqual(project("get", args, row, scope), row);
  reject("get", args, { ...row, api_key_id: foreign });
  reject("get", args, { ...row, resource_kind: "batch" });
});
test("lists reject mixed keys and duplicate rows; response list keeps only documented metadata", () => {
  const row = { object: "list", data: [{ ...batch, authorization: "secret" }] };
  const { object, ...metadata } = batch;
  assert.deepEqual(project("list", input, row, scope), { object: "list", data: [metadata] });
  reject("list", input, { ...row, data: [batch, { ...batch, id: foreign, api_key_id: foreign }] });
  reject("list", input, { ...row, data: [batch, batch] });
  assert.deepEqual(
    project(
      "list",
      { resource_kind: "response" },
      { object: "list", data: [{ id, status: "queued", input: "private" }] },
      scope,
    ),
    { object: "list", data: [{ id, status: "queued" }] },
  );
});
test("mutation receipts must identify the requested job", () => {
  const canceled_at = "2026-11-29T00:00:00Z";
  assert.deepEqual(project("cancel", input, { id, canceled_at, secret: "private" }, scope), {
    id,
    canceled_at,
  });
  reject("cancel", input, { id: foreign, canceled_at });
  reject("pause", input, { id, paused_at: null });
  assert.deepEqual(project("resume", input, { id, paused_at: null }, scope), {
    id,
    paused_at: null,
  });
});
