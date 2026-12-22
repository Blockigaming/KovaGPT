import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";

const source = ts.transpileModule(readFileSync("src/routes/api/push.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";

function fixture() {
  const writes = [];
  let auth = { userId: owner };
  let csrf = null;
  let rate = { allowed: true };
  const exports = {};
  const deps = {
    "@tanstack/react-router": { createFileRoute: () => (options) => options },
    zod: { z },
    "@/lib/api-auth.server": { requireVerifiedUser: async () => auth },
    "@/lib/http-security.server": { rejectCrossSiteRequest: () => csrf },
    "@/lib/endpoint-reliability.mjs": { readResponseBytesBounded },
    "@/lib/distributed-rate-limit.server": { consumeApplicationRateLimit: async () => rate },
    "@/lib/pwa/push.server": {
      pushStatus: async () => ({ appleReady: true }),
      subscribePush: async (...args) => {
        writes.push(args);
        return { id: other, revision: 1, deviceSecret: "s".repeat(43) };
      },
      pushRpc: async () => {
        throw Error("Unexpected RPC");
      },
      setPushQuietHours: async () => {
        throw Error("Unexpected preference change");
      },
    },
  };
  vm.runInNewContext(source, {
    exports,
    require(name) {
      assert.ok(name in deps, `Unexpected import ${name}`);
      return deps[name];
    },
    Response,
    Request,
    URL,
    TextDecoder,
  });
  const send = (data) =>
    exports.Route.server.handlers.POST({
      request: new Request("https://kovagpt.com/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://kovagpt.com" },
        body: JSON.stringify(data),
      }),
    });
  return {
    writes,
    send,
    setAuth: (value) => {
      auth = value;
    },
    setCsrf: (value) => {
      csrf = value;
    },
    setRate: (value) => {
      rate = value;
    },
  };
}

const valid = { action: "subscribe_apple", expectedUserId: owner, token: "ab".repeat(32) };

test("Apple push registration writes only the verified user's subscription", async () => {
  const f = fixture();
  const response = await f.send(valid);
  assert.equal(response.status, 200);
  assert.deepEqual(f.writes, [[owner, valid.token, "apple"]]);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("Apple registration rejects another owner, unauthenticated requests and CSRF", async () => {
  const f = fixture();
  assert.equal((await f.send({ ...valid, expectedUserId: other })).status, 409);
  f.setAuth(new Response(null, { status: 401 }));
  assert.equal((await f.send(valid)).status, 401);
  f.setAuth({ userId: owner });
  f.setCsrf(new Response(null, { status: 403 }));
  assert.equal((await f.send(valid)).status, 403);
  assert.deepEqual(f.writes, []);
});

test("Apple registration bounds tokens, disallows client account/environment overrides and honors rate limits", async () => {
  const f = fixture();
  for (const data of [
    { ...valid, token: "invalid" },
    { ...valid, token: "ab".repeat(257) },
    { ...valid, environment: "production" },
    { ...valid, userId: other },
  ])
    assert.equal((await f.send(data)).status, 400);
  f.setRate({ allowed: false, status: "limited" });
  assert.equal((await f.send(valid)).status, 429);
  f.setRate({ allowed: false, status: "unavailable" });
  assert.equal((await f.send(valid)).status, 503);
  assert.deepEqual(f.writes, []);
});
