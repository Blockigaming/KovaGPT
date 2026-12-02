import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import * as auth from "../../src/lib/kova-email-worker-auth.server.mjs";
import * as reliability from "../../src/lib/endpoint-reliability.mjs";
const secret = "synthetic-dedicated-email-worker-secret";
const source = ts.transpileModule(
  readFileSync("src/routes/api/internal/email-dispatch.ts", "utf8"),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
).outputText;
function fixture({
  enabled = true,
  failure = false,
  publicOrigin = "https://kovagpt.com",
  claimed = true,
  attempted = 0,
  teamAttempted = 1,
  enterpriseAttempted = 1,
} = {}) {
  const calls = [],
    exports = {};
  const invitationCalls = [];
  const enterpriseCalls = [];
  const quoteCalls = [];
  const modules = {
    "@tanstack/react-router": {
      createFileRoute: (path) => {
        assert.equal(path, "/api/internal/email-dispatch");
        return (value) => value;
      },
    },
    "@/lib/kova-email-worker-auth.server.mjs": {
      authenticateEmailWorkerRequest: (request) =>
        auth.authenticateEmailWorkerRequest(request, { KOVA_EMAIL_WORKER_SECRET: secret }),
    },
    "@/lib/kova-email-worker.server.mjs": {
      productionEmailWorkerConfiguration: () => {
        if (!enabled) throw new Error("private config");
        return { publicOrigin, resendKey: "synthetic-resend-fixture" };
      },
      runProductionEmailWorker: async (run) => {
        calls.push(run);
        if (failure) throw new Error("private-key-and-provider-content");
        return { claimed, attempted, auth: null, account: null };
      },
    },
    "@/lib/endpoint-reliability.mjs": reliability,
    "@/lib/team-invitations.server": {
      retryTeamInvitationEmail: async () => {
        invitationCalls.push(true);
        return teamAttempted;
      },
    },
    "@/lib/enterprise-request.server": {
      retryEnterpriseRequestEmail: async (key) => {
        enterpriseCalls.push(key);
        return enterpriseAttempted;
      },
    },
    "@/lib/enterprise-quote-email.server": {
      retryEnterpriseQuoteEmail: async (key) => {
        quoteCalls.push(key);
        return 1;
      },
    },
  };
  vm.runInNewContext(source, {
    exports,
    URL,
    Response,
    Error,
    require: (name) => {
      assert.ok(Object.hasOwn(modules, name));
      return modules[name];
    },
  });
  return {
    calls,
    invitationCalls,
    enterpriseCalls,
    quoteCalls,
    handle: (request) => exports.Route.server.handlers.POST({ request }),
  };
}
function request({ body = "{}", origin = "https://kovagpt.com", signature = true } = {}) {
  const run = { runId: "10000000-0000-4000-8000-000000000001", issuedAt: new Date().toISOString() };
  return new Request(`${origin}/api/internal/email-dispatch`, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      "X-Kova-Email-Run-Id": run.runId,
      "X-Kova-Email-Issued-At": run.issuedAt,
      "X-Kova-Email-Signature": signature
        ? auth.signEmailWorkerRequest(run, secret)
        : "0".repeat(64),
    },
  });
}
test("only a valid signed exact production request with fixed {} body reaches worker", async () => {
  const f = fixture();
  const response = await f.handle(request());
  assert.equal(response.status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal(f.invitationCalls.length, 1);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  for (const options of [
    { body: '{"recipient":"other@example.test"}' },
    { body: " {}" },
    { body: "[]" },
    { body: "" },
    { origin: "https://www.kovagpt.com" },
    { signature: false },
  ]) {
    const rejected = await f.handle(request(options));
    assert.equal(rejected.status, 401);
    assert.equal(f.calls.length, 1);
    assert.equal(f.invitationCalls.length, 1);
    assert.deepEqual(await rejected.json(), { ok: false, error: "unauthorized" });
  }
});
test("Team email retries require a fresh worker claim and spare send capacity", async () => {
  for (const options of [{ claimed: false }, { attempted: 1 }]) {
    const f = fixture(options);
    const response = await f.handle(request());
    assert.equal(response.status, 200);
    assert.equal(f.invitationCalls.length, 0);
    assert.equal((await response.json()).teamEmailAttempted, 0);
  }
});
test("disabled configuration and uncertain worker return safe errors without raw content", async () => {
  const disabled = fixture({ enabled: false });
  assert.equal((await disabled.handle(request())).status, 503);
  assert.equal(disabled.calls.length, 0);
  const f = fixture({ failure: true });
  const response = await f.handle(request());
  assert.equal(response.status, 503);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(await response.json(), { ok: false, error: "email_worker_pending" });
});

test("a direct Azure worker endpoint accepts only its configured exact origin", async () => {
  const origin = "https://kovagpt-prod-web.review.eastus.azurecontainerapps.io";
  const f = fixture({ publicOrigin: origin });
  assert.equal((await f.handle(request({ origin }))).status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal((await f.handle(request())).status, 401);
  assert.equal((await f.handle(request({ origin, signature: false }))).status, 401);
  assert.equal(f.calls.length, 1);
});

test("Enterprise request and quote retries respect the signed worker and single-send budget", async () => {
  const requestFirst = fixture({ teamAttempted: 0 });
  assert.equal((await requestFirst.handle(request({ signature: false }))).status, 401);
  assert.equal(requestFirst.enterpriseCalls.length, 0);
  assert.equal(requestFirst.quoteCalls.length, 0);
  const result = await (await requestFirst.handle(request())).json();
  assert.equal(result.enterpriseEmailAttempted, 1);
  assert.equal(result.enterpriseQuoteAttempted, 0);
  assert.deepEqual(requestFirst.enterpriseCalls, ["synthetic-resend-fixture"]);
  assert.deepEqual(requestFirst.quoteCalls, []);
  const quoteNext = fixture({ teamAttempted: 0, enterpriseAttempted: 0 });
  const quote = await (await quoteNext.handle(request())).json();
  assert.equal(quote.enterpriseEmailAttempted, 0);
  assert.equal(quote.enterpriseQuoteAttempted, 1);
  assert.deepEqual(quoteNext.quoteCalls, ["synthetic-resend-fixture"]);
  for (const options of [{ claimed: false }, { attempted: 1 }]) {
    const blocked = fixture(options);
    await blocked.handle(request());
    assert.equal(blocked.enterpriseCalls.length, 0);
    assert.equal(blocked.quoteCalls.length, 0);
  }
});
