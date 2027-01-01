import assert from "node:assert/strict";
import test from "node:test";
import { parseDeveloperPlaygroundOptions } from "../../src/lib/pricing/developer-playground-options.mjs";

test("advanced options preserve supported request additions", () => {
  assert.deepEqual(parseDeveloperPlaygroundOptions(""), {});
  const input = { instructions: "Concise", tools: [], file_ids: ["fixture"] };
  assert.deepEqual(parseDeveloperPlaygroundOptions(JSON.stringify(input)), input);
});

test("advanced options cannot override protected request fields", () => {
  for (const key of ["model", "input", "stream", "store", "reasoning", "max_output_tokens"]) {
    assert.throws(() => parseDeveloperPlaygroundOptions(JSON.stringify({ [key]: true })));
  }
  for (const input of ["null", "[]", "{", '{"__proto__":{}}', "x".repeat(32769)])
    assert.throws(() => parseDeveloperPlaygroundOptions(input));
});

test("agent playground binds exact agent and optional conversation and skill versions", async () => {
  const { developerPlaygroundAgentInput } =
    await import("../../src/lib/pricing/developer-playground-options.mjs");
  const id = "11111111-1111-4111-8111-111111111111";
  const fields = {
    agentId: id,
    version: "2",
    prompt: "Review",
    conversationId: id,
    revision: "0",
    skills: JSON.stringify([{ id, version: 1 }]),
  };
  assert.deepEqual(developerPlaygroundAgentInput(fields), {
    agent_id: id,
    version: 2,
    input: "Review",
    conversation: { id, revision: 0 },
    skills: [{ id, version: 1 }],
  });
  assert.deepEqual(developerPlaygroundAgentInput({ ...fields, conversationId: "", skills: "" }), {
    agent_id: id,
    version: 2,
    input: "Review",
  });
  for (const patch of [
    { version: "21" },
    { revision: "201" },
    { skills: "{}" },
    { skills: "[" },
    { agentId: "../bad" },
    { prompt: " " },
  ])
    assert.throws(() => developerPlaygroundAgentInput({ ...fields, ...patch }));
});

test("example matrix covers all Playground operations without credentials or execution", async () => {
  const { developerPlaygroundExamples } =
    await import("../../src/lib/pricing/developer-playground-options.mjs");
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(
    new URL("../../src/components/DeveloperPlayground.tsx", import.meta.url),
    "utf8",
  );
  const operations = [...source.matchAll(/<option value="([^"]+)">/g)].map((x) => x[1]);
  for (const operation of Object.keys(developerPlaygroundExamples))
    assert.ok(operations.includes(operation));
  assert.equal(Object.keys(developerPlaygroundExamples).length, 13);
  for (const example of Object.values(developerPlaygroundExamples)) {
    assert.ok(example.prompt || example.prerequisite);
    assert.doesNotMatch(JSON.stringify(example), /kova_[a-f0-9-]{36}_|quoteToken|idempotencyKey/);
  }
  const load = source.slice(
    source.indexOf("const example = developerPlaygroundExamples"),
    source.indexOf("Load example input"),
  );
  assert.doesNotMatch(load, /fetch\(|getQuote\(|\brun\(|request\(/);
  assert.match(load, /resetQuote\(\)/);
});
