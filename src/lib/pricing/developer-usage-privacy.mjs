// Keep database rows inside their authenticated scope, even if a query or
// storage adapter unexpectedly returns records outside the requested boundary.
export function assertDeveloperUsageScope(rows, { accountIds, projectId, keyId, requestId }) {
  if (
    !Array.isArray(rows) ||
    rows.some(
      (row) =>
        !row ||
        !accountIds.includes(row.account_id) ||
        (projectId != null && row.project_id !== projectId) ||
        (keyId != null && row.api_key_id !== keyId) ||
        (requestId != null && row.id !== requestId),
    )
  )
    throw new Error("developer_storage_unavailable");
  return rows;
}

const publicFields = [
  "id",
  "public_model",
  "capability",
  "currency",
  "settlement_state",
  "maximum_reserved_charge",
  "final_customer_charge",
  "created_at",
  "settled_at",
];
const ownerFields = ["account_id", "project_id", "api_key_id"];

// Do not spread database rows into public JSON. New database columns must be
// deliberately reviewed before they become part of either response contract.
export function publicDeveloperUsageFields(row, includeOwnerIdentifiers = false) {
  return Object.fromEntries(
    [...publicFields, ...(includeOwnerIdentifiers === true ? ownerFields : [])]
      .filter((field) => Object.hasOwn(row, field))
      .map((field) => [field, row[field]]),
  );
}
