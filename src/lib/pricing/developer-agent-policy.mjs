import { developerConversationReference } from "./developer-conversation-policy.mjs";
import { parseDeveloperSkillReferences } from "./developer-skill-policy.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = () => {
  throw new Error("developer_agent_invalid");
};
function exact(value, fields) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== fields.length ||
    fields.some((key) => !Object.hasOwn(value, key))
  )
    fail();
}
function id(value) {
  if (typeof value !== "string" || !uuid.test(value)) fail();
  return value.toLowerCase();
}
function integer(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail();
  return value;
}
function text(value, max) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.includes("\0") ||
    new TextEncoder().encode(value).byteLength > max
  )
    fail();
  return value;
}
function definition(value) {
  exact(value, ["name", "model", "instructions", "max_output_tokens"]);
  if (
    typeof value.model !== "string" ||
    !/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/.test(value.model) ||
    value.model.length < 2 ||
    value.model.length > 80
  )
    fail();
  return {
    name: text(value.name, 160).trim(),
    model: value.model,
    instructions: text(value.instructions, 8000),
    max_output_tokens: integer(value.max_output_tokens, 1, 8192),
  };
}
export function parseDeveloperAgentRequest(method, params, body) {
  for (const key of params.keys())
    if (!["id", "version"].includes(key) || params.getAll(key).length !== 1) fail();
  if (method === "POST") {
    if ([...params.keys()].length) fail();
    const update = body?.operation === "update";
    if (!update && body?.operation !== "create") fail();
    exact(body, ["operation", "id", "definition", ...(update ? ["expected_version"] : [])]);
    return {
      operation: body.operation,
      input: {
        id: id(body.id),
        definition: definition(body.definition),
        ...(update ? { expected_version: integer(body.expected_version, 1, 19) } : {}),
      },
    };
  }
  const agentId = params.get("id");
  const version = params.get("version");
  if (method === "GET") {
    if (agentId === null) {
      if (version !== null) fail();
      return { operation: "list", input: {} };
    }
    if (version !== null && !/^(?:[1-9]|1[0-9]|20)$/.test(version)) fail();
    return {
      operation: "get",
      input: { id: id(agentId), ...(version !== null ? { version: Number(version) } : {}) },
    };
  }
  if (method === "DELETE" && agentId !== null && version === null)
    return { operation: "delete", input: { id: id(agentId) } };
  fail();
}
export function parseDeveloperAgentTurn(value) {
  exact(value, [
    "agent_id",
    "version",
    "input",
    ...(value?.skills === undefined ? [] : ["skills"]),
    ...(value?.conversation === undefined ? [] : ["conversation"]),
    ...(value?.web_search_calls === undefined ? [] : ["web_search_calls"]),
  ]);
  let conversation;
  if (value.conversation !== undefined) {
    try {
      conversation = developerConversationReference("responses", {
        input: value.input,
        conversation: value.conversation,
      }).reference;
    } catch {
      fail();
    }
  }
  return {
    agent_id: id(value.agent_id),
    version: integer(value.version, 1, 20),
    input: text(value.input, 16000),
    ...(value.skills === undefined ? {} : { skills: parseDeveloperSkillReferences(value.skills) }),
    ...(conversation ? { conversation } : {}),
    ...(value.web_search_calls === undefined
      ? {}
      : { web_search_calls: integer(value.web_search_calls, 1, 3) }),
  };
}
// Only the authenticated, immutable definition determines the provider request.
export function expandDeveloperAgentTurn(turn, saved) {
  if (saved?.id !== turn.agent_id || saved.version !== turn.version)
    throw new Error("developer_agent_conflict");
  const config = definition(saved.definition);
  return {
    model: config.model,
    instructions: config.instructions,
    input: turn.input,
    max_output_tokens: config.max_output_tokens,
    stream: false,
    ...(turn.conversation ? { conversation: turn.conversation } : {}),
    ...(turn.web_search_calls === undefined
      ? {}
      : {
          tools: [{ type: "web_search", search_context_size: "low" }],
          tool_choice: "required",
          max_tool_calls: integer(turn.web_search_calls, 1, 3),
        }),
  };
}

// Validate the private RPC receipt before returning it or using its definition
// to authorize provider execution. Only the database can establish ownership;
// the receipt must also match the project, resource ID and requested revision.
export function projectDeveloperAgentReceipt(operation, input, row, projectId, ownerId) {
  const unavailable = () => {
    throw new Error("developer_agent_unavailable");
  };
  const isObject = (value) => value && typeof value === "object" && !Array.isArray(value);
  const validId = (value) => typeof value === "string" && uuid.test(value);
  const validVersion = (value) => Number.isSafeInteger(value) && value >= 1 && value <= 20;
  const validDate = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
  const inScope = (value) =>
    (!Object.hasOwn(value, "owner_id") || value.owner_id === ownerId) &&
    (!Object.hasOwn(value, "project_id") || value.project_id === projectId);
  if (!isObject(row) || !validId(projectId) || !inScope(row)) unavailable();
  if (operation === "list") {
    if (row.object !== "list" || !Array.isArray(row.data) || row.data.length > 20) unavailable();
    const seen = new Set();
    const data = row.data.map((item) => {
      if (
        !isObject(item) ||
        !inScope(item) ||
        !validId(item.id) ||
        seen.has(item.id) ||
        !validVersion(item.version) ||
        !validDate(item.created_at)
      )
        unavailable();
      let config;
      try {
        config = definition({
          name: item.name,
          model: item.model,
          instructions: "List metadata",
          max_output_tokens: 1,
        });
      } catch {
        unavailable();
      }
      seen.add(item.id);
      return {
        id: item.id,
        version: item.version,
        created_at: item.created_at,
        name: config.name,
        model: config.model,
      };
    });
    return { object: "list", data };
  }
  if (!validId(input.id) || row.id !== input.id) unavailable();
  if (operation === "delete") {
    if (row.deleted !== true) unavailable();
    return { id: row.id, deleted: true };
  }
  if (
    !["create", "update", "get"].includes(operation) ||
    row.object !== "agent.definition" ||
    row.project_id !== projectId ||
    !validVersion(row.version) ||
    !validDate(row.created_at) ||
    (operation === "create" && row.version !== 1) ||
    (operation === "update" && row.version !== input.expected_version + 1) ||
    (operation === "get" && input.version !== undefined && row.version !== input.version)
  )
    unavailable();
  let config;
  try {
    config = definition(row.definition);
  } catch {
    unavailable();
  }
  if (
    operation !== "get" &&
    (!isObject(input.definition) ||
      Object.keys(config).some((key) => config[key] !== input.definition[key]))
  )
    unavailable();
  return {
    object: "agent.definition",
    id: row.id,
    project_id: projectId,
    version: row.version,
    created_at: row.created_at,
    definition: config,
  };
}
