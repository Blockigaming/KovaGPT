const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId = (value) => typeof value === "string" && uuid.test(value);
const fail = () => {
  throw new Error("developer_agent_invalid");
};

// A standalone run is backed by a single-item durable batch, with a shared ID.
// Preserve the existing batch engine's quote, admission, budget and retry fences.
export function parseDeveloperStandaloneAgentRun(method, params, body) {
  if (params.getAll("mode").length !== 1 || params.get("mode") !== "run") fail();
  if (method === "GET") {
    if (
      [...params.keys()].length !== 2 ||
      params.getAll("id").length !== 1 ||
      !validId(params.get("id"))
    )
      fail();
    return { params: new URLSearchParams({ id: params.get("id").toLowerCase() }), body: undefined };
  }
  if (
    method !== "POST" ||
    [...params.keys()].length !== 1 ||
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !validId(body.id)
  )
    fail();
  const id = body.id.toLowerCase();
  const expected =
    body.operation === "create"
      ? ["operation", "id", "currency", "maximum_charge", "input", "quote_token"]
      : body.operation === "cancel"
        ? ["operation", "id"]
        : [];
  if (
    !expected.length ||
    Object.keys(body).length !== expected.length ||
    expected.some((key) => !Object.hasOwn(body, key))
  )
    fail();
  return {
    params: new URLSearchParams(),
    body:
      body.operation === "cancel"
        ? { operation: "cancel", id }
        : {
            operation: "create",
            id,
            currency: body.currency,
            maximum_charge: body.maximum_charge,
            items: [
              { id, operation: "agent-turns", input: body.input, quote_token: body.quote_token },
            ],
          },
  };
}

// The shared storage is scoped by the RPC. A mixed or non-agent batch must never
// be inspected or canceled through this facade, even by the same key.
export function assertDeveloperStandaloneAgentBatch(row, id, scope) {
  if (
    !validId(id) ||
    !row ||
    row.object !== "batch" ||
    row.resource_kind !== "batch" ||
    row.id !== id ||
    row.project_id !== scope.projectId ||
    row.api_key_id !== scope.keyId ||
    !Array.isArray(row.items) ||
    row.items.length !== 1 ||
    row.items[0]?.id !== id ||
    row.items[0].ordinal !== 1 ||
    row.items[0].operation_kind !== "agent-turns"
  )
    throw new Error("developer_agent_run_unavailable");
}
