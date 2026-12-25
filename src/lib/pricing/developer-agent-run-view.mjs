import { developerAgentToolObservations } from "./developer-agent-tool-observations.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const states = ["queued", "running", "completed", "uncertain", "canceled"];
const settlements = [
  "reserved",
  "dispatched",
  "settled",
  "uncertain",
  "reconciliation_required",
  "rejected",
];
const fail = () => {
  throw new Error("developer_agent_run_unavailable");
};
const validId = (value) => typeof value === "string" && uuid.test(value);
const date = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;

export function parseDeveloperAgentRunQuery(params) {
  if (
    [...params.keys()].length !== 2 ||
    params.getAll("batch_id").length !== 1 ||
    params.getAll("id").length !== 1 ||
    !validId(params.get("batch_id")) ||
    !validId(params.get("id"))
  )
    throw new Error("developer_agent_invalid");
  return { batchId: params.get("batch_id").toLowerCase(), id: params.get("id").toLowerCase() };
}

// The batch RPC authorizes owner/project/key before returning a private record.
// This view verifies the exact requested receipt and never serializes its raw
// input, quote, authorization, lease, provider IDs, or internal reasoning.
export function developerAgentRunView(row, scope) {
  if (
    !row ||
    row.object !== "batch.item" ||
    row.id !== scope.id ||
    row.batch_id !== scope.batchId ||
    row.project_id !== scope.projectId ||
    row.operation_kind !== "agent-turns" ||
    !states.includes(row.state) ||
    !validId(row.input?.agent_id) ||
    !Number.isSafeInteger(row.input?.version) ||
    row.input.version < 1 ||
    row.input.version > 20
  )
    fail();
  const settlement = row.settlement_state ?? null;
  if (settlement !== null && !settlements.includes(settlement)) fail();
  const requestId = row.request_id ?? null;
  if (requestId !== null && !validId(requestId)) fail();
  const completed = row.state === "completed";
  if (completed && (settlement !== "settled" || requestId === null)) fail();
  const finishedAt = date(row.finished_at);
  const terminal = ["completed", "uncertain", "canceled"].includes(row.state);
  const artifacts = [];
  let toolObservations = [];
  if (completed) {
    const output = row.output;
    if (!output || !Array.isArray(output.output) || output.output.length > 128) fail();
    toolObservations = developerAgentToolObservations(row.input, output.output);
    const texts = [];
    let bytes = 0;
    for (const message of output.output) {
      if (message?.type !== "message" || message.role !== "assistant") continue;
      if (!Array.isArray(message.content) || message.content.length > 128) fail();
      for (const part of message.content) {
        if (part?.type !== "output_text") continue;
        if (typeof part.text !== "string") fail();
        bytes += new TextEncoder().encode(part.text).byteLength;
        if (bytes > 96000 || texts.length >= 128) fail();
        texts.push(part.text);
      }
    }
    if (texts.length) artifacts.push({ type: "output_text", text: texts.join("\n") });
  }
  // This is a redacted snapshot of durable observations, not an invented
  // sequence of tool events or a provider execution trace.
  return {
    object: "agent.run",
    id: row.id,
    batch_id: row.batch_id,
    agent_id: row.input.agent_id,
    version: row.input.version,
    status: row.state,
    artifacts,
    trace: {
      status: row.state,
      settlement_state: settlement,
      request_id: requestId,
      finished_at: terminal ? finishedAt : null,
      tool_observations: toolObservations,
    },
  };
}
