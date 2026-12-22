import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  createOpenAiServices,
  OpenAiServiceError,
} from "../../src/lib/ai/openai-services.server.mjs";
import { hostedChatResult } from "../../src/lib/ai/hosted-chat-result.mjs";

async function fixture({ uploadFailure } = {}) {
  const events = [];
  const client = {
    files: {
      create: async () => {
        events.push("upload");
        if (uploadFailure) throw uploadFailure;
        return { id: "file-owned" };
      },
      delete: async () => events.push("delete-file"),
    },
    vectorStores: {
      create: async () => ({ id: "vs_owned" }),
      delete: async () => events.push("delete-store"),
      files: { createAndPoll: async () => ({ status: "completed" }) },
    },
    responses: {
      create: async () => ({
        status: "completed",
        output: [
          { type: "file_search_call", status: "completed" },
          { type: "message", content: [{ type: "output_text", text: "Verified answer" }] },
        ],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };
  const deps = {
    "@/lib/runtime-env.server": {
      runtimeEnv: (name) => (name === "KOVA_OPENAI_SERVICES_ENABLED" ? "true" : undefined),
    },
    "./openai-admission-runtime.server": {
      consumeOpenAiApplicationAdmission: async () => {
        events.push("admission");
        return { allowed: true };
      },
    },
    "./openai-service-runtime.server": {
      openAiServices: () => createOpenAiServices({ client, model: "synthetic-model" }),
    },
    "./openai-services.server.mjs": { OpenAiServiceError },
    "./hosted-chat-result.mjs": { hostedChatResult },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(await readFile("src/lib/ai/hosted-chat.server.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      require: (name) => {
        assert.ok(name in deps, `Unexpected import ${name}`);
        return deps[name];
      },
    },
  );
  return {
    events,
    invoke: (question) =>
      exports.hostedChatCompletion(
        {
          model: "synthetic-model",
          max_completion_tokens: 100,
          messages: [{ role: "user", content: question }],
        },
        "file_analysis",
        question,
        "owner",
        new AbortController().signal,
        () => events.push("dispatch"),
      ),
  };
}

test("invalid file questions incur no admission or provider fee before real service validation", async () => {
  const f = await fixture();
  for (const question of ["x".repeat(16001), "", "   "])
    await assert.rejects(
      f.invoke(question),
      (error) => error.message === "invalid_service_input" && error.status === 400,
    );
  assert.deepEqual(f.events, []);
});

test("valid file questions including the boundary dispatch once before the first provider call", async () => {
  for (const question of ["Find the total", "x".repeat(16000)]) {
    const f = await fixture();
    const response = await f.invoke(question);
    assert.match(await response.text(), /Verified answer/);
    assert.deepEqual(f.events, [
      "admission",
      "admission",
      "dispatch",
      "upload",
      "delete-store",
      "delete-file",
    ]);
  }
});

test("a failed provider upload retains its dispatch marker", async () => {
  const failure = new Error("provider unavailable");
  const f = await fixture({ uploadFailure: failure });
  await assert.rejects(f.invoke("Find the total"), (error) => error === failure);
  assert.deepEqual(f.events, ["admission", "admission", "dispatch", "upload"]);
});
