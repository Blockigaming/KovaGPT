import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";

const secret = "test-only-apple-revocation-worker-secret-".repeat(2);

async function fixture({ configuredSecret = secret, workerFailure = false } = {}) {
  const calls = [],
    envNames = [];
  const key = crypto.randomUUID();
  const mocks = {
    createFileRoute: () => (configuration) => configuration,
    timingSafeEqualText: (actual, expected) => actual === expected,
    readResponseBytesBounded,
    runtimeEnv: (name) => {
      envNames.push(name);
      return name === "KOVA_APPLE_REVOCATION_WORKER_SECRET" ? configuredSecret : undefined;
    },
    runAppleRevocationBatch: async (signal) => {
      assert.ok(signal instanceof AbortSignal);
      assert.equal(signal.aborted, false);
      calls.push("worker");
      if (workerFailure) throw new Error("private revocation transport detail");
      return { revoked: 1 };
    },
  };
  const source = stripTypeScriptTypes(
    await readFile("src/routes/api/internal/apple-revocations.ts", "utf8"),
  ).replace(/^import[\s\S]*?;\n/gmu, "");
  globalThis[key] = mocks;
  let Route;
  try {
    ({ Route } = await import(
      "data:text/javascript;base64," +
        Buffer.from(
          `const {${Object.keys(mocks).join(",")}}=globalThis[${JSON.stringify(key)}];\n${source}`,
        ).toString("base64") +
        "#" +
        key
    ));
  } finally {
    delete globalThis[key];
  }
  return {
    calls,
    envNames,
    run: ({ token = secret, body, headers = {}, query = "" } = {}) =>
      Route.server.handlers.POST({
        request: new Request("https://kova.example/api/internal/apple-revocations" + query, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, ...headers },
          ...(body === undefined ? {} : { body, duplex: "half" }),
        }),
      }),
  };
}

test("Apple revocation worker uses only its dedicated configured secret", async () => {
  for (const configuredSecret of [null, "short"]) {
    const f = await fixture({ configuredSecret });
    assert.equal((await f.run()).status, 503);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.envNames, ["KOVA_APPLE_REVOCATION_WORKER_SECRET"]);
  }
  const f = await fixture();
  assert.equal((await f.run({ token: "wrong" })).status, 401);
  assert.deepEqual(f.calls, []);
});

test("Apple revocation worker accepts bodyless and genuinely empty adapter streams", async () => {
  for (const headers of [{}, { "Content-Length": "0" }]) {
    for (const streamed of [false, true]) {
      const f = await fixture();
      const body = streamed
        ? new ReadableStream({
            start(controller) {
              controller.close();
            },
          })
        : undefined;
      const response = await f.run({ body, headers });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { revoked: 1 });
      assert.deepEqual(f.calls, ["worker"]);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    }
  }
});

test("Apple revocation worker rejects bytes despite missing or misleading Content-Length", async () => {
  for (const content of [" ", "{}", "\uFEFF"]) {
    for (const headers of [{}, { "Content-Length": "0" }]) {
      const f = await fixture();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(content));
          controller.close();
        },
      });
      assert.equal((await f.run({ body, headers })).status, 400);
      assert.deepEqual(f.calls, []);
    }
  }
  const declared = await fixture();
  assert.equal((await declared.run({ headers: { "Content-Length": "1" } })).status, 400);
  assert.deepEqual(declared.calls, []);
});

test("Apple revocation worker rejects failed streams and caller-selected query options", async () => {
  const f = await fixture();
  const response = await f.run({
    body: new ReadableStream({
      start(controller) {
        controller.error(new Error("private adapter failure"));
      },
    }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "arguments_not_supported" });
  assert.deepEqual(f.calls, []);
  const query = await fixture();
  assert.equal((await query.run({ query: "?limit=10" })).status, 400);
  assert.deepEqual(query.calls, []);
});

test("Apple revocation worker reports retryable uncertainty without private errors or completion claims", async () => {
  const f = await fixture({ workerFailure: true });
  const response = await f.run();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "worker_unavailable" });
  assert.deepEqual(f.calls, ["worker"]);
});
