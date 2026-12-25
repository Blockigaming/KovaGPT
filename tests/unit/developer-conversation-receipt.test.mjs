import assert from "node:assert/strict";
import test from "node:test";
import { projectDeveloperConversationReceipt as project } from "../../src/lib/pricing/developer-conversation-receipt.mjs";

const uuid = (n) => "11111111-1111-4111-8111-" + String(n).padStart(12, "0");
const [id, projectId, ownerId, itemId, foreign] = [1, 2, 3, 4, 5].map(uuid);
const scope = { projectId, ownerId };
const item = { id: itemId, role: "user", content: "Message" };
const metadata = {
  id,
  project_id: projectId,
  title: "Title",
  revision: 2,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-02T00:00:00Z",
  expires_at: "2026-12-01T00:00:00Z",
};
const conversation = { object: "conversation", ...metadata, items: [item] };
const receipt = { object: "conversation.item", conversation_id: id, revision: 2, item };
const reject = (operation, input, value) =>
  assert.throws(() => project(operation, input, value, scope), /conversation_unavailable/);

test("get returns explicit public fields and strips credentials at both levels", () => {
  assert.deepEqual(
    project(
      "get",
      { id },
      {
        ...conversation,
        owner_id: ownerId,
        secret: "private",
        items: [{ ...item, secret: "private" }],
      },
      scope,
    ),
    conversation,
  );
});
test("get rejects foreign project, owner, substituted IDs and consumer resources", () => {
  for (const patch of [
    { project_id: foreign },
    { owner_id: foreign },
    { id: foreign },
    { object: "chat" },
    { id: "consumer-chat" },
  ])
    reject("get", { id }, { ...conversation, ...patch });
});
test("list rejects mixed projects, missing scope and duplicate IDs", () => {
  for (const data of [
    [metadata, { ...metadata, id: foreign, project_id: foreign }],
    [{ ...metadata, project_id: undefined }],
    [metadata, metadata],
  ])
    reject("list", {}, { object: "list", data });
});
test("list strips nested content and unexpected credentials", () => {
  assert.deepEqual(
    project(
      "list",
      {},
      {
        object: "list",
        secret: "private",
        data: [{ ...metadata, items: [item], token: "private" }],
      },
      scope,
    ),
    { object: "list", data: [metadata] },
  );
});
test("list page binds the requested page and validates continuation", () => {
  const row = { object: "list", data: [metadata], page: 0, has_more: false };
  assert.deepEqual(project("list_page", { page: 0 }, row, scope), row);
  reject("list_page", { page: 1 }, row);
  reject("list_page", { page: 0 }, { ...row, has_more: true });
});
test("item page binds conversation, revision, page and unique active items", () => {
  const row = {
    object: "conversation.items",
    conversation_id: id,
    revision: 2,
    page: 0,
    has_more: false,
    data: [item],
  };
  const input = { id, revision: 2, page: 0 };
  assert.deepEqual(project("get_page", input, row, scope), row);
  for (const patch of [
    { conversation_id: foreign },
    { revision: 3 },
    { page: 1 },
    { data: [item, item] },
    { data: [{ ...item, deleted: true }] },
  ])
    reject("get_page", input, { ...row, ...patch });
});
test("append validates exact content and role while allowing a later idempotent revision", () => {
  const input = { id, expected_revision: 0, item };
  assert.deepEqual(project("append", input, receipt, scope), receipt);
  for (const patch of [{ id: foreign }, { content: "Other" }, { role: "system" }])
    reject("append", input, { ...receipt, item: { ...item, ...patch } });
});
test("get item rejects substituted item and conversation identifiers", () => {
  const input = { id, item_id: itemId };
  assert.deepEqual(project("get_item", input, receipt, scope), receipt);
  reject("get_item", input, { ...receipt, conversation_id: foreign });
  reject("get_item", input, { ...receipt, item: { ...item, id: foreign } });
});
test("compact binds summary and assistant role", () => {
  const input = { id, summary: { id: itemId, content: item.content } };
  const result = { ...receipt, item: { ...item, role: "assistant" } };
  assert.deepEqual(project("compact", input, result, scope), result);
  reject("compact", input, receipt);
  reject("compact", input, { ...result, item: { ...result.item, content: "Other" } });
});
test("delete and remove validate exact receipts and redact extra data", () => {
  assert.deepEqual(project("delete", { id }, { id, deleted: true, token: "private" }, scope), {
    id,
    deleted: true,
  });
  const removed = { conversation_id: id, revision: 2, id: itemId, deleted: true };
  assert.deepEqual(
    project("remove", { id, item_id: itemId }, { ...removed, content: "private" }, scope),
    removed,
  );
  reject("delete", { id }, { id: foreign, deleted: true });
  reject("remove", { id, item_id: itemId }, { ...removed, id: foreign });
});
test("create validates title but preserves legitimate retry state", () => {
  assert.deepEqual(project("create", { id, title: "Title" }, conversation, scope), conversation);
  reject("create", { id, title: "Different" }, conversation);
});
test("invalid or deleted history and unknown operations fail closed", () => {
  for (const patch of [
    { content: "é".repeat(4097) },
    { role: "tool" },
    { deleted: true },
    { owner_id: foreign },
    { compacted_by: foreign },
  ])
    reject("get", { id }, { ...conversation, items: [{ ...item, ...patch }] });
  reject("unknown", { id }, receipt);
});
