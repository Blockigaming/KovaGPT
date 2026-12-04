import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import * as auth from "../../src/lib/kova-email-worker-auth.server.mjs";
import * as reliability from "../../src/lib/endpoint-reliability.mjs";
const secret = "synthetic-dedicated-email-worker-secret";
const stagingOrigin = "https://ca-kovagpt-staging.review.eastus.azurecontainerapps.io";
const enterpriseRequestId = "10000000-0000-4000-8000-000000000010";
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
  enterpriseStaging = false,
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
      authenticateEmailWorkerRequest: (request, _env, now, staging) =>
        auth.authenticateEmailWorkerRequest(
          request,
          { KOVA_EMAIL_WORKER_SECRET: secret },
          now,
          staging,
        ),
    },
    "@/lib/kova-email-worker.server.mjs": {
      emailWorkerConfiguration: () => {
        if (!enabled) throw new Error("private config");
        return { publicOrigin, resendKey: "synthetic-resend-fixture", enterpriseStaging };
      },
      runProductionEmailWorker: async (run, config, options) => {
        calls.push(run);
        if (failure) throw new Error("private-key-and-provider-content");
        if (claimed && config.enterpriseStaging)
          return {
            claimed,
            attempted: 0,
            enterpriseEmailAttempted: await options.dispatchEnterprise(
              config.resendKey,
              run.requestId,
            ),
          };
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
      retryEnterpriseRequestEmail: async (key, requestId) => {
        enterpriseCalls.push(requestId ? { key, requestId } : key);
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
function request({
  body = "{}",
  origin = "https://kovagpt.com",
  signature = true,
  requestId,
  signedRequestId,
} = {}) {
  const run = { runId: "10000000-0000-4000-8000-000000000001", issuedAt: new Date().toISOString() };
  return new Request(`${origin}/api/internal/email-dispatch`, {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      "X-Kova-Email-Run-Id": run.runId,
      "X-Kova-Email-Issued-At": run.issuedAt,
      "X-Kova-Email-Signature": !signature
        ? "0".repeat(64)
        : signedRequestId
          ? auth.signStagingEnterpriseEmailRequest(
              { ...run, requestId: signedRequestId, origin },
              secret,
            )
          : auth.signEmailWorkerRequest(run, secret),
      ...(requestId ? { "X-Kova-Enterprise-Request-Id": requestId } : {}),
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

test("staging dispatch requires a signature for one exact Enterprise request and never drains other lanes", async () => {
  const f = fixture({ publicOrigin: stagingOrigin, enterpriseStaging: true });
  const scoped = {
    origin: stagingOrigin,
    requestId: enterpriseRequestId,
    signedRequestId: enterpriseRequestId,
  };
  assert.equal((await f.handle(request({ origin: stagingOrigin }))).status, 401);
  assert.equal(
    (await f.handle(request({ ...scoped, requestId: "10000000-0000-4000-8000-000000000011" })))
      .status,
    401,
  );
  assert.equal(
    (await f.handle(request({ ...scoped, body: '{"recipient":"other@example.test"}' }))).status,
    401,
  );
  assert.equal(f.calls.length, 0);
  const accepted = await f.handle(request(scoped));
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).enterpriseEmailAttempted, 1);
  assert.deepEqual(f.enterpriseCalls, [
    { key: "synthetic-resend-fixture", requestId: enterpriseRequestId },
  ]);
  assert.deepEqual(f.invitationCalls, []);
  assert.deepEqual(f.quoteCalls, []);
  const replay = fixture({ publicOrigin: stagingOrigin, enterpriseStaging: true, claimed: false });
  assert.equal((await replay.handle(request(scoped))).status, 200);
  assert.deepEqual(replay.enterpriseCalls, []);
  assert.equal(
    (await fixture({ publicOrigin: stagingOrigin }).handle(request(scoped))).status,
    401,
  );
});
