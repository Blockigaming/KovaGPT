import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const owner = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
const sql = (name) =>
  readFileSync(new URL("../../supabase/migrations/" + name, import.meta.url), "utf8");
async function fixture({ reminders = false } = {}) {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema kova_private;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean default false);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.role() returns text language sql stable as $$select 'service_role'::text$$;
 create function public.touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;
 create table public.account_deletion_fences(user_id uuid primary key references auth.users(id) on delete cascade,requested_at timestamptz default now(),updated_at timestamptz default now());
 create table public.user_preferences(user_id uuid primary key,settings jsonb);
 create table public.test_plans(user_id uuid primary key,tier text);
 create table public.test_event_readiness(enabled boolean);insert into public.test_event_readiness values(true);
 create function public.scheduled_task_event_grant_ready(uuid) returns boolean language sql stable as $$select enabled from public.test_event_readiness$$;
 create function public.effective_user_plan_tier(uuid) returns text language sql stable as $$select coalesce((select tier from public.test_plans where user_id=$1),'free')$$;
 create table public.user_library_items(id uuid primary key,user_id uuid,title text,content_text text);
 create table public.projects(id uuid primary key,owner_id uuid,name text,deletion_requested_at timestamptz);
 create table public.project_files(id uuid primary key,project_id uuid,name text,status text,account_cleanup_user_id uuid);
 create table public.project_file_chunks(file_id uuid,project_id uuid,chunk_index integer,content text);
 create function public.is_project_member(_project_id uuid,_user_id uuid) returns boolean language sql stable as $$select exists(select 1 from public.projects where id=_project_id and owner_id=_user_id)$$;
 create table public.google_oauth_tokens(id uuid primary key,user_id uuid,grant_id uuid,google_sub text,scopes text,expires_at timestamptz,refresh_token text,revoked_at timestamptz,reauthorization_required boolean default false,identity_verified boolean default true);
 create table public.integration_linked_accounts(id uuid primary key,owner_id uuid,provider_id text,provider_account_id text,status text,deleted_at timestamptz,token_expires_at timestamptz,granted_scopes text[],credential_key_version integer,updated_at timestamptz,workspace_id uuid);
 create table public.integration_consents(id uuid primary key default gen_random_uuid(),owner_id uuid,linked_account_id uuid,decision text,scopes text[],created_at timestamptz default now());
 create table public.integration_workspace_policies(workspace_id uuid,provider_id text,enabled boolean,allowed_scopes text[]);
 create table public.app_notifications(id uuid primary key default gen_random_uuid(),owner_id uuid,type text,title text,safe_preview text,action_url text,source_entity text,delivery_state text);
 create table public.notification_preferences(user_id uuid primary key,in_app_enabled boolean,categories jsonb);
 grant usage on schema auth,kova_private to authenticated,service_role;
 grant all on all tables in schema public to service_role;
 insert into auth.users(id,email,email_confirmed_at) values('${owner}','owner@example.com',now()),('${other}','other@example.com',now());
 insert into public.test_plans values('${owner}','pro'),('${other}','plus');
 revoke all on auth.users from public,anon,authenticated,service_role;`);
  for (const name of [
    "20260905001736_private_auth_identity_helpers.sql",
    "20260627210732_128bcdac-00eb-458b-8801-2a1bdb24915f.sql",
    "20260722123000_connectors_tasks_sharing_settings_audit.sql",
    "20260822143000_day14_scheduled_execution.sql",
    "20260823113000_day14_atomic_settlement.sql",
    "20260905005111_scheduled_tasks_activation_foundation.sql",
    "20261031220329_task_project_membership_argument_order.sql",
  ])
    await db.exec(sql(name));
  if (reminders) {
    await db.exec(sql("20261031014600_scheduled_task_plan_allowances.sql"));
    await db.exec(sql("20261104223100_kova_scheduled_task_active_plan_caps.sql"));
    await db.exec(`alter table public.app_notifications add constraint app_notifications_type_check check (type in ('task_result','task_failure'));
      alter table public.app_notifications add column created_at timestamptz not null default now(),
        add column read_at timestamptz, add column expires_at timestamptz;
      create table public.agent_notifications(id uuid primary key,owner_id uuid,created_at timestamptz,read_at timestamptz,expires_at timestamptz);
      create table public.banned_users(user_id uuid);`);
    await db.exec(sql("20260905023630_pwa_push_subscription_lifecycle.sql"));
    await db.exec(sql("20261112054900_kova_project_member_push_preferences.sql"));
    await db.exec(sql("20261112215449_kova_scheduled_reminder_notifications.sql"));
  }
  await db.exec("grant all on all tables in schema public to service_role;set role service_role");
  return db;
}
async function activate(db) {
  await db.exec(
    "update public.scheduled_task_runtime set enabled=true,policy_version='test-v1',enabled_event_providers=array['gmail','slack','github'];select public.scheduled_task_heartbeat('test-v1')",
  );
}
async function mutate(db, action, payload = {}, options = {}) {
  const id = options.id ?? randomUUID();
  const row = await db.query("select public.mutate_scheduled_task($1,$2,$3,$4,$5,$6,$7) result", [
    options.user ?? owner,
    options.mutationId ?? randomUUID(),
    id,
    options.revision ?? (action === "create" ? 0 : 1),
    action,
    JSON.stringify(payload),
    "test-v1",
  ]);
  return { id, ...row.rows[0].result };
}
const createPayload = () => ({
  title: "Daily task",
  prompt: "Write a short useful report.",
  run_at: new Date(Date.now() + 120000).toISOString(),
  repeat: "daily",
  timezone: "America/New_York",
});

test("Tasks project context uses the canonical membership argument order and denies another owner", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const project = randomUUID();
    const file = randomUUID();
    await db.query("insert into public.projects(id,owner_id,name) values($1,$2,'Project')", [
      project,
      owner,
    ]);
    await db.query(
      "insert into public.project_files(id,project_id,name,status) values($1,$2,'Notes','ready')",
      [file, project],
    );
    await db.query(
      "insert into public.project_file_chunks values($1,$2,0,'Private project notes')",
      [file, project],
    );
    const options = async (user) =>
      (
        await db.query(
          "select public.list_scheduled_task_context_options($1,'project_file',null) result",
          [user],
        )
      ).rows[0].result;
    assert.equal((await options(owner)).items[0].id, file);
    assert.deepEqual((await options(other)).items, []);
    const contextRefs = [{ kind: "project_file", id: file, projectId: project }];
    await mutate(db, "create", { ...createPayload(), contextRefs });
    await assert.rejects(
      mutate(db, "create", { ...createPayload(), contextRefs }, { user: other }),
      /task_context_unavailable/,
    );
    await db.query("update public.projects set deletion_requested_at=now() where id=$1", [project]);
    assert.deepEqual((await options(owner)).items, []);
    await assert.rejects(
      mutate(db, "create", { ...createPayload(), contextRefs }),
      /task_context_unavailable/,
    );
  } finally {
    await db.close();
  }
});

test("Tasks require approved runtime plus fresh heartbeat and exact mutation receipts under service-only authority", async () => {
  const db = await fixture();
  try {
    await assert.rejects(mutate(db, "create", createPayload()), /execution_unavailable/);
    await activate(db);
    const id = randomUUID(),
      mutationId = randomUUID(),
      payload = createPayload();
    const result = await mutate(db, "create", payload, { id, mutationId });
    assert.equal(result.taskId, id);
    assert.deepEqual(await mutate(db, "create", payload, { id, mutationId }), result);
    await assert.rejects(
      mutate(db, "create", { ...payload, title: "Changed" }, { id, mutationId }),
      /idempotency_conflict/,
    );
    await assert.rejects(mutate(db, "pause", {}, { id, revision: 0 }), /revision_conflict/);
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await assert.rejects(
      db.query("update public.scheduled_tasks set status='running' where id=$1", [id]),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("Anchored recurrence defines gap, fold, and month-end behavior without UTC drift", async () => {
  const db = await fixture();
  try {
    const next = async (anchor, repeat, zone, after) =>
      (
        await db.query("select kova_private.next_task_occurrence($1,$2,$3,$4) n", [
          anchor,
          repeat,
          zone,
          after,
        ])
      ).rows[0].n.toISOString();
    assert.equal(
      await next("2026-03-07 02:30", "daily", "America/New_York", "2026-03-08T00:00:00Z"),
      "2026-03-08T07:30:00.000Z",
    );
    assert.equal(
      await next("2026-10-31 01:30", "daily", "America/New_York", "2026-11-01T00:00:00Z"),
      "2026-11-01T06:30:00.000Z",
    );
    assert.equal(
      await next("2026-01-31 09:00", "monthly", "UTC", "2026-02-01T00:00:00Z"),
      "2026-02-28T09:00:00.000Z",
    );
    assert.equal(
      await next("2026-01-31 09:00", "monthly", "UTC", "2026-03-01T00:00:00Z"),
      "2026-03-31T09:00:00.000Z",
    );
  } finally {
    await db.close();
  }
});

test("Task copies target one verified recipient, strip connection/context authority, and remain paused", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const created = await mutate(db, "create", {
      ...createPayload(),
      contextRefs: [
        {
          kind: "snapshot",
          text: "Explicit private task context",
          sourceChatId: "chat",
          capturedAt: new Date().toISOString(),
        },
      ],
    });
    const offer = await mutate(db, "shareCopy", { email: "other@example.com" }, { id: created.id });
    await assert.rejects(
      mutate(db, "acceptCopy", { offerId: offer.offerId }, { user: owner, revision: 0 }),
      /copy_unavailable/,
    );
    const copied = await mutate(
      db,
      "acceptCopy",
      { offerId: offer.offerId },
      { user: other, revision: 0 },
    );
    const row = (
      await db.query("select * from public.scheduled_tasks where id=$1", [copied.taskId])
    ).rows[0];
    assert.equal(row.user_id, other);
    assert.equal(row.status, "paused");
    assert.equal(row.automation_consent_at, null);
    assert.deepEqual(row.context_refs, []);
    assert.deepEqual(row.event_triggers, []);
  } finally {
    await db.close();
  }
});

async function gmailGrant(db) {
  const connection = randomUUID(),
    generation = randomUUID(),
    grant = randomUUID();
  await db.query(
    "insert into public.google_oauth_tokens(id,user_id,grant_id,google_sub,scopes,expires_at) values($1,$2,$3,'subject','https://www.googleapis.com/auth/gmail.readonly',now()+interval '1 hour')",
    [connection, owner, generation],
  );
  await db.query(
    "select public.grant_scheduled_task_connection($1,$2,'gmail',$3,$4,'subject',array['https://www.googleapis.com/auth/gmail.readonly'])",
    [owner, grant, connection, generation],
  );
  return { connection, generation, grant };
}
async function claim(db, id, { reminders = false } = {}) {
  await db.query(
    "update public.scheduled_tasks set next_run_at=date_trunc('milliseconds',now()-interval '1 second') where id=$1 and trigger_mode='time'",
    [id],
  );
  if (reminders) {
    const oldWorker = await db.query(
      "select * from public.claim_due_scheduled_tasks('old-worker',1,120)",
    );
    assert.equal(oldWorker.rows.length, 0);
  }
  const claimName = reminders
    ? "claim_due_scheduled_tasks_with_reminders"
    : "claim_due_scheduled_tasks";
  const task = (await db.query(`select * from public.${claimName}('worker',1,120)`)).rows[0];
  assert.equal(task.id, id);
  const at = task.next_run_at ?? task.run_at,
    runId = id + ":" + at.getTime();
  return { task, at, runId };
}
async function begin(db, run) {
  return (
    await db.query("select public.begin_scheduled_task_run($1,'worker',$2,$3) result", [
      run.task.id,
      run.at,
      run.runId,
    ])
  ).rows[0].result;
}

test("claimed Tasks stop when runtime or policy changes before admission and publication", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const created = await mutate(db, "create", createPayload()),
      run = await claim(db, created.id);
    await db.exec("update public.scheduled_task_runtime set enabled=false");
    await assert.rejects(begin(db, run), /execution_unavailable/);
    assert.equal(
      (
        await db.query("select public.scheduled_task_check_execution($1,'worker') ready", [
          created.id,
        ])
      ).rows[0].ready,
      false,
    );
    await activate(db);
    await begin(db, run);
    await db.exec("update public.scheduled_task_runtime set policy_version='new-policy'");
    await assert.rejects(
      db.query("select public.read_scheduled_task_saved_context($1,'worker')", [created.id]),
      /authorization_changed/,
    );
    await assert.rejects(
      db.query(
        "select public.settle_scheduled_task_success($1,'worker',$2,$3,'Should not publish')",
        [created.id, run.at, run.runId],
      ),
      /authorization_changed/,
    );
    assert.equal(
      (await db.query("select count(*)::int n from public.app_notifications")).rows[0].n,
      0,
    );
  } finally {
    await db.close();
  }
});

test("connection grants bind one immutable account and grant generation, never a selected default", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const linked = await gmailGrant(db);
    assert.equal(
      (
        await db.query("select public.validate_scheduled_task_connection_grant($1,$2) ok", [
          owner,
          linked.grant,
        ])
      ).rows[0].ok,
      true,
    );
    await db.query("update public.google_oauth_tokens set grant_id=$1 where id=$2", [
      randomUUID(),
      linked.connection,
    ]);
    assert.equal(
      (
        await db.query("select public.validate_scheduled_task_connection_grant($1,$2) ok", [
          owner,
          linked.grant,
        ])
      ).rows[0].ok,
      false,
    );
    await assert.rejects(
      mutate(db, "create", {
        ...createPayload(),
        contextRefs: [
          { kind: "connected", grantId: linked.grant, provider: "gmail", resource: "abc" },
        ],
      }),
      /connection_unavailable/,
    );
    await assert.rejects(
      db.query(
        "select public.grant_scheduled_task_connection($1,$2,'gmail',$3,$4,'subject',null)",
        [owner, randomUUID(), linked.connection, linked.generation],
      ),
      /connection_unavailable/,
    );
    const acl = (
      await db.query(
        "select has_table_privilege(current_user,'auth.users','SELECT') auth_read,has_function_privilege('authenticated','public.grant_scheduled_task_connection(uuid,uuid,text,text,text,text,text[])','EXECUTE') browser_write",
      )
    ).rows[0];
    assert.deepEqual(acl, { auth_read: false, browser_write: false });
  } finally {
    await db.close();
  }
});

test("event delivery is idempotent, filters are explicit, and each accepted event settles once", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const linked = await gmailGrant(db);
    const created = await mutate(db, "create", {
      title: "Inbox updates",
      prompt: "Summarize the incoming message.",
      repeat: "none",
      triggerMode: "event",
      timezone: "UTC",
      eventTriggers: [
        {
          provider: "gmail",
          grantId: linked.grant,
          resource: "inbox",
          author: "sender@example.com",
          contains: "Project",
        },
      ],
    });
    const admit = async (key, event) =>
      (
        await db.query("select public.admit_scheduled_task_event($1,$2,$3) n", [
          linked.grant,
          key,
          JSON.stringify(event),
        ])
      ).rows[0].n;
    const event = {
      occurredAt: new Date(Date.now() + 1000).toISOString(),
      resource: "inbox",
      author: "sender@example.com",
      title: "Project update",
      text: "Source content",
    };
    assert.equal(await admit("gmail:1", { ...event, author: "other@example.com" }), 0);
    assert.equal(await admit("gmail:1", event), 1);
    assert.equal(await admit("gmail:1", event), 0);
    const run = await claim(db, created.id);
    assert.deepEqual((await begin(db, run)).event, event);
    await db.query("select public.settle_scheduled_task_success($1,'worker',$2,$3,'Result')", [
      created.id,
      run.at,
      run.runId,
    ]);
    await assert.rejects(
      db.query("select public.settle_scheduled_task_success($1,'worker',$2,$3,'Duplicate')", [
        created.id,
        run.at,
        run.runId,
      ]),
      /lease_not_owned/,
    );
    assert.equal(await admit("gmail:1", event), 0);
    assert.equal(await admit("gmail:2", event), 1);
    const next = await claim(db, created.id);
    assert.notEqual(next.runId, run.runId);
    assert.equal(
      (await db.query("select count(*)::int n from public.app_notifications")).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});

test("revocation and account deletion fence leased work before context or results can escape", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const linked = await gmailGrant(db);
    const created = await mutate(db, "create", {
      ...createPayload(),
      contextRefs: [
        { kind: "connected", grantId: linked.grant, provider: "gmail", resource: "abc" },
      ],
    });
    const run = await claim(db, created.id);
    await begin(db, run);
    await db.query("select public.revoke_scheduled_task_connection($1,$2)", [owner, linked.grant]);
    assert.equal(
      (
        await db.query("select public.scheduled_task_check_execution($1,'worker') ready", [
          created.id,
        ])
      ).rows[0].ready,
      false,
    );
    assert.equal(
      (await db.query("select status from public.scheduled_task_runs where id=$1", [run.runId]))
        .rows[0].status,
      "canceled",
    );
    const next = await mutate(db, "create", createPayload()),
      leased = await claim(db, next.id);
    await begin(db, leased);
    await db.query("insert into public.account_deletion_fences(user_id) values($1)", [owner]);
    await assert.rejects(
      db.query("select public.read_scheduled_task_saved_context($1,'worker')", [next.id]),
      /account_unavailable/,
    );
    await assert.rejects(
      db.query("select public.settle_scheduled_task_success($1,'worker',$2,$3,'No publication')", [
        next.id,
        leased.at,
        leased.runId,
      ]),
      /account_unavailable/,
    );
  } finally {
    await db.close();
  }
});

test("expired leases retain bounded retries and terminal timeout status without duplicate notifications", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const created = await mutate(db, "create", createPayload()),
      run = await claim(db, created.id);
    await begin(db, run);
    await db.query(
      "update public.scheduled_tasks set lease_expires_at=now()-interval '1 second' where id=$1",
      [created.id],
    );
    assert.equal(
      (await db.query("select public.recover_expired_scheduled_task_leases() n")).rows[0].n,
      1,
    );
    const retry = (
      await db.query("select status,retry_after from public.scheduled_tasks where id=$1", [
        created.id,
      ])
    ).rows[0];
    assert.equal(retry.status, "scheduled");
    assert.ok(retry.retry_after);
    await db.query(
      "update public.scheduled_tasks set retry_after=null,execution_attempts=3 where id=$1",
      [created.id],
    );
    const terminal = await claim(db, created.id);
    await begin(db, terminal);
    await db.query(
      "update public.scheduled_tasks set lease_expires_at=now()-interval '1 second' where id=$1",
      [created.id],
    );
    assert.equal(
      (await db.query("select public.recover_expired_scheduled_task_leases() n")).rows[0].n,
      1,
    );
    assert.equal(
      (await db.query("select public.recover_expired_scheduled_task_leases() n")).rows[0].n,
      0,
    );
    assert.equal(
      (await db.query("select status from public.scheduled_tasks where id=$1", [created.id]))
        .rows[0].status,
      "failed",
    );
    assert.equal(
      (await db.query("select count(*)::int n from public.app_notifications")).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});

test("events before task consent or from an unregistered source cannot start new work", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const linked = await gmailGrant(db);
    const payload = {
      title: "Events",
      prompt: "Summarize",
      repeat: "none",
      triggerMode: "event",
      timezone: "UTC",
      eventTriggers: [{ provider: "gmail", grantId: linked.grant, resource: "inbox" }],
    };
    await db.exec("update public.test_event_readiness set enabled=false");
    await assert.rejects(mutate(db, "create", payload), /events_unavailable/);
    await db.exec("update public.test_event_readiness set enabled=true");
    const created = await mutate(db, "create", payload);
    const admit = async (event) =>
      (
        await db.query("select public.admit_scheduled_task_event($1,$2,$3) n", [
          linked.grant,
          randomUUID(),
          JSON.stringify(event),
        ])
      ).rows[0].n;
    assert.equal(
      await admit({ resource: "inbox", occurredAt: new Date(Date.now() - 10000).toISOString() }),
      0,
    );
    await assert.rejects(admit({ resource: "inbox" }), /event_invalid/);
    assert.equal(
      await admit({ resource: "inbox", occurredAt: new Date(Date.now() + 1000).toISOString() }),
      1,
    );
    const run = await claim(db, created.id);
    await begin(db, run);
    await db.exec("update public.test_event_readiness set enabled=false");
    await assert.rejects(
      db.query("select public.scheduled_task_check_execution($1,'worker')", [created.id]),
      /events_unavailable/,
    );
  } finally {
    await db.close();
  }
});

test("Lockdown and malformed settings invalidate existing background connection grants immediately", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const linked = await gmailGrant(db);
    for (const settings of [{ lockdown_mode: true }, "invalid-settings"]) {
      await db.query(
        "insert into public.user_preferences values($1,$2) on conflict(user_id) do update set settings=excluded.settings",
        [owner, JSON.stringify(settings)],
      );
      assert.equal(
        (
          await db.query("select public.validate_scheduled_task_connection_grant($1,$2) ready", [
            owner,
            linked.grant,
          ])
        ).rows[0].ready,
        false,
      );
    }
  } finally {
    await db.close();
  }
});

test("pending copy capacity is enforced inside account locks while completed retries remain idempotent", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const created = await mutate(db, "create", createPayload());
    const firstId = randomUUID();
    let first;
    for (let index = 0; index < 20; index++) {
      const row = await mutate(
        db,
        "shareCopy",
        { email: "other@example.com" },
        { id: created.id, revision: index + 1, mutationId: index === 0 ? firstId : randomUUID() },
      );
      if (index === 0) first = row;
    }
    await assert.rejects(
      mutate(db, "shareCopy", { email: "other@example.com" }, { id: created.id, revision: 21 }),
      /copy_capacity/,
    );
    assert.deepEqual(
      await mutate(
        db,
        "shareCopy",
        { email: "other@example.com" },
        { id: created.id, revision: 1, mutationId: firstId },
      ),
      first,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from public.scheduled_task_copy_offers where state='pending'",
        )
      ).rows[0].n,
      20,
    );
  } finally {
    await db.close();
  }
});

test("Tasks export includes both copy sides and safe grant/event metadata without portable authority or raw callback fields", async () => {
  const db = await fixture();
  try {
    await activate(db);
    const linked = await gmailGrant(db);
    const created = await mutate(db, "create", createPayload());
    await mutate(db, "shareCopy", { email: "other@example.com" }, { id: created.id });
    await db.query(
      "insert into public.scheduled_task_events(task_id,user_id,grant_id,event_key,event_data) values($1,$2,$3,'private-delivery-key',$4)",
      [
        created.id,
        owner,
        linked.grant,
        JSON.stringify({
          title: "User-owned content",
          text: "Exportable task source",
          resource: "inbox",
          authorization: "secret-fixture",
        }),
      ],
    );
    const own = (
      await db.query(
        "select * from public.scheduled_task_account_export where user_id=$1 order by id",
        [owner],
      )
    ).rows;
    const received = (
      await db.query(
        "select * from public.scheduled_task_account_export where user_id=$1 order by id",
        [other],
      )
    ).rows;
    assert.equal(own.length, 3);
    assert.equal(received.length, 1);
    assert.equal(received[0].data.direction, "received");
    const serialized = JSON.stringify(own);
    assert.match(serialized, /Exportable task source/);
    assert.doesNotMatch(
      serialized,
      /secret-fixture|private-delivery-key|connection_generation|provider_account_id/,
    );
    assert.ok(!serialized.includes(linked.generation));
    assert.ok(!serialized.includes(linked.connection));
    assert.ok(!serialized.includes(linked.grant));
    assert.equal(new Set(own.map((row) => row.id)).size, own.length);
    await db.exec("set role authenticated");
    await assert.rejects(
      db.query("select * from public.scheduled_task_account_export"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("native event readiness gates the real foundation before create and again after claim", async () => {
  const db = await fixture();
  try {
    await db.exec("reset role;drop function public.scheduled_task_event_grant_ready(uuid)");
    await db.exec(sql("20260905013636_scheduled_task_verified_event_ingress.sql"));
    await db.exec("set role service_role");
    await activate(db);
    const linked = await gmailGrant(db);
    const payload = {
      title: "Native Gmail",
      prompt: "Summarize new message",
      repeat: "none",
      triggerMode: "event",
      timezone: "UTC",
      eventTriggers: [{ provider: "gmail", grantId: linked.grant, resource: "inbox" }],
    };
    await assert.rejects(mutate(db, "create", payload), /events_unavailable/);
    await db.query(
      "insert into public.scheduled_task_event_provider_readiness(provider,active_config,verified_config,heartbeat_at,verified_at) values('gmail',$1,$1,now(),now())",
      ["a".repeat(64)],
    );
    await db.query(
      "insert into public.scheduled_task_gmail_cursors(grant_id,user_id,email,history_id,watch_consent,watch_expires_at) values($1,$2,'owner@example.com','1',true,now()+interval '1 day')",
      [linked.grant, owner],
    );
    const created = await mutate(db, "create", payload);
    await db.query("select public.admit_scheduled_task_event($1,'native-message',$2)", [
      linked.grant,
      JSON.stringify({
        resource: "inbox",
        occurredAt: new Date(Date.now() + 50).toISOString(),
        title: "New message",
      }),
    ]);
    const claimed = await claim(db, created.id);
    await db.query("select public.scheduled_task_event_ingress_rpc('source_disable',$1)", [
      JSON.stringify({ userId: owner, grantId: linked.grant, expectedRevision: 1 }),
    ]);
    const task = (
      await db.query("select next_run_at from public.scheduled_tasks where id=$1", [created.id])
    ).rows[0];
    await assert.rejects(
      db.query("select public.begin_scheduled_task_run($1,'worker',$2,$3)", [
        created.id,
        task.next_run_at,
        "run",
      ]),
      /events_unavailable/,
    );
    assert.equal(
      (await db.query("select has_table_privilege('service_role','auth.users','SELECT') ok"))
        .rows[0].ok,
      false,
    );
  } finally {
    await db.close();
  }
});

test("current task policy permits two Free tasks and preserves consent and plan-scaled capacity", async () => {
  const db = await fixture();
  try {
    await db.exec("reset role");
    await db.exec(sql("20261031014600_scheduled_task_plan_allowances.sql"));
    await db.exec(sql("20261104223100_kova_scheduled_task_active_plan_caps.sql"));
    await db.query("update public.test_plans set tier='free' where user_id=$1", [owner]);
    await db.exec("set role service_role");
    await assert.rejects(mutate(db, "create", createPayload()), /execution_unavailable/);
    await activate(db);
    const task = await mutate(db, "create", createPayload());
    assert.ok(task.taskId);
    assert.ok((await mutate(db, "create", createPayload())).taskId);
    await assert.rejects(mutate(db, "create", createPayload()), /capacity/);
    await mutate(db, "pause", {}, { id: task.taskId, revision: 1 });
    await assert.rejects(mutate(db, "create", createPayload()), /capacity/);
    await mutate(db, "delete", {}, { id: task.taskId, revision: 2 });
    const replacement = await mutate(db, "create", createPayload());
    assert.ok(replacement.taskId);
    await db.exec("reset role");
    await db.query("insert into public.account_deletion_fences(user_id) values($1)", [owner]);
    await db.exec("set role service_role");
    await assert.rejects(
      mutate(db, "pause", {}, { id: replacement.taskId, revision: 1 }),
      /unavailable/,
    );
  } finally {
    await db.close();
  }
});

test("Task claim and run admission enforce the same Free, Plus and Pro daily allowance", async () => {
  const db = await fixture();
  try {
    await db.exec("reset role");
    await db.exec(sql("20261031014600_scheduled_task_plan_allowances.sql"));
    await db.exec("set role service_role");
    await activate(db);
    for (const [tier, limit] of [
      ["free", 4],
      ["plus", 20],
      ["pro", 300],
    ]) {
      await db.query("update public.test_plans set tier=$1 where user_id=$2", [tier, owner]);
      const created = await mutate(db, "create", createPayload());
      await db.query(
        `insert into public.scheduled_task_runs(id,task_id,user_id,scheduled_for,started_at,status)
        select 'synthetic-'||g,$1,$2,now()-make_interval(secs=>g+60),now(),'complete' from generate_series(1,$3::integer) g`,
        [created.id, owner, limit - 1],
      );
      const run = await claim(db, created.id);
      assert.equal((await begin(db, run)).plan, tier);
      await db.query("delete from public.scheduled_task_runs where id=$1", [run.runId]);
      await db.query(
        "insert into public.scheduled_task_runs(id,task_id,user_id,scheduled_for,started_at,status) values('synthetic-limit',$1,$2,now()-interval '1 day',now(),'complete')",
        [created.id, owner],
      );
      await assert.rejects(begin(db, run), /task_daily_capacity/);
      await db.query(
        "update public.scheduled_tasks set status='scheduled',worker_id=null,lease_expires_at=null where id=$1",
        [created.id],
      );
      assert.equal(
        (await db.query("select * from public.claim_due_scheduled_tasks('worker',1,120)")).rows
          .length,
        0,
      );
      await db.query("delete from public.scheduled_tasks where id=$1", [created.id]);
    }
  } finally {
    await db.close();
  }
});

test("a due reminder settles once, keeps the message private, and follows task preferences", async () => {
  const db = await fixture({ reminders: true });
  try {
    await activate(db);
    const privileges = await db.query(`select
      has_function_privilege('anon', 'public.claim_due_scheduled_tasks_with_reminders(text,integer,integer)', 'EXECUTE') as anon,
      has_function_privilege('authenticated', 'public.claim_due_scheduled_tasks_with_reminders(text,integer,integer)', 'EXECUTE') as authenticated,
      has_function_privilege('service_role', 'public.claim_due_scheduled_tasks_with_reminders(text,integer,integer)', 'EXECUTE') as service`);
    assert.deepEqual(privileges.rows[0], { anon: false, authenticated: false, service: true });
    const createReminder = () =>
      mutate(db, "create", {
        ...createPayload(),
        title: "Private reminder title",
        prompt: "Private reminder message",
        repeat: "none",
        taskKind: "reminder",
      });
    const settle = (run) =>
      db.query("select * from public.settle_scheduled_task_success($1,'worker',$2,$3,$4)", [
        run.task.id,
        run.at,
        run.runId,
        "Private reminder message",
      ]);
    const configId = "a".repeat(64);
    const push = async (operation, args = {}) =>
      (
        await db.query("select public.web_push_rpc($1,$2,$3) result", [
          owner,
          operation,
          JSON.stringify({ configId, ...args }),
        ])
      ).rows[0].result;
    const device = randomUUID();
    await push("heartbeat");
    await push("subscribe", {
      id: device,
      endpointHash: "b".repeat(64),
      sealed: "encrypted-subscription-only",
      deviceSecretHash: "c".repeat(64),
    });

    const first = await createReminder();
    const run = await claim(db, first.id, { reminders: true });
    assert.equal((await begin(db, run)).task.task_kind, "reminder");
    assert.equal((await settle(run)).rows[0].delivery_status, "sent");
    await assert.rejects(settle(run), /lease_not_owned/);
    const inbox = await db.query(
      "select owner_id,type,title,safe_preview,action_url from app_notifications",
    );
    assert.deepEqual(inbox.rows, [
      {
        owner_id: owner,
        type: "reminder_ready",
        title: "Reminder ready",
        safe_preview: "Your scheduled reminder is ready. Open Tasks to view it.",
        action_url: "/scheduled-tasks?taskId=" + first.id,
      },
    ]);
    assert.equal(
      (await db.query("select result_summary from scheduled_task_runs where id=$1", [run.runId]))
        .rows[0].result_summary,
      "Private reminder message",
    );

    const workerId = randomUUID();
    const delivery = await push("claim", { workerId });
    assert.equal(delivery.id, device);
    assert.equal(
      (await db.query("select event_category from web_push_subscriptions where id=$1", [device]))
        .rows[0].event_category,
      "tasks",
    );

    await db.query("insert into notification_preferences values($1,true,$2)", [
      owner,
      JSON.stringify({ tasks: false }),
    ]);
    assert.deepEqual(await push("check", { id: device, workerId, revision: 1 }), {
      eligible: false,
      skip: true,
    });
    const next = await createReminder();
    const muted = await claim(db, next.id, { reminders: true });
    await begin(db, muted);
    await settle(muted);
    assert.equal((await db.query("select count(*)::int n from app_notifications")).rows[0].n, 1);
  } finally {
    await db.close();
  }
});

async function intervalFixture() {
  const db = await fixture();
  await db.exec("reset role");
  for (const name of [
    "20261031014600_scheduled_task_plan_allowances.sql",
    "20261104223100_kova_scheduled_task_active_plan_caps.sql",
    "20261206014500_kova_scheduled_task_retry_cap.sql",
    "20261220013000_kova_task_intervals.sql",
  ])
    await db.exec(sql(name));
  await db.exec("set role service_role");
  await activate(db);
  return db;
}

test("interval schedules enforce each plan through settlement and recheck after downgrades", async () => {
  const db = await intervalFixture();
  try {
    const plan = (tier) =>
      db.query("update public.test_plans set tier=$1 where user_id=$2", [tier, owner]);
    for (const [tier, min, cap] of [
      ["free", 60, 24],
      ["plus", 30, 48],
      ["pro", 15, 300],
    ]) {
      await plan(tier);
      assert.equal(
        (await db.query("select kova_private.task_daily_limit($1,20) n", [tier])).rows[0].n,
        cap,
      );
      for (const [repeat, minutes] of [
        ["hourly", 60],
        ["every_30_minutes", 30],
        ["every_15_minutes", 15],
      ]) {
        const create = () =>
          mutate(db, "create", {
            ...createPayload(),
            repeat,
            timezone: "UTC",
            run_at: new Date(Date.now() - 10000).toISOString(),
          });
        if (minutes < min) {
          await assert.rejects(create(), /task_frequency_not_allowed/);
          continue;
        }
        const { id } = await create();
        const run = await claim(db, id);
        assert.equal((await begin(db, run)).plan, tier);
        const next = (
          await db.query(
            "select * from public.settle_scheduled_task_success($1,'worker',$2,$3,'test result')",
            [id, run.at, run.runId],
          )
        ).rows[0].next_run_at;
        assert.equal(next.getTime() - run.task.run_at.getTime(), minutes * 60000);
        await db.query("delete from public.scheduled_tasks where id=$1", [id]);
      }
    }
    const { id } = await mutate(db, "create", { ...createPayload(), repeat: "every_15_minutes" });
    const run = await claim(db, id);
    await plan("free");
    await assert.rejects(begin(db, run), /task_plan_required/);
    assert.equal(
      (await db.query("select public.scheduled_task_check_execution($1,'worker') ok", [id])).rows[0]
        .ok,
      false,
    );
    await db.query(
      "update public.scheduled_tasks set status='scheduled',worker_id=null,lease_expires_at=null where id=$1",
      [id],
    );
    assert.equal(
      (await db.query("select * from public.claim_due_scheduled_tasks('worker',1,120)")).rows
        .length,
      0,
    );
    const paused = (
      await db.query(
        "select revision,status,automation_consent_at from public.scheduled_tasks where id=$1",
        [id],
      )
    ).rows[0];
    assert.equal(paused.status, "paused");
    assert.equal(paused.automation_consent_at, null);
    const options = { id, revision: paused.revision };
    await assert.rejects(
      mutate(db, "resume", { repeat: "hourly" }, options),
      /task_frequency_not_allowed/,
    );
    await assert.rejects(
      mutate(db, "edit", { repeat: "every_30_minutes" }, options),
      /task_frequency_not_allowed/,
    );
    const edit = await mutate(db, "edit", { repeat: "hourly" }, options);
    await mutate(db, "resume", {}, { id, revision: edit.revision });
  } finally {
    await db.close();
  }
});

test("intervals preserve phase across clock changes and skip missed runs", async () => {
  const db = await intervalFixture();
  try {
    for (const [anchor, repeat, after, want] of [
      ["2027-03-14 01:45", "every_30_minutes", "2027-03-14T06:45Z", "2027-03-14T07:15Z"],
      ["2027-11-07 00:10", "hourly", "2027-11-07T05:10Z", "2027-11-07T06:10Z"],
      ["2027-01-01 10:07", "every_15_minutes", "2027-02-05T15:41Z", "2027-02-05T15:52Z"],
      ["2027-01-01 10:07", "every_15_minutes", "2026-12-31T15:41Z", "2027-01-01T15:07Z"],
      ["2027-01-31 10:07", "monthly", "2027-01-31T15:07Z", "2027-02-28T15:07Z"],
      ["2027-03-13 10:07", "daily", "2027-03-13T15:07Z", "2027-03-14T14:07Z"],
    ]) {
      const row = (
        await db.query(
          "select kova_private.next_task_occurrence($1,$2,'America/New_York',$3) at_time",
          [anchor, repeat, after],
        )
      ).rows[0];
      assert.equal(row.at_time.getTime(), Date.parse(want));
    }
    await assert.rejects(
      mutate(db, "create", { ...createPayload(), repeat: "every_minute" }),
      /task_frequency_not_allowed/,
    );
    const task = await mutate(db, "create", { ...createPayload(), repeat: "every_15_minutes" });
    const offer = await mutate(db, "shareCopy", { email: "other@example.com" }, { id: task.id });
    await assert.rejects(
      mutate(db, "acceptCopy", { offerId: offer.offerId }, { user: other, revision: 0 }),
      /task_frequency_not_allowed/,
    );
    await db.query("update public.test_plans set tier='plus' where user_id=$1", [owner]);
    await db.query("update public.scheduled_tasks set status='failed' where id=$1", [task.id]);
    const rev = (
      await db.query("select revision from public.scheduled_tasks where id=$1", [task.id])
    ).rows[0].revision;
    await assert.rejects(
      mutate(db, "retry", { repeat: "daily" }, { id: task.id, revision: rev }),
      /task_frequency_not_allowed/,
    );
  } finally {
    await db.close();
  }
});

test("interval account budgets match at claim and admission for every plan", async () => {
  const db = await intervalFixture();
  try {
    for (const [tier, cap] of [
      ["free", 24],
      ["plus", 48],
      ["pro", 300],
    ]) {
      await db.query("update public.test_plans set tier=$1 where user_id=$2", [tier, owner]);
      const { id } = await mutate(db, "create", { ...createPayload(), repeat: "hourly" });
      await db.query(
        `insert into public.scheduled_task_runs(id,task_id,user_id,scheduled_for,started_at,status)
       select 'budget-'||i,$1,$2,now()-make_interval(mins=>i),now(),'complete' from generate_series(1,$3::integer) i`,
        [id, owner, cap - 1],
      );
      const run = await claim(db, id);
      await db.query(
        "insert into public.scheduled_task_runs(id,task_id,user_id,scheduled_for,started_at,status) values('last',$1,$2,now()-interval '2 days',now(),'complete')",
        [id, owner],
      );
      await assert.rejects(begin(db, run), /task_daily_capacity/);
      await db.query(
        "update public.scheduled_tasks set status='scheduled',worker_id=null,lease_expires_at=null where id=$1",
        [id],
      );
      assert.equal(
        (await db.query("select * from public.claim_due_scheduled_tasks('worker',1,120)")).rows
          .length,
        0,
      );
      await db.query("delete from public.scheduled_tasks where id=$1", [id]);
    }
  } finally {
    await db.close();
  }
});

test("deleting a schedule clears its content without refunding today's account allowance", async () => {
  const db = await intervalFixture();
  try {
    await db.query("update public.test_plans set tier='free' where user_id=$1", [owner]);
    const { id } = await mutate(db, "create", { ...createPayload(), repeat: "hourly" });
    await db.query(
      `insert into public.scheduled_task_runs(id,task_id,user_id,scheduled_for,started_at,status)
      select 'spent-'||i,$1,$2,now()-make_interval(mins=>i),now(),'complete' from generate_series(1,24) i`,
      [id, owner],
    );
    const options = { id, mutationId: randomUUID() };
    await mutate(db, "delete", {}, options);
    await mutate(db, "delete", {}, options);
    assert.equal(
      (
        await db.query("select count(*)::int n from public.scheduled_task_runs where task_id=$1", [
          id,
        ])
      ).rows[0].n,
      0,
    );
    const used = async (user) =>
      (await db.query("select kova_private.task_runs_today($1)::int n", [user])).rows[0].n;
    assert.equal(await used(owner), 24);
    assert.equal(await used(other), 0);
    const replacement = await mutate(db, "create", {
      ...createPayload(),
      repeat: "hourly",
      run_at: new Date(Date.now() - 5000).toISOString(),
    });
    assert.equal(
      (await db.query("select * from public.claim_due_scheduled_tasks('worker',1,120)")).rows
        .length,
      0,
    );
    await db.query(
      "update public.scheduled_task_mutation_receipts set created_at=now()-interval '1 day' where mutation_id=$1",
      [options.mutationId],
    );
    assert.equal(await used(owner), 0);
    // Simulate the retry becoming due at the next UTC boundary.
    await db.query("update public.scheduled_tasks set retry_after=now() where id=$1", [
      replacement.id,
    ]);
    await claim(db, replacement.id);
  } finally {
    await db.close();
  }
});
