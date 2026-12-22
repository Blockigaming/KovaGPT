import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const owner = "11111111-1111-4111-8111-111111111111";
const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const migration = (name) => read("supabase/migrations/" + name);
const retryCap = migration("20261206014500_kova_scheduled_task_retry_cap.sql");
// The production database received its limits from this file, not 20261104223100.
const liveLimits = read(
  "docs/release-reconciliation/evidence/live-only-migrations/20261102233035_scheduled_task_customer_limits.sql",
);
const repositoryLimits = migration("20261104223100_kova_scheduled_task_active_plan_caps.sql");

// Reuse the schema stubs of the foundation suite so both run the same database.
const foundationSuite = read("tests/unit/scheduled-tasks-foundation.test.mjs");
const stubs = foundationSuite
  .match(/await db\.exec\(`(create role anon;[\s\S]*?)`\);/u)[1]
  .replaceAll("${owner}", owner)
  .replaceAll("${other}", "22222222-2222-4222-8222-222222222222");

async function fixture(limits) {
  const db = new PGlite();
  await db.exec(stubs);
  for (const name of [
    "20260905001736_private_auth_identity_helpers.sql",
    "20260627210732_128bcdac-00eb-458b-8801-2a1bdb24915f.sql",
    "20260722123000_connectors_tasks_sharing_settings_audit.sql",
    "20260822143000_day14_scheduled_execution.sql",
    "20260823113000_day14_atomic_settlement.sql",
    "20260905005111_scheduled_tasks_activation_foundation.sql",
    "20261031014600_scheduled_task_plan_allowances.sql",
    "20261031220329_task_project_membership_argument_order.sql",
  ])
    await db.exec(migration(name));
  await db.exec(limits);
  await db.exec(`grant all on all tables in schema public to service_role;
    update public.test_plans set tier='free' where user_id='${owner}';
    set role service_role;
    update public.scheduled_task_runtime set enabled=true,policy_version='test-v1';
    select public.scheduled_task_heartbeat('test-v1')`);
  return db;
}
async function mutate(db, action, id, revision, payload = {}) {
  const result = await db.query(
    "select public.mutate_scheduled_task($1,$2,$3,$4,$5,$6,'test-v1') result",
    [owner, randomUUID(), id, revision, action, JSON.stringify(payload)],
  );
  return result.rows[0].result;
}
const create = async (db) => {
  const id = randomUUID();
  await mutate(db, "create", id, 0, {
    title: "Daily task",
    prompt: "Write a short useful report.",
    run_at: new Date(Date.now() + 120000).toISOString(),
    repeat: "daily",
    timezone: "UTC",
    automationConsent: true,
  });
  return id;
};
async function failedTaskAtLimit(db) {
  const failed = await create(db);
  await db.query("update public.scheduled_tasks set status='failed' where id=$1", [failed]);
  await create(db);
  await create(db);
  const { rows } = await db.query("select revision from public.scheduled_tasks where id=$1", [
    failed,
  ]);
  return () =>
    mutate(db, "retry", failed, rows[0].revision, {
      automationConsent: true,
      run_at: new Date(Date.now() + 120000).toISOString(),
    });
}

test("production limits let a retry exceed the plan until the retry cap migration runs", async () => {
  const db = await fixture(liveLimits);
  try {
    const before = await failedTaskAtLimit(db);
    await db.exec("begin");
    await before();
    await db.exec("rollback; reset role");
    await db.exec(retryCap);
    await db.exec("set role service_role");
    await assert.rejects(before(), /task_capacity/u);
  } finally {
    await db.close();
  }
});

test("the retry cap migration leaves a repository-built database unchanged", async () => {
  const db = await fixture(repositoryLimits);
  try {
    const definition = async () =>
      (
        await db.query(
          "select pg_get_functiondef('public.mutate_scheduled_task(uuid,uuid,uuid,bigint,text,jsonb,text)'::regprocedure) d",
        )
      ).rows[0].d;
    await db.exec("reset role");
    const before = await definition();
    await db.exec(retryCap);
    assert.equal(await definition(), before);
    await db.exec("set role service_role");
    const retry = await failedTaskAtLimit(db);
    await assert.rejects(retry(), /task_capacity/u);
  } finally {
    await db.close();
  }
});
