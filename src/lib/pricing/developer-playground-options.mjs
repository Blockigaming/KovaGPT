export function parseDeveloperPlaygroundOptions(raw) {
  if (typeof raw !== "string" || raw.length > 32768)
    throw new Error("Advanced request options are too large.");
  if (!raw.trim()) return {};
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Advanced request options must be valid JSON.");
  }
  const allowed = [
    "instructions",
    "text",
    "tools",
    "tool_choice",
    "parallel_tool_calls",
    "max_tool_calls",
    "file_ids",
  ];
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new Error("Advanced options contain an unsupported field.");
  return value;
}

// Agent configuration comes exclusively from immutable, scoped server resources.
// Do not let a model picker or arbitrary advanced JSON override it.
import { parseDeveloperAgentTurn } from "./developer-agent-policy.mjs";
export function developerPlaygroundAgentInput(fields) {
  const {
    agentId,
    version,
    prompt,
    conversationId,
    revision,
    skills,
    webSearchCalls = "",
  } = fields;
  if (!/^(?:[1-9]|1[0-9]|20)$/.test(version))
    throw new Error("Select an agent version from 1 to 20.");
  const input = { agent_id: agentId.trim(), version: Number(version), input: prompt };
  if (conversationId.trim()) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(revision))
      throw new Error("Enter the current conversation revision.");
    input.conversation = { id: conversationId.trim(), revision: Number(revision) };
  }
  if (webSearchCalls !== "") {
    if (!/^[1-3]$/.test(webSearchCalls)) throw new Error("Select one to three web search calls.");
    input.web_search_calls = Number(webSearchCalls);
  }
  if (skills.trim()) {
    try {
      input.skills = JSON.parse(skills);
    } catch {
      throw new Error("Skill references must be valid JSON.");
    }
  }
  return parseDeveloperAgentTurn(input);
}

// Samples only populate local controls. They never contain credentials,
// authorize a request, select a provider price, or automatically dispatch.
export const developerPlaygroundExamples = Object.freeze({
  responses: { prompt: "Summarize the difference between a list and a set in one sentence." },
  streaming: { prompt: "Explain how a checksum helps verify a file, in two sentences." },
  "agent-turns": {
    prompt: "Summarize the supplied context in three bullet points.",
    prerequisite: "Select an existing agent ID and immutable version first.",
  },
  images: { prompt: "A simple blue geometric lighthouse illustration on a white background." },
  embeddings: { prompt: "An example document about database indexing." },
  moderations: { prompt: "This is a neutral example sentence for classification." },
  search: { prompt: "What is the purpose of the HTTP Retry-After header?" },
  analysis: { prompt: "Calculate the mean of 4, 8, and 12, and show the result." },
  browser: {
    prompt: "",
    prerequisite:
      "Enter an HTTPS URL on an approved origin; the example cannot select an approved destination for you.",
  },
  "audio/speech": { prompt: "This is a short synthetic speech example." },
  realtime: { prompt: "Say hello in a single short sentence." },
  "audio/transcriptions": {
    prompt: "",
    prerequisite: "Select a permitted 16 kHz mono PCM WAV recording (0.1–20 seconds).",
  },
  "audio/translations": {
    prompt: "",
    prerequisite:
      "Select a permitted 24 kHz mono PCM16 recording in exact 200 ms frames (0.2–10 seconds).",
  },
});
