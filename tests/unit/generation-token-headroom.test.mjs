import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";
import { planAllowance } from "../../src/lib/plan-usage-policy.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const clock = Date.parse("2026-11-15T12:00:00Z");
class TestDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : [clock]));
  }
}
const compiled = ts.transpileModule(readFileSync("src/lib/ai/accounting.server.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const event = (tokens, created = "2026-11-15T10:00:00Z") => ({
  created_at: created,
  actual_billable_tokens: tokens,
  reserved_tokens: tokens + 100,
});

function fixture(rows, options = {}) {
  const requests = [];
  const signal = new AbortController().signal;
  const exports = {};
  const modules = {
    "../plan-usage-policy.mjs": { planAllowance },
    "@supabase/supabase-js": {
      createClient: (url, key, init) =>
        createClient(url, key, {
          ...init,
          global: {
            fetch: async (input, request) => {
              const url = new URL(input);
              if (url.pathname === "/rest/v1/rpc/finalize_ai_generation") {
                requests.push({ rpc: "finalize_ai_generation", body: JSON.parse(request.body) });
                return Response.json(true);
              }
              if (url.pathname === "/rest/v1/rpc/kova_plan_cost_progress") {
                requests.push({ rpc: "kova_plan_cost_progress" });
                assert.deepEqual(JSON.parse(request.body), { _user_id: owner, _plan: "free" });
                assert.ok(request.signal);
                return options.costError
                  ? Response.json({ code: options.costError }, { status: 404 })
                  : Response.json(options.costRows);
              }
              assert.equal(url.pathname, "/rest/v1/ai_usage_events");
              assert.equal(
                url.searchParams.get("select"),
                "created_at,actual_billable_tokens,reserved_tokens",
              );
              assert.equal(url.searchParams.get("user_id"), `eq.${owner}`);
              assert.equal(url.searchParams.get("created_at"), "gte.2026-11-01T00:00:00.000Z");
              assert.equal(
                url.searchParams.get("status"),
                "not.in.(quota_rejected,provider_rejected,provider_failed,accounting_failed)",
              );
              assert.equal(
                url.searchParams.get("or"),
                "(plan_tier.neq.pro,provider_model.neq.kova-argon-4.6,kova_mode.neq.instant,premium.eq.true)",
              );
              assert.equal(url.searchParams.get("order"), "id.asc");
              assert.equal(request.method, "GET");
              assert.ok(request.signal, "query must retain its cancellation signal");
              const offset = Number(url.searchParams.get("offset"));
              const limit = Number(url.searchParams.get("limit"));
              requests.push({ offset, limit });
              if (options.fail)
                return Response.json({ message: "offline failure" }, { status: 503 });
              const page = rows.slice(offset, offset + limit);
              const total =
                options.count ?? (options.changingCount && offset ? rows.length + 1 : rows.length);
              return Response.json(page, {
                headers: options.missingCount
                  ? {}
                  : {
                      "content-range": `${offset}-${offset + Math.max(0, page.length - 1)}/${total}`,
                    },
              });
            },
          },
        }),
    },
    "@/lib/ai/config.server": {
      getAiRuntimeConfig: () => ({ maxTokensPerUserDay: 50_000, maxTokensPerUserMonth: 500_000 }),
    },
    "@/lib/ai/model-catalog.server": {
      actualCostUsd: (_model, usage) =>
        (usage.input - usage.cachedInput + usage.output * 2) / 1_000_000,
    },
    "@/lib/ai/billing-period.mjs": {},
    "@/lib/billing-plans": { BILLING_ENV: "test" },
    "@/lib/runtime-env.server": {
      runtimeEnv: (name) =>
        ({
          SUPABASE_URL: "https://accounting.example",
          SUPABASE_SERVICE_ROLE_KEY: "offline-fixture-key",
        })[name],
    },
  };
  vm.runInNewContext(compiled, {
    exports,
    Date: TestDate,
    require: (name) => {
      if (!(name in modules)) throw Error(`Unexpected module: ${name}`);
      return modules[name];
    },
  });
  return {
    requests,
    finalize: (input) => exports.finalizeGeneration(input),
    read: () =>
      exports.getGenerationTokenHeadroom({
        userId: owner,
        plan: "free",
        model: options.model,
        signal,
      }),
  };
}

