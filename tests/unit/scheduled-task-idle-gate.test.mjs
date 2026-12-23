import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const read = (name) =>
  readFileSync(new URL("../../scripts/azure/" + name, import.meta.url), "utf8");
const original = read("supabase-worker-clock.sql").split("$clock$")[1];
const install = read("supabase-task-idle-gate.sql");
test("the clock suppresses idle Azure calls, preserves due work, retries, leases, event intake and email, and rolls back", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema cron; create schema vault;create schema net;create schema extensions;
 create table cron.job(jobid bigint,jobname text,schedule text,active boolean,command text);
 create function cron.alter_job(bigint, command text) returns void language sql as $$update cron.job set command=$2 where jobid=$1$$;
 create table public.scheduled_task_runtime(id boolean,enabled boolean,heartbeat_at timestamptz,enabled_event_providers text[]);
 insert into public.scheduled_task_runtime values(true,true,now(),'{}');
 create table public.scheduled_tasks(status text,automation_consent_at timestamptz,trigger_mode text,retry_after timestamptz,next_run_at timestamptz,run_at timestamptz,lease_expires_at timestamptz);
 create table vault.decrypted_secrets(name text,decrypted_secret text);
 insert into vault.decrypted_secrets values ('kova-clock-scheduled-secret',repeat('x',40)),('kova-clock-email-secret',repeat('y',40));
 create function extensions.hmac(bytea,bytea,text) returns bytea language sql as $$select 'stub'::bytea$$;
 create table public.calls(url text,headers jsonb);
 create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer) returns void language sql as $$insert into public.calls values($1,$3)$$;`);
    await db.query("insert into cron.job values(1,'kova-worker-clock','* * * * *',true,$1)", [
      original,
    ]);
    await db.exec(install);
    await db.exec(install);
    const command = async () => (await db.query("select command from cron.job")).rows[0].command;
    const guarded = await command();
    async function tick(sql, wake) {
      await db.exec("truncate calls;" + sql);
      await db.exec(guarded);
      const urls = (await db.query("select url from calls")).rows.map((c) => c.url);
      assert.deepEqual(urls, [
        ...(wake ? ["https://kovagpt.com/api/internal/scheduled-execution"] : []),
        "https://kovagpt.com/api/internal/email-dispatch",
      ]);
    }
    await tick("", false);
    await tick("update scheduled_task_runtime set heartbeat_at=now()-interval '3 minutes'", true);
    await tick(
      "update scheduled_task_runtime set heartbeat_at=now(); insert into scheduled_tasks values('scheduled',now(),'time',null,now()+interval '2 hours',now(),null)",
      false,
    );
    await tick("update scheduled_tasks set next_run_at=now()", true);
    await tick("update scheduled_tasks set retry_after=now()+interval '30 seconds'", false);
    await tick("update scheduled_tasks set retry_after=now()", true);
    await tick("update scheduled_tasks set status='running',lease_expires_at=now()", true);
    await tick("update scheduled_tasks set status='paused'", false);
    await tick("update scheduled_task_runtime set enabled_event_providers=array['gmail']", true);
    // Replay one UTC day per scenario with the real gate and mock HTTP calls.
    // Advance the age of each timestamp by one minute per tick. A successful
    // worker refreshes its heartbeat, and only a due task advances its schedule.
    await db.exec(`
      create function replay_tick() returns void language plpgsql as $tick$
      ${guarded.split("$run$")[1]}
      $tick$;
      create function replay_day(period integer)
      returns table(task_calls int,email_calls int,due_runs int) language plpgsql as $day$
      begin
        truncate calls,scheduled_tasks;
        update scheduled_task_runtime set heartbeat_at=null,enabled_event_providers='{}';
        if period>0 then
          insert into scheduled_tasks values('scheduled',now(),'time',null,now()+interval '1 minute',now(),null);
        end if;
        task_calls:=0; email_calls:=0; due_runs:=0;
        for tick in 1..1440 loop
          update scheduled_task_runtime set heartbeat_at=heartbeat_at-interval '1 minute';
          update scheduled_tasks set next_run_at=next_run_at-interval '1 minute';
          perform replay_tick();
          if exists(select 1 from calls where url like '%/scheduled-execution') then
            task_calls:=task_calls+1;
            update scheduled_task_runtime set heartbeat_at=now();
            update scheduled_tasks set next_run_at=next_run_at+make_interval(mins=>period) where next_run_at<=now();
            if found then due_runs:=due_runs+1; end if;
          end if;
          if exists(select 1 from scheduled_tasks where next_run_at<=now()) then raise exception 'missed_tick'; end if;
          if exists(select 1 from calls where url like '%/email-dispatch') then email_calls:=email_calls+1; end if;
          delete from calls;
        end loop;
        return next;
      end $day$;
    `);
    for (const period of [0, 60, 30, 15]) {
      const { rows } = await db.query("select * from replay_day($1)", [period]);
      assert.deepEqual(rows, [
        { task_calls: 480, email_calls: 1440, due_runs: period ? 1440 / period : 0 },
      ]);
    }
    const edge = readFileSync("scripts/scheduled-tasks/edge-clock.sql", "utf8");
    await assert.rejects(db.exec(edge), /task_interval_migration_missing/);
    assert.equal(await command(), guarded);
    await db.exec(`create schema kova_private;
      create function kova_private.task_repeat_allowed(text,text) returns boolean language sql as $$select true$$;`);
    await assert.rejects(db.exec(edge), /edge_clock_credentials_missing/);
    assert.equal(await command(), guarded);
    await db.exec(`insert into vault.decrypted_secrets values
      ('kova-clock-edge-anon',repeat('a',40)),('kova-clock-edge-task',repeat('b',40));`);
    await db.exec(edge);
    await db.exec(edge);
    const switched = await command();
    assert.ok(!switched.includes("kovagpt.com/api/internal/scheduled-execution"));
    await db.exec(
      "truncate calls;update scheduled_task_runtime set heartbeat_at=now();truncate scheduled_tasks;",
    );
    await db.exec(switched);
    const email = "https://kovagpt.com/api/internal/email-dispatch";
    assert.deepEqual((await db.query("select url from calls")).rows, [{ url: email }]);
    await db.exec(
      "truncate calls;insert into scheduled_tasks values('scheduled',now(),'time',null,now(),now(),null)",
    );
    await db.exec(switched);
    const calls = (await db.query("select * from calls")).rows;
    assert.equal(calls.length, 2);
    assert.equal(
      calls[0].url,
      "https://mfbycmbjygcfkrsuepxf.supabase.co/functions/v1/scheduled-execution",
    );
    assert.equal(calls[0].headers.Authorization, "Bearer " + "a".repeat(40));
    assert.equal(calls[0].headers["x-kova-task-secret"], "b".repeat(40));
    assert.equal(calls[1].url, email);
    assert.equal(calls[1].headers["x-kova-task-secret"], undefined);
    await db.exec(
      "truncate calls;delete from vault.decrypted_secrets where name='kova-clock-edge-task'",
    );
    await db.exec(switched);
    assert.deepEqual((await db.query("select url from calls")).rows, [{ url: email }]);
    await db.exec(edge.replace("boolean := true", "boolean := false"));
    assert.equal(await command(), guarded);
    await db.exec(install.replace("boolean := true", "boolean := false"));
    assert.equal(await command(), original);
    await db.exec("update cron.job set command='changed'");
    await assert.rejects(db.exec(install), /unexpected_worker_clock_body/);
  } finally {
    await db.close();
  }
});
