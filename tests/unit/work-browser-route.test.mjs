import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as protocol from "../../src/lib/work-execution-protocol.mjs";
import * as cloudRules from "../../src/lib/cloud-browser-rules.mjs";
import * as policy from "../../src/lib/work-browser-policy.mjs";
import * as bodyReader from "../../src/lib/bounded-json.server.mjs";
import * as authSecurity from "../../src/lib/auth-security.mjs";
import { consumeDistributedRateLimit } from "../../src/lib/distributed-rate-limit.mjs";
const owner = crypto.randomUUID(),
  runId = crypto.randomUUID(),
  sessionId = crypto.randomUUID(),
  runner = crypto.randomUUID();
function load(file, modules) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      require: (name) => {
        if (!(name in modules)) throw Error(name);
        return modules[name];
      },
      crypto,
      Date,
      Error,
      Math,
      Number,
      Object,
      Array,
      JSON,
      URL,
      Response,
      Request,
      Headers,
      AbortController,
      AbortSignal,
      TextEncoder,
      TextDecoder,
      structuredClone,
    },
  );
  return exports;
}
function fixture(tier = "plus", enterprise = false) {
  const calls = [];
  let entitlement = true,
    confirmed = true;
  const row = {
    id: runId,
    ownerId: owner,
    runnerId: runner,
    runnerBuild: "a".repeat(40),
    revision: 3,
    status: "paused",
    ...(enterprise ? { request: { organizationId: crypto.randomUUID() } } : {}),
  };
  const db = {
    rpc(name, input) {
      calls.push({ name, input });
      return {
        abortSignal: async () => ({
          data: [
            "finish_work_browser_owner",
            "finish_enterprise_work_browser_owner",
            "check_enterprise_work_browser_owner",
          ].includes(name)
            ? true
            : { sessionId, runId, sequence: 2, expiresAt: Date.now() + 60000 },
          error: null,
        }),
      };
    },
  };
  const caller = { userId: owner, supabaseAdmin: db };
  let currentRules = { sites: [] };
  const preferences = {
    readCloudBrowserRules: async () => currentRules,
    saveCloudBrowserRules: async (_, __, value) => cloudRules.parseCloudBrowserRules(value),
  };
  const server = load("src/lib/work-browser.server.ts", {
    "@/lib/api-auth.server": { getCallerTier: async () => tier },
    "@/lib/enterprise-feature-metering.server": { readEnterpriseExecutionScope: async () => ({}) },
    "@/lib/work-execution.server": {
      getWorkExecution: async (_, id) => {
        calls.push({ name: "getRun" });
        assert.equal(id, runId);
        return row;
      },
      createWorkExecutionRepository: () => ({
        authorize: async () => {
          calls.push({ name: "entitlement" });
          if (!entitlement) throw Error("model unavailable");
        },
      }),
    },
    "@/lib/work-runner.server": {
      workRunnerConfiguration: () => ({ id: runner, build: row.runnerBuild }),
    },
    "@/lib/work-browser-transport.mjs": {
      browserRunnerCapabilities: async () => ({
        available: true,
        protocol: "kova-browser-v1",
        idleTimeoutSeconds: 900,
        origins: ["https://browser-fixture.net"],
      }),
      browserRunnerCommand: async (_, command) => {
        calls.push({ name: "transport", command });
        return { sessionId, runId, sequence: 2, closed: command.operation === "close" };
      },
    },
    "@/lib/work-execution-protocol.mjs": protocol,
    "@/lib/work-browser-policy.mjs": policy,
    "@/lib/cloud-browser-preferences.server.mjs": preferences,
    "@/lib/cloud-browser-rules.mjs": cloudRules,
  });
  const route = load("src/routes/api/work/browser.ts", {
    "@/lib/chat-browser.server": { chatBrowserReadiness: async () => false },
    "@tanstack/react-router": { createFileRoute: () => () => ({}) },
    "@/lib/api-auth.server": {
      requireVerifiedUser: async () => (confirmed ? caller : new Response(null, { status: 401 })),
    },
    "@/lib/auth-security.mjs": authSecurity,
    "@/lib/bounded-json.server.mjs": bodyReader,
    "@/lib/distributed-rate-limit.server": {
      consumeApplicationRateLimit: (input) =>
        consumeDistributedRateLimit({
          ...input,
          backendUrl: "https://backend-fixture.net",
          serviceRoleKey: "offline-service-role",
          hashSecret: "h".repeat(64),
          fetchImpl: async () => Response.json([{ allowed: true, retry_after: 60 }]),
        }),
    },
    "@/lib/work-browser.server": server,
    "@/lib/cloud-browser-preferences.server.mjs": preferences,
  });
  const input = {
    expectedUserId: owner,
    runId,
    sessionId,
    expectedRevision: 3,
    expectedSequence: 1,
    operation: "snapshot",
  };
  const request = (body = input, headers = {}) =>
    new Request("https://app-fixture.net/api/work/browser", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://app-fixture.net",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return {
    calls,
    route,
    server,
    input,
    request,
    setRules: (value) => {
      currentRules = value;
    },
    loseEntitlement: () => (entitlement = false),
    signOut: () => (confirmed = false),
  };
}
test("actual route rejects another principal before reading a run or moving a browser", async () => {
  const f = fixture();
  const response = await f.route.handleWorkBrowser(
    f.request({ ...f.input, expectedUserId: crypto.randomUUID() }),
  );
  assert.equal(response.status, 409);
  assert.equal(f.calls.length, 0);
  const read = await f.route.handleWorkBrowser(
    new Request(
      `https://app-fixture.net/api/work/browser?runId=${runId}&expectedUserId=${crypto.randomUUID()}`,
    ),
  );
  assert.equal(read.status, 409);
  assert.equal(f.calls.length, 0);
});
test("actual route blocks cross-site, unsigned, oversized and unknown-field private commands", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.route.handleWorkBrowser(
        f.request(f.input, { origin: "https://attacker.net", "sec-fetch-site": "cross-site" }),
      )
    ).status,
    403,
  );
  assert.notEqual(
    (await f.route.handleWorkBrowser(f.request({ ...f.input, text: "x".repeat(13000) }))).status,
    200,
  );
  assert.equal(
    (await f.route.handleWorkBrowser(f.request({ ...f.input, operatorToken: "no" }))).status,
    400,
  );
  assert.equal(f.calls.length, 0);
  f.signOut();
  assert.equal((await f.route.handleWorkBrowser(f.request())).status, 401);
});
test("actual server mints a sequence after exact revision admission, then finishes only the acknowledged tuple", async () => {
  const f = fixture();
  const response = await f.route.handleWorkBrowser(f.request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const admission = f.calls.find((v) => v.name === "admit_work_browser_owner");
  assert.equal(admission.input.p_owner, owner);
  assert.equal(admission.input.p_run_revision, 3);
  assert.equal(admission.input.p_sequence, 1);
  const sent = f.calls.find((v) => v.name === "transport").command;
  assert.equal(sent.sequence, 2);
  assert.equal(sent.ownerId, owner);
  assert.ok(!("expectedRevision" in sent));
  assert.equal(f.calls.at(-1).name, "finish_work_browser_owner");
});
test("an owner can revoke an existing browser after model entitlement is lost", async () => {
  const f = fixture();
  f.loseEntitlement();
  assert.equal((await f.route.handleWorkBrowser(f.request())).status, 503);
  f.calls.length = 0;
  assert.equal(
    (await f.route.handleWorkBrowser(f.request({ ...f.input, operation: "close" }))).status,
    200,
  );
  assert.ok(!f.calls.some((v) => v.name === "entitlement"));
  assert.equal(f.calls.find((v) => v.name === "transport").command.operation, "close");
});
test("owner input policy matches fixed runner key and scroll bounds", () => {
  const f = fixture();
  assert.throws(() =>
    policy.parseBrowserOwnerInput({ ...f.input, operation: "scroll", delta: 901 }),
  );
  assert.equal(
    policy.parseBrowserOwnerInput({ ...f.input, operation: "scroll", delta: 900 }).delta,
    900,
  );
  assert.throws(() =>
    policy.parseBrowserOwnerInput({
      ...f.input,
      operation: "press",
      view: crypto.randomUUID(),
      target: crypto.randomUUID(),
      key: "Backspace",
    }),
  );
  assert.equal(
    policy.parseBrowserOwnerInput({
      ...f.input,
      operation: "press",
      view: crypto.randomUUID(),
      target: crypto.randomUUID(),
      key: "Space",
    }).key,
    "Space",
  );
});

test("Free cannot list or control Cloud browser; verified owner may still close an existing session", async () => {
  const f = fixture("free");
  assert.equal((await f.route.handleWorkBrowser(f.request())).status, 403);
  assert.equal(
    (
      await f.route.handleWorkBrowser(
        new Request(
          `https://app-fixture.net/api/work/browser?runId=${runId}&expectedUserId=${owner}`,
        ),
      )
    ).status,
    403,
  );
  assert.ok(f.calls.every((call) => call.name === "getRun"));
  assert.equal(
    (await f.route.handleWorkBrowser(f.request({ ...f.input, operation: "close" }))).status,
    200,
  );
});

test("Enterprise owner browser uses organization allowance and settles measured duration", async () => {
  const f = fixture("free", true);
  const response = await f.route.handleWorkBrowser(f.request());
  assert.equal(response.status, 200);
  const names = f.calls.map((call) => call.name);
  assert.ok(names.indexOf("admit_enterprise_work_browser_owner") < names.indexOf("transport"));
  assert.ok(names.indexOf("check_enterprise_work_browser_owner") < names.indexOf("transport"));
  const receipt = f.calls.find((call) => call.name === "finish_enterprise_work_browser_owner");
  assert.equal(receipt.input.p_seconds, 1);
  assert.equal(names.at(-1), "check_enterprise_work_browser_owner");
  f.calls.length = 0;
  f.loseEntitlement();
  assert.equal(
    (await f.route.handleWorkBrowser(f.request({ ...f.input, operation: "close" }))).status,
    200,
  );
  assert.ok(!f.calls.some((call) => call.name.includes("enterprise")));
});

test("saved blocks stop an old runner before admission while session close remains available", async () => {
  const f = fixture();
  f.setRules({ sites: [{ origin: "https://browser-fixture.net", access: "block" }] });
  const denied = await f.route.handleWorkBrowser(f.request());
  assert.equal(denied.status, 403);
  assert.equal(
    f.calls.some((call) => call.name === "admit_work_browser_owner"),
    false,
  );
  assert.equal(
    (await f.route.handleWorkBrowser(f.request({ ...f.input, operation: "close" }))).status,
    200,
  );
});
test("permissions endpoints bind the account before reading or saving rules", async () => {
  const f = fixture();
  const endpoint = "https://app-fixture.net/api/work/browser?scope=permissions";
  const bad = await f.route.handleWorkBrowser(
    new Request(endpoint + "&expectedUserId=" + crypto.randomUUID()),
  );
  assert.equal(bad.status, 409);
  const good = await f.route.handleWorkBrowser(new Request(endpoint + "&expectedUserId=" + owner));
  assert.equal(good.status, 200);
  assert.deepEqual((await good.json()).rules, { sites: [] });
  for (const [body, status] of [
    [{ expectedUserId: crypto.randomUUID(), rules: { sites: [] } }, 409],
    [{ expectedUserId: owner, rules: { sites: [] }, password: "never" }, 400],
    [
      {
        expectedUserId: owner,
        rules: { sites: [{ origin: "https://example.com", access: "always" }] },
      },
      400,
    ],
    [
      {
        expectedUserId: owner,
        rules: { sites: [{ origin: "https://example.com", access: "block" }] },
      },
      200,
    ],
  ]) {
    const result = await f.route.handleWorkBrowser(
      new Request(endpoint, {
        method: "POST",
        headers: { origin: "https://app-fixture.net", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(result.status, status);
  }
});
