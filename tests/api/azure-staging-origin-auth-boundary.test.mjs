import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { authHttp } from "../helpers/kova-auth-http.mjs";
import { rejectCrossSiteRequest } from "../../src/lib/http-security.server.ts";
import {
  enforceAzureProductionOriginBoundary,
  normalizeAzureProductionRequest,
} from "../../src/lib/origin-boundary.server.ts";
import { adSenseCsp, createCspNonce } from "../../src/lib/adsense-csp.mjs";

const origin = "https://ca-kovagpt-staging.fixture.eastus.azurecontainerapps.io";
const authority = new URL(origin).host;
const environment = { AZURE_ENVIRONMENT: "staging", KOVA_STAGING_PUBLIC_ORIGIN: origin };
const compiled = ts.transpileModule(readFileSync("src/server.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// Real outer fetch, both CSRF checks, memory route, and anonymous auth admission.
// Backend clients and unrelated memory dependencies must never be reached.
function fixture({ env = environment, downstream } = {}) {
  const unexpected = () => assert.fail("Anonymous requests must not reach Auth, data or providers");
  const auth = authHttp({
    mode: "supabase",
    env: {},
    modules: {
      "@tanstack/react-router": { createFileRoute: () => (options) => options },
      "@supabase/supabase-js": { createClient: unexpected },
      "@/lib/billing-entitlement.server": { resolveEffectiveBillingTier: unexpected },
      "@/lib/chat-summary.server": { beginChatMemoryWrite: unexpected },
      "@/lib/chat-summary-policy.server.mjs": {},
      "@/lib/memory-tier-policy.mjs": {},
      "@/lib/account-memory-summary.mjs": {},
      "@/lib/account-memory-summary.server": {},
      "@/lib/supabase-loose": { loose: unexpected },
    },
  });
  auth.loadModule("@/lib/api-auth.server", "src/lib/api-auth.server.ts");
  const route = auth.loadModule("memory-route", "src/routes/api/memory.ts").Route;
  const seen = [];
  const logs = [];
  const module = { exports: {} };
  const modules = {
    "./lib/error-page": { renderErrorPage: () => "Fixture error" },
    "./lib/http-security.server": { rejectCrossSiteRequest },
    "./lib/azure-runtime-env.server": { validateAzureRuntimeEnv: () => {} },
    "./lib/origin-boundary.server": {
      enforceAzureProductionOriginBoundary: (request) =>
        enforceAzureProductionOriginBoundary(request, env),
      normalizeAzureProductionRequest: (request) => normalizeAzureProductionRequest(request, env),
    },
    "./lib/runtime-env.server": {
      withRuntimeBindings: (_env, operation) => operation(),
      runtimeEnv: () => undefined,
    },
    "./lib/adsense-csp.mjs": { adSenseCsp, createCspNonce },
    "@tanstack/react-start/server-entry": {
      default: {
        async fetch(request) {
          seen.push(request);
          return downstream
            ? downstream(request)
            : route.server.handlers[request.method]({ request });
        },
      },
    },
  };
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    process: { env },
    URL,
    Headers,
    Request,
    Response,
    console: { error: (...args) => logs.push(args) },
    require(name) {
      assert.ok(Object.hasOwn(modules, name), `Unexpected server dependency: ${name}`);
      return modules[name];
    },
  });
  return { server: module.exports.default, auth, seen, logs };
}

function incoming({ path = "/api/memory", url, headers = {}, omitHeaders = [], ...options } = {}) {
  const request = new Request(url ?? `http://${authority}${path}`, {
    method: "POST",
    body: "{}",
    ...options,
    headers: { host: authority, "x-forwarded-proto": "https", origin, ...headers },
  });
  for (const name of omitHeaders) request.headers.delete(name);
  return request;
}

test("Azure staging memory POST with public HTTPS Origin reaches the actual anonymous 401", async () => {
  const f = fixture();
  const request = incoming();
  assert.equal(request.headers.has("sec-fetch-site"), false);
  const response = await f.server.fetch(request, {}, {});
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Unauthorized" });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(f.seen.length, 1);
  assert.equal(f.seen[0].url, `${origin}/api/memory`);
  assert.equal(f.seen[0].headers.get("origin"), origin);
  assert.deepEqual(f.auth.calls, []);
  assert.deepEqual(f.auth.limits, []);
  assert.deepEqual(f.logs, []);
});

