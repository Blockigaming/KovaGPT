const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId = (value) => typeof value === "string" && uuid.test(value);
const validRevision = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 200;
const validDate = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
const validText = (value, max) =>
  typeof value === "string" &&
  Boolean(value.trim()) &&
  !value.includes("\0") &&
  new TextEncoder().encode(value).byteLength <= max;
const fail = () => {
  throw new Error("developer_conversation_unavailable");
};

// RPC ownership is authoritative; verify all scope fields that are present and
// return only the documented public fields, including for idempotent replays.
export function projectDeveloperConversationReceipt(operation, input, row, scope) {
  const scoped = (value) => {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      (Object.hasOwn(value, "owner_id") && value.owner_id !== scope.ownerId) ||
      (Object.hasOwn(value, "project_id") && value.project_id !== scope.projectId)
    )
      fail();
    return value;
  };
  if (!validId(scope.projectId) || !validId(scope.ownerId)) fail();
  scoped(row);
  const item = (value) => {
    scoped(value);
    if (
      !validId(value.id) ||
      !["user", "assistant", "developer", "system"].includes(value.role) ||
      !validText(value.content, 8192) ||
      Object.hasOwn(value, "deleted") ||
      Object.hasOwn(value, "compacted_by") ||
      Object.hasOwn(value, "compaction_revision")
    )
      fail();
    return { id: value.id, role: value.role, content: value.content };
  };
  const unique = (values, limit, project) => {
    if (!Array.isArray(values) || values.length > limit) fail();
    const seen = new Set();
    return values.map((value) => {
      const result = project(value);
      const key = result.id.toLowerCase();
      if (seen.has(key)) fail();
      seen.add(key);
      return result;
    });
  };
  const metadata = (value) => {
    scoped(value);
    if (
      value.project_id !== scope.projectId ||
      !validId(value.id) ||
      !validRevision(value.revision) ||
      !validText(value.title, 160) ||
      !validDate(value.created_at) ||
      !validDate(value.updated_at) ||
      !validDate(value.expires_at) ||
      Date.parse(value.expires_at) <= Date.parse(value.created_at)
    )
      fail();
    return {
      id: value.id,
      project_id: value.project_id,
      title: value.title,
      revision: value.revision,
      created_at: value.created_at,
      updated_at: value.updated_at,
      expires_at: value.expires_at,
    };
  };
  const page = () => {
    if (row.page !== input.page || typeof row.has_more !== "boolean") fail();
    if (row.has_more && row.data.length !== 25) fail();
    return { page: row.page, has_more: row.has_more };
  };
  if (operation === "list" || operation === "list_page") {
    if (row.object !== "list") fail();
    const data = unique(row.data, operation === "list" ? 50 : 25, metadata);
    return { object: "list", data, ...(operation === "list_page" ? page() : {}) };
  }
  if (!validId(input.id)) fail();
  if (operation === "create" || operation === "get") {
    if (row.object !== "conversation" || row.id !== input.id) fail();
    if (operation === "create" && row.title !== input.title) fail();
    return { object: "conversation", ...metadata(row), items: unique(row.items, 100, item) };
  }
  if (operation === "delete") {
    if (row.id !== input.id || row.deleted !== true) fail();
    return { id: row.id, deleted: true };
  }
  if (row.conversation_id !== input.id || !validRevision(row.revision)) fail();
  const base = { conversation_id: row.conversation_id, revision: row.revision };
  if (operation === "get_page") {
    if (row.object !== "conversation.items" || row.revision !== input.revision) fail();
    const data = unique(row.data, 25, item);
    return { object: "conversation.items", ...base, data, ...page() };
  }
  if (operation === "remove") {
    if (row.id !== input.item_id || row.deleted !== true) fail();
    return { ...base, id: row.id, deleted: true };
  }
  if (!["append", "compact", "get_item"].includes(operation) || row.object !== "conversation.item")
    fail();
  const projected = item(row.item);
  const expected =
    operation === "append" ? input.item : operation === "compact" ? input.summary : null;
  if (
    projected.id !== (expected?.id ?? input.item_id) ||
    (expected && projected.content !== expected.content) ||
    (operation === "append" && projected.role !== expected.role) ||
    (operation === "compact" && projected.role !== "assistant")
  )
    fail();
  return { object: "conversation.item", ...base, item: projected };
}
