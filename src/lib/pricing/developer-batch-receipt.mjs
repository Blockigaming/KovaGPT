const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId = (value) => typeof value === "string" && uuid.test(value);
const fail = () => {
  throw new Error("developer_batch_unavailable");
};
const fields = (value, keys) =>
  Object.fromEntries(
    keys.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]),
  );
const batchFields = [
  "id",
  "project_id",
  "api_key_id",
  "currency",
  "resource_kind",
  "paused_at",
  "maximum_ticks",
  "created_at",
  "expires_at",
  "canceled_at",
];
const itemFields = [
  "id",
  "project_id",
  "batch_id",
  "ordinal",
  "operation_kind",
  "state",
  "maximum_ticks",
  "run_at",
  "finished_at",
  "request_id",
  "settlement_state",
  "final_customer_charge",
  "query",
  "autonomous",
  "output",
  "input",
  "request_group",
];

export function projectDeveloperBatchReceipt(operation, input, row, scope) {
  const check = (value) => {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      (Object.hasOwn(value, "project_id") && value.project_id !== scope.projectId) ||
      (Object.hasOwn(value, "owner_id") && value.owner_id !== scope.ownerId) ||
      (Object.hasOwn(value, "api_key_id") && value.api_key_id !== scope.keyId) ||
      (Object.hasOwn(value, "resource_kind") && value.resource_kind !== input.resource_kind)
    )
      fail();
  };
  const batch = (value, expectedId, detail = false) => {
    check(value);
    if (
      !validId(value.id) ||
      (expectedId !== undefined && value.id !== expectedId) ||
      value.project_id !== scope.projectId ||
      value.api_key_id !== scope.keyId ||
      value.resource_kind !== input.resource_kind
    )
      fail();
    const result = fields(value, batchFields);
    if (detail) {
      const object = input.resource_kind === "research" ? "research.run" : "batch";
      if (value.object !== object || !Array.isArray(value.items) || value.items.length > 8) fail();
      const seen = new Set();
      result.object = object;
      result.items = value.items.map((item) => {
        check(item);
        if (
          !validId(item.id) ||
          seen.has(item.id) ||
          (Object.hasOwn(item, "batch_id") && item.batch_id !== value.id)
        )
          fail();
        seen.add(item.id);
        return fields(
          item,
          itemFields.filter((key) => !["input", "request_group"].includes(key)),
        );
      });
    }
    return result;
  };
  if (![scope.projectId, scope.keyId, scope.ownerId].every(validId)) fail();
  check(row);
  if (operation === "list") {
    if (row.object !== "list" || !Array.isArray(row.data) || row.data.length > 20) fail();
    const seen = new Set();
    const data = row.data.map((value) => {
      check(value);
      if (!validId(value.id) || seen.has(value.id)) fail();
      seen.add(value.id);
      return input.resource_kind === "response"
        ? fields(value, ["id", "created_at", "expires_at", "status", "finished_at"])
        : batch(value);
    });
    return { object: "list", data };
  }
  if (!validId(input.id)) fail();
  if (operation === "replay") {
    if (row.found === false) return { found: false };
    if (row.found !== true || row.batch?.object !== "batch") fail();
    return { found: true, batch: { object: "batch", ...batch(row.batch, input.id) } };
  }
  if (operation === "create") {
    if (row.object !== "batch") fail();
    return { object: "batch", ...batch(row, input.id) };
  }
  if (operation === "get") return batch(row, input.id, true);
  if (operation === "get_item") {
    if (
      row.object !== "batch.item" ||
      row.batch_id !== input.id ||
      row.id !== input.item_id ||
      !validId(row.id) ||
      row.project_id !== scope.projectId ||
      (input.resource_kind === "response" && row.operation_kind !== "responses")
    )
      fail();
    return { object: "batch.item", ...fields(row, itemFields) };
  }
  if (row.id !== input.id) fail();
  if (operation === "cancel" && typeof row.canceled_at === "string")
    return { id: row.id, canceled_at: row.canceled_at };
  if (operation === "pause" && typeof row.paused_at === "string")
    return { id: row.id, paused_at: row.paused_at };
  if (operation === "resume" && row.paused_at === null) return { id: row.id, paused_at: null };
  fail();
}
