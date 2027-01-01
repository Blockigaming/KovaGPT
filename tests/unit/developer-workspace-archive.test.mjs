import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const [owner, other, account, otherAccount, project, sibling, otherProject] = [
  1, 2, 3, 4, 5, 6, 7,
].map(id);
test("workspace archive is scoped, idempotent, and never restores retired credentials", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema kova_private;grant usage on schema kova_private to service_role;
      create function kova_private.auth_user_exists(p_owner uuid) returns boolean language sql as $$select p_owner in ('${owner}'::uuid,'${other}'::uuid)$$;
      create table developer_account_owners(account_id uuid primary key,owner_id uuid not null);
      create table developer_projects(id uuid primary key,account_id uuid not null,name text default 'project');
      create table developer_billing_keys(id uuid primary key default gen_random_uuid(),account_id uuid not null,project_id uuid not null,enabled boolean not null,revoked_at timestamptz,expires_at timestamptz not null);
      create table developer_organization_members_v1(account_id uuid,user_id uuid,role text,state text);
      create table developer_service_accounts_v1(account_id uuid,project_id uuid);
      create table account_deletion_fences(user_id uuid primary key);
      create table banned_users(user_id uuid primary key);
      create table user_preferences(user_id uuid primary key,settings jsonb);
      create table account_audit_entries(id uuid primary key default gen_random_uuid(),user_id uuid,event_type text,safe_description text,actor_id uuid,target_id text,result text,created_at timestamptz default now());
      grant select,update on developer_account_owners to service_role;
      grant select,insert,update on developer_projects,developer_billing_keys,developer_organization_members_v1,developer_service_accounts_v1 to service_role;
      grant select on account_deletion_fences,banned_users,user_preferences to service_role;
      grant select,insert on account_audit_entries to service_role;
      insert into developer_account_owners values('${account}','${owner}'),('${otherAccount}','${other}');
      insert into developer_projects(id,account_id) values('${project}','${account}'),('${sibling}','${account}'),('${otherProject}','${otherAccount}');`);
    for (const migration of ["developer_security_settings_v1", "developer_workspace_archive_v1"])
      await db.exec(await readFile(`supabase/pending/${migration}.sql`, "utf8"));
    const archive = async (actor, a, p, state) =>
      (
        await db.query("select manage_developer_archive_v1($1,$2,$3,$4) result", [
          actor,
          a,
          p,
          state,
        ])
      ).rows[0].result;
    const issue = async (a, p) =>
      (
        await db.query(
          "insert into developer_billing_keys(account_id,project_id,enabled,expires_at) values($1,$2,true,now()+interval '1 day') returning id",
          [a, p],
        )
      ).rows[0].id;
    await db.exec("set role authenticated");
    await assert.rejects(archive(owner, account, project, true), /permission denied/);
    await db.exec("reset role;set role service_role");
    await assert.rejects(archive(other, account, project, true), /developer_owner_required/);
    await assert.rejects(archive(owner, account, otherProject, true), /developer_owner_required/);
    const old = await issue(account, project);
    const siblingKey = await issue(account, sibling);
    const otherKey = await issue(otherAccount, otherProject);
    assert.deepEqual(await archive(owner, account, project, true), {
      archived: true,
      retiredKeys: 1,
    });
    assert.deepEqual(await archive(owner, account, project, true), {
      archived: true,
      retiredKeys: 0,
    });
    await assert.rejects(issue(account, project), /developer_workspace_archived/);
    await assert.rejects(
      db.query("insert into developer_service_accounts_v1 values($1,$2)", [account, project]),
      /developer_workspace_archived/,
    );
    await assert.rejects(
      db.query("update developer_projects set name='changed' where id=$1", [project]),
      /developer_workspace_archived/,
    );
    assert.deepEqual(await archive(owner, account, null, true), { archived: true, retiredKeys: 1 });
    await assert.rejects(archive(owner, account, project, false), /developer_workspace_archived/);
    await assert.rejects(
      db.query("insert into developer_projects(id,account_id) values($1,$2)", [id(9), account]),
      /developer_workspace_archived/,
    );
    await assert.rejects(
      db.query("insert into developer_organization_members_v1 values($1,$2,'viewer','invited')", [
        account,
        other,
      ]),
      /developer_workspace_archived/,
    );
    await archive(owner, account, null, false);
    await assert.rejects(issue(account, project), /developer_workspace_archived/);
    await archive(owner, account, project, false);
    await issue(account, project);
    const keys = (
      await db.query("select id,enabled,revoked_at from developer_billing_keys where id=any($1)", [
        [old, siblingKey, otherKey],
      ])
    ).rows;
    assert.ok(keys.filter((k) => k.id !== otherKey).every((k) => !k.enabled && k.revoked_at));
    assert.ok(keys.find((k) => k.id === otherKey).enabled);
    assert.equal(
      (await db.query("select count(*)::int n from account_audit_entries")).rows[0].n,
      4,
    );
    const audit = (
      await db.query("select manage_developer_security_v1($1,'get',$2::jsonb) result", [
        owner,
        JSON.stringify({ accountId: account }),
      ])
    ).rows[0].result;
    assert.equal(audit.events.length, 4);
    assert.ok(
      audit.events.every((e) =>
        ["developer_workspace_archived", "developer_workspace_restored"].includes(e.event_type),
      ),
    );
    await db.exec(
      `reset role;insert into account_deletion_fences values('${owner}');set role service_role`,
    );
    await assert.rejects(archive(owner, account, null, true), /developer_owner_required/);
  } finally {
    await db.close();
  }
});
