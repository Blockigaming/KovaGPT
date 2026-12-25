import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DEVELOPER_ENDPOINTS } from "../../src/lib/developer-reference.mjs";
import { developerOpenApi } from "../../src/lib/developer-openapi.mjs";
import { developerEndpointContract } from "../../src/lib/developer-endpoint-contract.mjs";
import {
  developerResourceSections,
  resourceConsoleExample,
  resourceConsoleRequest,
  resourceConsoleMaySpend,
  resourceConsoleRequiresConfirmation,
} from "../../src/lib/pricing/developer-resource-console.mjs";
import { parseDeveloperUploadRequest } from "../../src/lib/pricing/developer-upload-policy.mjs";
import { parseDeveloperPromptRequest } from "../../src/lib/pricing/developer-prompt-policy.mjs";
import { parseDeveloperSkillRequest } from "../../src/lib/pricing/developer-skill-policy.mjs";
import { parseDeveloperConversationRequest } from "../../src/lib/pricing/developer-conversation-policy.mjs";
const id = "11111111-1111-4111-8111-111111111111";
const newId = () => id;
const spec = developerOpenApi();

test("all registered methods expose the current response, request, auth and error schemas with examples", () => {
  let count = 0;
  for (const endpoint of DEVELOPER_ENDPOINTS) {
    const rows = developerEndpointContract(endpoint.path);
    assert.deepEqual(
      rows.map((row) => row.method),
      endpoint.methods,
    );
    for (const row of rows) {
      assert.deepEqual(row.contract, spec.paths[endpoint.path][row.method.toLowerCase()]);
      assert.ok(row.examples.length);
      for (const example of row.examples) {
        count++;
        assert.equal(example.method, row.method);
        assert.equal(example.path.split("?")[0], endpoint.path);
        assert.equal(example.headers.Authorization, "Bearer PROJECT_API_KEY");
        assert.doesNotMatch(JSON.stringify(example), /kova_[0-9a-f-]{36}_[A-Za-z0-9_-]{43}/);
      }
      const schema = row.contract.requestBody?.content["application/json"]?.schema;
      if (!schema) continue;
      for (const variant of schema.oneOf ?? schema.anyOf ?? [schema]) {
        const examples = row.examples.filter(
          (e) =>
            e.body &&
            (variant.required ?? []).every((k) => Object.hasOwn(e.body, k)) &&
            (!variant.properties?.operation ||
              e.body.operation === variant.properties.operation.enum[0]),
        );
        assert.ok(examples.length, row.contract.operationId);
        for (const e of examples)
          if (Object.hasOwn(e.body, "maximum_charge")) assert.equal(e.body.maximum_charge, 0);
      }
    }
  }
  assert.ok(count >= 120);
  assert.throws(() => developerEndpointContract("/api/v1/unknown"));
});

test("all resource actions have local examples, without live credentials or charge authorization", () => {
  for (const [section, config] of Object.entries(developerResourceSections)) {
    for (const action of Object.keys(config.actions)) {
      const example = resourceConsoleExample(section, action, newId);
      const draft = JSON.parse(example.draft);
      assert.deepEqual(Object.keys(draft), Object.keys(config.actions[action].fields));
      assert.doesNotMatch(example.draft, /kova_[0-9a-f-]{36}_[A-Za-z0-9_-]{43}/);
      if (resourceConsoleMaySpend(section, action)) {
        assert.ok(resourceConsoleRequiresConfirmation(section, action));
        assert.ok(example.prerequisites.some((p) => p.includes("No charge")));
        if (Object.hasOwn(draft, "maximum_charge")) assert.equal(draft.maximum_charge, 0);
      }
    }
  }
});

test("private local examples pass actual request validators and upload bytes match the declared digest", () => {
  const parse = (section, action, policy, amend = (v) => v) => {
    const example = resourceConsoleExample(section, action, newId);
    const draft = amend(JSON.parse(example.draft));
    const req = resourceConsoleRequest(section, action, JSON.stringify(draft));
    return policy(req.method, new URLSearchParams(), JSON.parse(req.body));
  };
  for (const [section, policy] of [
    ["prompts", parseDeveloperPromptRequest],
    ["skills", parseDeveloperSkillRequest],
    ["conversations", parseDeveloperConversationRequest],
  ]) {
    assert.equal(parse(section, "create", policy).operation, "create");
  }
  const upload = parse("uploads", "create", parseDeveloperUploadRequest).input;
  const append = parse("uploads", "append", parseDeveloperUploadRequest, (draft) => ({
    ...draft,
    id,
  })).input;
  const bytes = Buffer.from(append.data, "base64");
  assert.equal(bytes.length, upload.total_bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), upload.sha256);
});

test("example loading remains a local draft action and documentation rendering is lazy", async () => {
  const panel = await readFile(
    new URL("../../src/components/DeveloperResourcePanel.tsx", import.meta.url),
    "utf8",
  );
  const handler = panel.slice(
    panel.indexOf("const example = resourceConsoleExample"),
    panel.indexOf("Load local example"),
  );
  assert.match(handler, /setConfirmed\(false\)/);
  assert.match(handler, /retry\.current = null/);
  assert.doesNotMatch(handler, /fetch\(|\brun\(/);
  const route = await readFile(
    new URL("../../src/routes/developers.$docSlug.tsx", import.meta.url),
    "utf8",
  );
  assert.match(route, /await import\("@\/lib\/developer-endpoint-contract\.mjs"\)/);
});
