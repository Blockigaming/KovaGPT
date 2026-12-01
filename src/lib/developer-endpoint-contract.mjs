import { developerOpenApi } from "./developer-openapi.mjs";

// Documentation templates, never an executable request or a signed credential.
const exampleId = "11111111-1111-4111-8111-111111111111";
const queryExamples = {
  models: ["", "?id=DISCOVERED_MODEL"],
  usage: ["?limit=10&offset=0", "?id=REQUEST_ID"],
  files: ["?page=0", "?id=FILE_ID"],
  "vector-stores": [
    "",
    "?id=STORE_ID",
    "?id=STORE_ID&entries=true&page=0",
    "?id=STORE_ID&entry_id=example-entry",
  ],
  conversations: [
    "",
    "?page=0",
    "?id=CONVERSATION_ID",
    "?id=CONVERSATION_ID&item_id=ITEM_ID",
    "?id=CONVERSATION_ID&page=0&revision=0",
  ],
  agents: ["", "?id=AGENT_ID", "?id=AGENT_ID&version=1"],
  "agent-turns": ["?batch_id=BATCH_ID&id=RUN_ID", "?mode=run&id=RUN_ID"],
  skills: ["", "?id=SKILL_ID", "?id=SKILL_ID&version=1"],
  prompts: ["", "?id=PROMPT_ID", "?id=PROMPT_ID&version=1"],
  uploads: ["", "?id=UPLOAD_ID"],
  webhooks: ["", "?id=WEBHOOK_ID", "?id=WEBHOOK_ID&deliveries=true"],
  batches: ["", "?id=BATCH_ID", "?id=BATCH_ID&item_id=ITEM_ID"],
  automations: ["", "?id=SCHEDULE_ID", "?id=SCHEDULE_ID&item_id=ITEM_ID"],
  "research-runs": ["", "?id=RUN_ID"],
  "response-jobs": ["", "?id=JOB_ID"],
  "realtime-sessions": ["?id=SESSION_ID"],
  "browser-sessions": ["?id=SESSION_ID"],
  "mcp-connections": [""],
};

function exampleValue(schema, field, nextId) {
  if (schema.oneOf || schema.anyOf)
    return exampleValue((schema.oneOf ?? schema.anyOf)[0], field, nextId);
  if (Object.hasOwn(schema, "const")) return schema.const;
  if (schema.enum) return schema.enum[0];
  if (schema.type === "object")
    return Object.fromEntries(
      (schema.required ?? []).map((key) => [
        key,
        exampleValue(schema.properties[key], key, nextId),
      ]),
    );
  if (schema.type === "array")
    return Array.from({ length: schema.minItems ?? 1 }, () =>
      exampleValue(schema.items, field, nextId),
    );
  if (schema.format === "uuid") return nextId();
  if (schema.format === "date-time") return "REPLACE_WITH_FUTURE_UTC_TIME";
  if (schema.format === "uri") return "https://example.invalid/replace-with-approved-url";
  if (schema.type === "integer" || schema.type === "number") {
    if (field === "maximum_charge") return 0; // deliberately not an authorization
    if (field === "total_bytes") return 6;
    if (
      field === "max_output_tokens" ||
      field === "max_tokens" ||
      field === "max_completion_tokens"
    )
      return Math.min(256, schema.maximum ?? 256);
    if (field === "vector") return 1;
    return schema.minimum ?? 1;
  }
  if (schema.type === "boolean") return false;
  if (schema.type === "string") {
    if (field === "model") return "DISCOVERED_MODEL";
    if (field === "quote_token") return "SIGNED_QUOTE_FROM_EXACT_INPUT";
    if (field === "screenshot" || field === "image")
      return "data:image/png;base64,REPLACE_WITH_APPROVED_PNG";
    if (field === "audio")
      return schema.pattern
        ? "data:audio/wav;base64,REPLACE_WITH_VALID_WAV"
        : "REPLACE_WITH_VALID_PCM16_BASE64";
    if (field === "filename") return "example.txt";
    if (field === "sha256")
      return "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03";
    if (field === "data") return "aGVsbG8K";
    if (field === "currency") return "REPLACE_WITH_QUOTE_CURRENCY";
    if (field === "size") return "1024x1024";
    if (field === "tool") return "DELEGATED_READ_TOOL";
    if (field === "name" || field === "entry_id") return "example";
    return "Example text";
  }
  throw new Error("Unrecognized request example schema for " + field);
}

export function developerEndpointContract(path) {
  const methods = developerOpenApi().paths[path];
  if (!methods) throw new Error("Unknown API reference endpoint");
  const key = path.slice("/api/v1/".length);
  return Object.entries(methods).map(([method, contract]) => {
    const schema = contract.requestBody?.content["application/json"]?.schema;
    const examples = [];
    const headers = { Authorization: "Bearer PROJECT_API_KEY" };
    for (const parameter of contract.parameters ?? []) {
      if (parameter.in === "header")
        headers[parameter.name] =
          parameter.name === "X-Kova-Quote" ? "SIGNED_QUOTE_FROM_EXACT_INPUT" : "STABLE_RETRY_KEY";
    }
    if (schema) {
      const variants = schema.oneOf ?? schema.anyOf ?? [schema];
      for (const variant of variants) {
        // The quote examples mirror the supported nested input branches.
        const inputVariants =
          key === "quotes"
            ? (variant.properties.input.oneOf ?? [variant.properties.input])
            : [null];
        for (const input of inputVariants) {
          let counter = 0;
          const nextId = () => "11111111-1111-4111-8111-" + String(++counter).padStart(12, "0");
          const selected = input
            ? { ...variant, properties: { ...variant.properties, input } }
            : variant;
          const body = exampleValue(selected, "body", nextId);
          const durableAgent =
            key === "agent-turns" && ["create", "cancel"].includes(body.operation);
          examples.push({
            method: method.toUpperCase(),
            path: durableAgent ? path + "?mode=run" : path,
            headers: {
              ...(durableAgent ? { Authorization: headers.Authorization } : headers),
              "Content-Type": "application/json",
            },
            body,
          });
        }
      }
      if (key === "files")
        examples.push({
          method: "POST",
          path,
          headers,
          multipart: {
            file: "Local UTF-8 example.txt (let the HTTP client encode multipart boundaries)",
          },
        });
    } else {
      const queries =
        method === "delete"
          ? key === "vector-stores"
            ? ["?id=STORE_ID", "?id=STORE_ID&entry_id=example-entry"]
            : ["?id=" + exampleId]
          : (queryExamples[key] ?? [""]);
      for (const query of queries)
        examples.push({ method: method.toUpperCase(), path: path + query, headers });
    }
    return { method: method.toUpperCase(), contract, examples };
  });
}
