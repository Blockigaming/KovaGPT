import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const owner = "aa000000-0000-4000-8000-000000000001";
const outsider = "aa000000-0000-4000-8000-000000000002";
const org = "bb000000-0000-4000-8000-000000000001";
const runId = "cc000000-0000-4000-8000-000000000001";
const stepId = "dd000000-0000-4000-8000-000000000001";
const featureId = "ee000000-0000-4000-8000-000000000001";
const hash = "a".repeat(64),
  receipt = "b".repeat(64);
const sql = (name) => readFileSync(`supabase/migrations/${name}`, "utf8");

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema kova_private;
    create function kova_private.auth_account_available(uuid,boolean) returns boolean language sql as $$select true$$;
    create function kova_private.lock_organization_accounts(uuid[]) returns void language plpgsql as $$begin return; end$$;
    create table organizations(id uuid primary key,state text);
    create table organization_members(organization_id uuid,user_id uuid,role text,revoked_at timestamptz);
    create table enterprise_workspace_contracts(organization_id uuid primary key,state text,plan jsonb,revision bigint,started_at timestamptz,valid_until timestamptz);
    create table enterprise_workspace_resources(id uuid primary key,organization_id uuid,kind text,title text,content text);
    create table kova_enterprise_sales(request_id uuid primary key,organization_id uuid,state text,accepted_owner uuid,plan jsonb,active_until timestamptz,stripe_subscription_id text,stripe_customer_id text,stripe_environment text);
    create table kova_enterprise_sales_history(request_id uuid,action text,actor uuid,private_note text);
    create table work_execution_runs(id uuid primary key,owner_id uuid,status text,state jsonb);
    create table work_execution_events(run_id uuid);
    create table scheduled_task_runs(task_id uuid);
    create table scheduled_task_events(task_id uuid);
    create table scheduled_tasks(id uuid primary key,user_id uuid,title text,prompt text,run_at timestamptz,next_run_at timestamptz,repeat text,status text,trigger_mode text,timezone text,schedule_local timestamp,context_refs jsonb,event_triggers jsonb,automation_consent_at timestamptz,revision bigint default 1,updated_at timestamptz default now());
    create table scheduled_task_mutation_receipts(user_id uuid,mutation_id uuid,request_hash text,result jsonb);
    create table scheduled_task_copy_offers(id uuid,source_task_id uuid,owner_id uuid,recipient_id uuid,title text,prompt text,repeat text,timezone text,schedule_local timestamp,state text,expires_at timestamptz,copied_task_id uuid);
    create table account_audit_entries(user_id uuid,event_type text,safe_description text,actor_id uuid,target_id text,result text,metadata jsonb);
    create function kova_private.lock_scheduled_task_account(uuid) returns void language plpgsql as $$begin return; end$$;
    create function kova_private.validate_scheduled_task_context(uuid,jsonb,jsonb) returns void language plpgsql as $$begin return; end$$;
    create function effective_user_plan_tier(uuid) returns text language sql as $$select 'pro'$$;
    create function scheduled_task_runtime_ready(text) returns boolean language sql as $$select true$$;
  `);
  const scheduling = sql("20260905005111_scheduled_tasks_activation_foundation.sql");
  const start = scheduling.indexOf("create function public.mutate_scheduled_task(");
  await db.exec(scheduling.slice(start, scheduling.indexOf("end$$;", start) + 6));
  for (const name of [
    "20261124103000_enterprise_usage_policy.sql",
    "20261202164000_enterprise_workspace_overages.sql",
    "20261202200940_enterprise_execution_metering.sql",
    "20261202201354_enterprise_durable_execution_scope.sql",
  ])
    await db.exec(sql(name));
  const featureSql = sql("20261202203000_enterprise_work_features.sql");
  await db.exec(
    featureSql.slice(
      featureSql.indexOf("create function kova_private.enterprise_execution_request_id"),
      featureSql.indexOf("create index enterprise_usage_work_feature"),
    ),
  );
  await db.exec(sql("20261202205300_kova_enterprise_accelerated_work.sql"));
  const plan = {
    entitlements: {
      features: { work: true, scheduledTasks: true, deepResearch: true },
      limits: { workRuns: 2, scheduledTaskRuns: 2, researchRuns: 2 },
      models: { "kova-argon-4.6": 20 },
      reasoning: ["medium"],
      workspaceCredits: 1000,
      spendCapCents: 100,
      creditReset: "monthly",
      pluginIds: [],
      experimentalKeys: [],
    },
  };
  await db.query("insert into organizations values ($1,'active')", [org]);
  await db.query("insert into organization_members values ($1,$2,'owner',null)", [org, owner]);
  await db.query(
    "insert into enterprise_workspace_contracts values ($1,'active',$2,1,now(),null)",
    [org, JSON.stringify(plan)],
  );
  return db;
}

async function work(db) {
  const state = {
    ownerId: owner,
    request: { organizationId: org },
    enterpriseScope: { organizationId: org, revision: 1 },
    model: "kova-argon-4.6",
    status: "running",
    epoch: 1,
    lease: { expiresAt: Date.now() + 60000 },
    step: null,
  };
  await db.query("insert into work_execution_runs values ($1,$2,'running',$3)", [
    runId,
    owner,
    JSON.stringify(state),
  ]);
  return state;
}
const reserve = (db) =>
  db.query(
    "select reserve_enterprise_work_step($1,$2,$3,1,'kova-argon-4.6','medium',100,50,2000)",
    [owner, runId, stepId],
  );
async function bindStep(db, state, input) {
  state.step = { id: stepId, reservationId: stepId, epoch: 1, inputHash: hash, input };
  await db.query("update work_execution_runs set state=$2 where id=$1", [
    runId,
    JSON.stringify(state),
  ]);
}
const dispatch = (db) =>
  db.query("select dispatch_enterprise_work_step($1,$2,$3,1,$4) ok", [owner, runId, stepId, hash]);
const finish = (db, fingerprint = receipt) =>
  db.query("select finish_enterprise_work_step($1,$2,$3,1,$4,$5,40,20,800) ok", [
    owner,
    runId,
    stepId,
    hash,
    fingerprint,
  ]);
const release = (db, id = stepId, actor = owner) =>
  db.query("select release_enterprise_work_step($1,$2,$3) ok", [actor, runId, id]);
const terminal = (db, status) =>
  db.query(
    "update work_execution_runs set status=$2,state=jsonb_set(state,'{status}',to_jsonb($2::text)) where id=$1",
    [runId, status],
  );
const primaryUsage = async (db) =>
  (
    await db.query(
      "select state,feature_units,dispatched_at from enterprise_workspace_usage where request_id=$1",
      [runId],
    )
  ).rows[0];

test("scheduled creation persists explicit organization and neither edits nor retries can change it", async (t) => {
  const db = await fixture(t);
  const payload = {
    organizationId: org,
    title: "Report",
    prompt: "Summarize saved facts",
    run_at: new Date(Date.now() + 60000).toISOString(),
  };
  const create = (actor = owner, body = payload) =>
    db.query("select mutate_scheduled_task($1,$2,$3,0,'create',$4,'test')", [
      actor,
      stepId,
      runId,
      JSON.stringify(body),
    ]);
  await assert.rejects(create(outsider), { code: "42501" });
  await create();
  assert.equal(
    (await db.query("select organization_id from scheduled_tasks")).rows[0].organization_id,
    org,
  );
  await create();
  await assert.rejects(create(owner, { ...payload, organizationId: null }), { code: "40001" });
  await assert.rejects(db.query("update scheduled_tasks set organization_id=null"), {
    code: "22023",
  });
  await assert.rejects(
    db.query("select mutate_scheduled_task($1,$2,$3,1,'edit',$4,'test')", [
      owner,
      featureId,
      runId,
      JSON.stringify({ organizationId: org }),
    ]),
    { code: "22023" },
  );
  await db.query("update organization_members set revoked_at=now()");
  await assert.rejects(db.query("update scheduled_tasks set status='running'"), { code: "42501" });
  await db.query("update scheduled_tasks set status='paused'");
});

test("feature and token admission rolls back together and dispatch is one-shot", async (t) => {
  const db = await fixture(t);
  const args = [owner, org, stepId, featureId];
  const admit = (feature) =>
    db.query(
      "select reserve_enterprise_composite_execution($1,$2,$3,$4,1,$5,$6,'kova-argon-4.6','medium',100,50,2000)",
      [...args, feature, JSON.stringify({ scheduledTaskRuns: 1 })],
    );
  await assert.rejects(admit("voice"));
  assert.equal(
    (await db.query("select count(*)::int n from enterprise_workspace_usage")).rows[0].n,
    0,
  );
  await admit("scheduledTasks");
  await db.query("select dispatch_enterprise_composite_execution($1,$2,$3,$4,1)", args);
  await assert.rejects(
    db.query("select dispatch_enterprise_composite_execution($1,$2,$3,$4,1)", args),
    { code: "40001" },
  );
  const settle = () =>
    db.query(
      "select finish_enterprise_composite_execution($1,$2,$3,$4,40,20,800,'{\"scheduledTaskRuns\":1}') ok",
      args,
    );
  assert.equal((await settle()).rows[0].ok, true);
  assert.equal((await settle()).rows[0].ok, true);
  const totals = (
    await db.query(
      "select sum(input_tokens+output_tokens)::int tokens,sum(cost_micros)::int cost from enterprise_workspace_usage",
    )
  ).rows[0];
  assert.deepEqual(totals, { tokens: 60, cost: 800 });
});

test("Work binds its organization immutably and settles a late verified receipt after revocation", async (t) => {
  const db = await fixture(t),
    state = await work(db);
  await assert.rejects(db.query("update work_execution_runs set state=state-'enterpriseScope'"), {
    code: "22023",
  });
  await reserve(db);
  await bindStep(db, state);
  await dispatch(db);
  await assert.rejects(dispatch(db), { code: "40001" });
  await db.query("update organization_members set revoked_at=now()");
  state.epoch = 2;
  state.status = "cancelled";
  await db.query("update work_execution_runs set state=$1,status='cancelled'", [
    JSON.stringify(state),
  ]);
  assert.equal((await finish(db)).rows[0].ok, true);
  assert.equal((await finish(db)).rows[0].ok, true);
  assert.equal((await finish(db, "c".repeat(64))).rows[0].ok, false);
  const rows = (
    await db.query(
      "select model,cost_micros,input_tokens,output_tokens,feature_units from enterprise_workspace_usage order by model",
    )
  ).rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].feature_units.workRuns, 1);
  assert.equal(rows[0].cost_micros, 0);
  assert.equal(rows[1].cost_micros, 800);
});

test("revocation between queued reservation and dispatch blocks provider access and preserves safe release", async (t) => {
  const db = await fixture(t),
    state = await work(db);
  await reserve(db);
  await bindStep(db, state);
  await db.query("update enterprise_workspace_contracts set revision=2");
  await assert.rejects(dispatch(db), { code: "40001" });
  assert.equal(
    (await db.query("select release_enterprise_work_step($1,$2,$3) ok", [owner, runId, stepId]))
      .rows[0].ok,
    true,
  );
  const row = (
    await db.query(
      "select input_tokens,output_tokens,cost_micros from enterprise_workspace_usage where request_id=$1",
      [stepId],
    )
  ).rows[0];
  assert.deepEqual(row, { input_tokens: 0, output_tokens: 0, cost_micros: 0 });
});

test("terminal Work releases its unused run count in either cleanup order after revocation", async (t) => {
  for (const [status, terminalFirst] of [
    ["cancelled", true],
    ["failed", false],
  ]) {
    await t.test(status, async (t) => {
      const db = await fixture(t);
      await work(db);
      await reserve(db);
      await db.query("update organization_members set revoked_at=now()");
      if (terminalFirst) await terminal(db, status);
      assert.deepEqual(await primaryUsage(db), {
        state: "reserved",
        feature_units: { workRuns: 1 },
        dispatched_at: null,
      });
      assert.equal((await release(db, stepId, outsider)).rows[0].ok, false);
      assert.equal((await release(db)).rows[0].ok, true);
      if (!terminalFirst) {
        assert.equal((await primaryUsage(db)).feature_units.workRuns, 1);
        await terminal(db, status);
      }
      const released = {
        state: "settled",
        feature_units: { workRuns: 0 },
        dispatched_at: null,
      };
      assert.deepEqual(await primaryUsage(db), released);
      assert.equal((await release(db)).rows[0].ok, true);
      await terminal(db, status);
      assert.deepEqual(await primaryUsage(db), released);
    });
  }
});

test("terminal Work waits for zero-use proof for every reserved step", async (t) => {
  const db = await fixture(t);
  await work(db);
  await reserve(db);
  assert.equal((await release(db)).rows[0].ok, true);
  await db.query(
    "select reserve_enterprise_work_step($1,$2,$3,1,'kova-argon-4.6','medium',100,50,2000)",
    [owner, runId, featureId],
  );
  await terminal(db, "cancelled");
  assert.equal((await release(db)).rows[0].ok, true);
  assert.deepEqual(await primaryUsage(db), {
    state: "reserved",
    feature_units: { workRuns: 1 },
    dispatched_at: null,
  });
  assert.equal((await release(db, featureId)).rows[0].ok, true);
  assert.deepEqual(await primaryUsage(db), {
    state: "settled",
    feature_units: { workRuns: 0 },
    dispatched_at: null,
  });
});

test("terminal cleanup retains dispatched and uncertain Work reservations", async (t) => {
  for (const outcome of ["dispatched", "uncertain-step", "uncertain-run"]) {
    await t.test(outcome, async (t) => {
      const db = await fixture(t),
        state = await work(db);
      await reserve(db);
      await bindStep(db, state);
      if (outcome === "dispatched") await dispatch(db);
      else if (outcome === "uncertain-step") {
        assert.equal(
          (
            await db.query("select finish_enterprise_inference($1,$2,$3,null,null,null) ok", [
              owner,
              org,
              stepId,
            ])
          ).rows[0].ok,
          false,
        );
      } else {
        assert.equal((await release(db)).rows[0].ok, true);
        assert.equal(
          (
            await db.query("select finish_enterprise_feature_usage($1,$2,$3,null,null) ok", [
              owner,
              org,
              runId,
            ])
          ).rows[0].ok,
          false,
        );
      }
      await terminal(db, "cancelled");
      assert.equal((await release(db)).rows[0].ok, outcome === "uncertain-run");
      const usage = await primaryUsage(db);
      assert.equal(usage.feature_units.workRuns, 1);
      assert.equal(usage.state, outcome === "uncertain-run" ? "uncertain" : "reserved");
      assert.equal(usage.dispatched_at !== null, outcome === "dispatched");
    });
  }
});

test("Enterprise specialist waves require current acceleration entitlement and meter admission", async (t) => {
  const db = await fixture(t);
  const state = await work(db);
  state.parallelSpecialists = true;
  await reserve(db);
  await bindStep(db, state, { specialistWave: [{ id: "first" }, { id: "second" }] });
  await assert.rejects(dispatch(db), { code: "42501" });
  assert.equal(
    (
      await db.query("select dispatched_at from enterprise_workspace_usage where request_id=$1", [
        stepId,
      ])
    ).rows[0].dispatched_at,
    null,
  );
  await db.exec(`update enterprise_workspace_contracts set plan =
    jsonb_set(jsonb_set(plan,'{entitlements,features,acceleratedExecution}','true'),
    '{entitlements,limits,acceleratedRuns}','1')`);
  assert.equal((await dispatch(db)).rows[0].ok, true);
  const usage = (
    await db.query(
      "select state,feature_units from enterprise_workspace_usage where model='enterprise-feature:acceleratedExecution'",
    )
  ).rows;
  assert.deepEqual(usage, [{ state: "settled", feature_units: { acceleratedRuns: 1 } }]);
});