for (const [label, headers, message, reachedRoute] of [
  ["foreign Origin", { origin: "https://evil.example" }, "Cross-site request blocked", false],
  ["opaque Origin", { origin: "null" }, "Cross-site request blocked", false],
  [
    "cross-site fetch metadata",
    { "sec-fetch-site": "cross-site" },
    "Cross-site request blocked",
    false,
  ],
  [
    "foreign Origin with a claimed same-origin header",
    { origin: "https://evil.example", "sec-fetch-site": "same-origin" },
    "Cross-site memory changes are not allowed.",
    true,
  ],
]) {
  test(`staging normalization retains rejection of ${label}`, async () => {
    const f = fixture();
    const response = await f.server.fetch(incoming({ headers }), {}, {});
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: message });
    assert.equal(f.seen.length, Number(reachedRoute));
    assert.deepEqual(f.auth.calls, []);
    assert.deepEqual(f.auth.limits, []);
  });
}

for (const [label, options, env] of [
  ["different request authority", { url: "http://other.example/api/memory" }],
  ["different request port", { url: `http://${authority}:8080/api/memory` }],
  ["different Host", { headers: { host: "other.example" } }],
  ["different forwarded host", { headers: { "x-forwarded-host": "other.example" } }],
  ["forwarded-host chain", { headers: { "x-forwarded-host": `${authority}, other.example` } }],
  ["untrusted forwarded protocol", { headers: { "x-forwarded-proto": "http" } }],
  ["forwarded-protocol chain", { headers: { "x-forwarded-proto": "https, http" } }],
  ["missing forwarded protocol", { omitHeaders: ["x-forwarded-proto"] }],
  ["development environment", {}, { ...environment, AZURE_ENVIRONMENT: "development" }],
  ["missing environment", {}, { KOVA_STAGING_PUBLIC_ORIGIN: origin }],
  ["missing configured origin", {}, { AZURE_ENVIRONMENT: "staging" }],
  [
    "non-HTTPS configured origin",
    {},
    { ...environment, KOVA_STAGING_PUBLIC_ORIGIN: `http://${authority}` },
  ],
  [
    "noncanonical configured origin",
    {},
    { ...environment, KOVA_STAGING_PUBLIC_ORIGIN: `${origin}/` },
  ],
  [
    "different configured port",
    {},
    { ...environment, KOVA_STAGING_PUBLIC_ORIGIN: `${origin}:444` },
  ],
]) {
  test(`staging normalization preserves the ${label} guard`, async () => {
    const f = fixture({ env });
    const response = await f.server.fetch(incoming(options), {}, {});
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "Cross-site request blocked" });
    assert.equal(f.seen.length, 0);
    assert.deepEqual(f.auth.calls, []);
  });
}

test("production origin enforcement still runs before staging normalization", async () => {
  const f = fixture({ env: { ...environment, AZURE_ENVIRONMENT: "production" } });
  const response = await f.server.fetch(incoming(), {}, {});
  assert.equal(response.status, 403);
  assert.equal(await response.text(), "Forbidden");
  assert.equal(f.seen.length, 0);
});

test("an already-HTTPS staging request is passed through unchanged", async () => {
  const f = fixture();
  const request = incoming({ url: `${origin}/api/memory` });
  const response = await f.server.fetch(request, {}, {});
  assert.equal(response.status, 401);
  assert.equal(f.seen[0], request);
});

test("normalization covers other staging application paths and preserves the request target", async () => {
  for (const path of [
    "/api/chat?model=argon",
    "/api/settings",
    "/api/integrations/status",
    "/memory?view=account",
  ]) {
    const f = fixture({ downstream: () => new Response("Reached application") });
    const response = await f.server.fetch(incoming({ path }), {}, {});
    assert.equal(response.status, 200);
    assert.equal(f.seen[0].url, `${origin}${path}`);
  }
});

test("staging normalization preserves streamed body, credentials and cancellation", async () => {
  const body =
    '{"operation":"save_account_summary","text":"Synthetic regression","expectedVersion":null}';
  const controller = new AbortController();
  const f = fixture({
    downstream: async (request) => {
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("authorization"), "Bearer synthetic-fixture");
      assert.equal(request.headers.get("x-kova-owner"), "synthetic-owner");
      assert.equal(request.headers.get("origin"), origin);
      assert.equal(await request.text(), body);
      return new Response("Preserved");
    },
  });
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body.slice(0, 30)));
      controller.enqueue(new TextEncoder().encode(body.slice(30)));
      controller.close();
    },
  });
  const response = await f.server.fetch(
    incoming({
      body: stream,
      duplex: "half",
      signal: controller.signal,
      headers: { authorization: "Bearer synthetic-fixture", "x-kova-owner": "synthetic-owner" },
    }),
    {},
    {},
  );
  assert.equal(response.status, 200);
  assert.equal(f.seen[0].signal.aborted, false);
  controller.abort("fixture-cancelled");
  assert.equal(f.seen[0].signal.aborted, true);
  assert.equal(f.seen[0].signal.reason, "fixture-cancelled");
});
