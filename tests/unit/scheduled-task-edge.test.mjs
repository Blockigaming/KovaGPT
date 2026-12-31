import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { buildTaskEdge } from "../../scripts/scheduled-tasks/build-edge.mjs";

test("the built edge worker gates requests and executes due tasks via OpenAI without Azure", async (t) => {
  const artifacts = join(process.cwd(), "artifacts");
  await mkdir(artifacts, { recursive: true });
  const root = await mkdtemp(join(artifacts, "task-edge-test-"));
  const original = process.env;
  const oldServe = globalThis.Deno;
  t.after(async () => {
    process.env = original;
    if (oldServe === undefined) delete globalThis.Deno;
    else globalThis.Deno = oldServe;
    await rm(root, { recursive: true, force: true });
  });
  const dir = await buildTaskEdge(root);
  assert.match(await readFile(join(root, "supabase/config.toml"), "utf8"), /verify_jwt = true/);
  const { imports } = JSON.parse(await readFile(join(dir, "deno.json"), "utf8"));
  assert.match(imports["@supabase/supabase-js"], /^npm:@supabase\/supabase-js@\d+\.\d+\.\d+$/);
  const secret = randomUUID();
  const db = "https://test-project.supabase.co";
  process.env = {
    SUPABASE_URL: db,
    SUPABASE_SERVICE_ROLE_KEY: randomUUID(),
    KOVA_TASK_POLICY_VERSION: "test-v1",
    KOVA_IP_HASH_SECRET: randomUUID(),
    OPENAI_API_KEY: randomUUID(),
    AZURE_OPENAI_ENDPOINT: "https://unused.openai.azure.com/",
    AZURE_OPENAI_API_KEY: randomUUID(),
    KOVA_TEXT_PROVIDER: "openai",
  };
  const now = new Date().toISOString();
  const task = {
    id: randomUUID(),
    user_id: randomUUID(),
    prompt: "Summarize",
    context_refs: [],
    run_at: now,
    next_run_at: now,
    execution_attempts: 1,
  };
  let serve;
  globalThis.Deno = {
    serve: (fn) => {
      serve = fn;
    },
  };
  const calls = [];
  let plan = "free",
    due = false,
    allowed = true,
    providerOk = true;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const request = new Request(url, init);
    const target = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : {};
    calls.push({
      url: target.origin + target.pathname,
      body,
      auth: request.headers.get("authorization"),
    });
    if (target.origin === "https://api.openai.com") {
      if (!providerOk) return Response.json({}, { status: 503 });
      return Response.json({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: "Done" }] }],
        usage: {
          input_tokens: 32,
          output_tokens: 4,
          input_tokens_details: { cached_tokens: 12 },
          output_tokens_details: { reasoning_tokens: 2 },
        },
      });
    }
    if (target.origin !== db) throw new Error("unexpected network request");
    const responses = {
      scheduled_task_heartbeat: true,
      recover_expired_scheduled_task_leases: 0,
      claim_due_scheduled_tasks: due ? [task] : [],
      begin_scheduled_task_run: { task, plan, connectionGrants: [] },
      read_scheduled_task_saved_context: [],
      subscriptions: [],
      acquire_ai_generation: [{ event_id: randomUUID() }],
      scheduled_task_check_execution: allowed,
      finalize_ai_generation: true,
      settle_scheduled_task_success: [{ delivery_status: "sent" }],
      settle_scheduled_task_failure: [{ retry_at: null }],
    };
    return Response.json(responses[target.pathname.split("/").at(-1)]);
  });
  await import(pathToFileURL(join(dir, "index.js")).href);
  const tick = (key = secret, method = "POST") =>
    serve(
      new Request("https://example.invalid/", {
        method,
        headers: { "x-kova-task-secret": key },
      }),
    );
  assert.equal((await tick()).status, 503);
  process.env.SCHEDULED_TASK_SECRET = secret;
  assert.equal((await tick(secret, "GET")).status, 405);
  assert.equal((await tick(randomUUID())).status, 401);
  for (const route of ["auto", "azure_openai"]) {
    process.env.KOVA_TEXT_PROVIDER = route;
    assert.equal((await tick()).status, 503);
  }
  process.env.KOVA_TEXT_PROVIDER = "openai";
  const token = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  assert.equal((await tick()).status, 503);
  process.env.OPENAI_API_KEY = token;
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await tick()).json(), {
    ok: true,
    claimed: 0,
    complete: 0,
    failed: 0,
  });
  const openai = "https://api.openai.com/v1/responses";
  const paid = () => calls.filter((x) => x.url === openai);
  assert.equal(paid().length, 0);
  assert.ok(
    !calls.some(
      (c) => c.url.endsWith("/acquire_ai_generation") || c.url.endsWith("/finalize_ai_generation"),
    ),
  );
  due = true;
  for (const [tier, repeat] of [
    ["free", "hourly"],
    ["plus", "every_30_minutes"],
    ["pro", "every_15_minutes"],
    ["free", "minutes_67"],
    ["plus", "minutes_30"],
    ["plus", "minutes_37"],
    ["pro", "minutes_17"],
  ]) {
    plan = tier;
    task.id = randomUUID();
    task.repeat = repeat;
    calls.length = 0;
    const response = await tick();
    assert.deepEqual(await response.json(), { ok: true, claimed: 1, complete: 1, failed: 0 });
    assert.equal(paid().length, 1);
    assert.equal(paid()[0].auth, "Bearer " + token);
    assert.equal(paid()[0].body.store, false);
    assert.equal(calls.find((c) => c.url.endsWith("/acquire_ai_generation")).body.p_plan, plan);
    const charges = calls.filter((c) => c.url.endsWith("/finalize_ai_generation"));
    assert.equal(charges.length, 1);
    const { p_input, p_output, p_cached, p_reasoning, p_actual_cost } = charges[0].body;
    assert.deepEqual([p_input, p_output, p_cached, p_reasoning], [32, 4, 12, 2]);
    assert.ok(Number.isFinite(p_actual_cost) && p_actual_cost > 0);
    assert.equal(calls.at(-2).body.p_status, "completed");
    assert.equal(calls.at(-1).body.p_result, "Done");
    assert.ok(calls.every((c) => c.url.startsWith(db + "/") || c.url === openai));
  }
  calls.length = 0;
  allowed = false;
  assert.equal((await (await tick()).json()).failed, 1);
  assert.equal(paid().length, 0);
  allowed = true;
  providerOk = false;
  assert.equal((await (await tick()).json()).failed, 1);
  assert.equal(paid().length, 1);
  assert.ok(calls.every((c) => c.url.startsWith(db + "/") || c.url === openai));
  assert.equal(calls.at(-1).body.p_retryable, true);
});