test("headroom includes actual spend, active and stale reservations, and zero-token receipts", async () => {
  const rows = [event(1_953), event(null), event(0), event(400, "2026-11-14T12:00:00Z")];
  rows[1].reserved_tokens = 300;
  const f = fixture(rows);
  const result = await f.read();
  assert.equal(result.tokenLimit, 7_747);
  assert.equal(result.limitingQuota, "daily_tokens");
  assert.deepEqual(f.requests, [{ offset: 0, limit: 500 }]);
});

test("monthly headroom can be tighter than the fresh daily allowance", async () => {
  const result = await fixture([event(99_000, "2026-11-14T12:00:00Z")]).read();
  assert.equal(result.tokenLimit, 1_000);
  assert.equal(result.limitingQuota, "monthly_tokens");
  assert.equal((await fixture([event(100_000)]).read()).tokenLimit, 0);
});

test("all ledger pages are counted before returning remaining tokens", async () => {
  const f = fixture(Array.from({ length: 501 }, () => event(1)));
  assert.equal((await f.read()).tokenLimit, 9_499);
  assert.deepEqual(f.requests, [
    { offset: 0, limit: 500 },
    { offset: 500, limit: 500 },
  ]);
});

test("an empty ledger retains the configured Free allowance", async () => {
  assert.equal((await fixture([]).read()).tokenLimit, 10_000);
});

test("failed, unbounded, inconsistent or malformed ledger reads fail closed", async () => {
  for (const [rows, options] of [
    [[], { fail: true }],
    [[], { missingCount: true }],
    [[], { count: 10_001 }],
    [[], { count: 1 }],
    [[event(-1)], {}],
    [[event("1953")], {}],
    [[event(1, "not-a-timestamp")], {}],
    [Array.from({ length: 501 }, () => event(1)), { changingCount: true }],
  ])
    await assert.rejects(fixture(rows, options).read(), /usage_headroom_unavailable/);
});

test("cost headroom uses the tightest private window and selected model pricing", async () => {
  const model = { pricePerMillion: { input: 0.5, cachedInput: 0.05, output: 2 } };
  const row = {
    month_used: "0.25",
    monthly_allowance: "2.13",
    weekly_used: "0.05",
    weekly_allowance: "0.50",
    five_hour_used: "0.01",
    five_hour_allowance: "0.03",
  };
  const f = fixture([event(500_000)], { model, costRows: [row] });
  const result = await f.read();
  assert.ok(result.tokenLimit >= 9999 && result.tokenLimit <= 10000);
  assert.equal(result.limitingQuota, "five_hour_cost");
  assert.deepEqual(f.requests, [{ rpc: "kova_plan_cost_progress" }]);
  const exhausted = await fixture([], { model, costRows: [{ ...row, month_used: "2.13" }] }).read();
  assert.equal(exhausted.tokenLimit, 0);
  assert.equal(exhausted.limitingQuota, "monthly_cost");
  for (const costRows of [
    [],
    [{ ...row, weekly_allowance: null }],
    [{ ...row, month_used: "NaN" }],
  ])
    await assert.rejects(fixture([], { model, costRows }).read(), /usage_headroom_unavailable/);
  await assert.rejects(
    fixture([], { model, costError: "PGRST000" }).read(),
    /usage_headroom_unavailable/,
  );
  assert.equal((await fixture([], { model, costError: "PGRST202" }).read()).tokenLimit, 10000);
});

test("hosted tool budget fees survive settlement while ordinary chat keeps token-only accounting", async () => {
  const f = fixture([]);
  const input = {
    eventId: "fixture-event",
    status: "completed",
    model: {},
    inputTokens: 1000,
    outputTokens: 500,
    latencyMs: 100,
    toolCalls: 1,
  };
  for (const [status, estimatedToolCostUsd] of [
    ["completed", undefined],
    ["completed", 0.03],
    ["client_disconnected", 0.01],
    ["provider_failed", 0.03],
  ]) {
    await f.finalize({ ...input, status, estimatedToolCostUsd });
    const { body } = f.requests.at(-1);
    assert.ok(Math.abs(body.p_actual_cost - (0.002 + (estimatedToolCostUsd ?? 0))) < 1e-10);
    assert.equal(body.p_tools.estimated_tool_cost_usd, estimatedToolCostUsd);
    assert.equal(body.p_status, status);
  }
  const before = f.requests.length;
  for (const value of [-1, NaN, Infinity])
    await assert.rejects(
      f.finalize({ ...input, estimatedToolCostUsd: value }),
      /invalid_estimated_tool_cost/,
    );
  assert.equal(f.requests.length, before);
});
