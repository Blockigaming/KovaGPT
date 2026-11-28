import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const [owner, other, account, otherAccount, project, otherProject] = [1, 2, 3, 4, 5, 6].map(id);
test("organization and project credential policy is enforced atomically and audit projection is owner-only", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema kova_private;grant usage on schema kova_private to service_role;
      create function kova_private.auth_user_exists(p_owner uuid) returns boolean language sql as $$select p_owner in ('${owner}'::uuid,'${other}'::uuid)$$;
      create table developer_account_owners(account_id uuid primary key,owner_id uuid not null);
      create table developer_projects(id uuid primary key,account_id uuid not null);
      create table developer_billing_keys(id uuid primary key default gen_random_uuid(),account_id uuid not null,project_id uuid not null,enabled boolean not null,revoked_at timestamptz,expires_at timestamptz not null);
      create table account_deletion_fences(user_id uuid primary key);
      create table banned_users(user_id uuid primary key);
      create table user_preferences(user_id uuid primary key,settings jsonb);
      create table account_audit_entries(id uuid primary key default gen_random_uuid(),user_id uuid,event_type text,safe_description text,actor_id uuid,target_id text,result text,created_at timestamptz default now());
      grant select,update on developer_account_owners,developer_projects to service_role;
      grant select,insert,update on developer_billing_keys to service_role;
      grant select on account_deletion_fences,banned_users,user_preferences to service_role;
      grant select,insert on account_audit_entries to service_role;
      insert into developer_account_owners values('${account}','${owner}'),('${otherAccount}','${other}');
      insert into developer_projects values('${project}','${account}'),('${otherProject}','${otherAccount}');`);
    await db.exec(await readFile("supabase/pending/developer_security_settings_v1.sql", "utf8"));
    const manage = async (actor, op, input) =>
      (
        await db.query("select manage_developer_security_v1($1,$2,$3::jsonb) result", [
          actor,
          op,
          JSON.stringify(input),
        ])
      ).rows[0].result;
    const issue = async (a, p, days) =>
      (
        await db.query(
          "insert into developer_billing_keys(account_id,project_id,enabled,expires_at) values($1,$2,true,now()+make_interval(days=>$3)) returning id",
          [a, p, days],
        )
      ).rows[0].id;
    const set = (days, paused = false, p = null) =>
      manage(owner, "set_policy", { accountId: account, projectId: p, days, paused });
    await db.exec("set role authenticated");
    await assert.rejects(manage(owner, "get", { accountId: account }), /permission denied/);
    await db.exec("reset role;set role service_role");
    await assert.rejects(manage(other, "get", { accountId: account }), /developer_owner_required/);
    await assert.rejects(
      manage(owner, "set_policy", {
        accountId: account,
        projectId: otherProject,
        days: 1,
        paused: false,
      }),
      /developer_owner_required/,
    );
    await assert.rejects(issue(account, otherProject, 1), /developer_key_policy_denied/);
    const old = await issue(account, project, 80);
    await set(30);
    await set(7, false, project);
    await set(7, false, project);
    await assert.rejects(issue(account, project, 8), /developer_key_policy_denied/);
    await issue(account, project, 7);
    await issue(otherAccount, otherProject, 80);
    await set(30, true);
    await assert.rejects(issue(account, project, 1), /developer_key_policy_denied/);
    // Rotation rollback must preserve the old key when the replacement is denied.
    await db.exec("begin");
    await db.query("update developer_billing_keys set enabled=false,revoked_at=now() where id=$1", [
      old,
    ]);
    await assert.rejects(issue(account, project, 1), /developer_key_policy_denied/);
    await db.exec("rollback");
    assert.equal(
      (await db.query("select enabled from developer_billing_keys where id=$1", [old])).rows[0]
        .enabled,
      true,
    );
    await db.query("update developer_billing_keys set enabled=false,revoked_at=now() where id=$1", [
      old,
    ]);
    await assert.rejects(
      db.query("update developer_billing_keys set enabled=true,revoked_at=null where id=$1", [old]),
      /developer_key_policy_denied/,
    );
    await db.exec(
      `reset role;insert into account_audit_entries(user_id,event_type,safe_description,target_id,result) values('${other}','developer_key_issue','other secret','other key','success'),('${owner}','consumer_event','private consumer content','consumer','success');set role service_role`,
    );
    const view = await manage(owner, "get", { accountId: account, projectId: project });
    assert.deepEqual(view.organization, { days: 30, paused: true });
    assert.deepEqual(view.project, { days: 7, paused: false });
    assert.equal(view.events.length, 3);
    assert.ok(
      view.events.every(
        (e) => Object.keys(e).sort().join(",") === "created_at,event_type,id,result",
      ),
    );
    await db.exec(
      `reset role;insert into account_deletion_fences values('${owner}');set role service_role`,
    );
    await assert.rejects(set(90), /developer_owner_required/);
  } finally {
    await db.close();
  }
});
