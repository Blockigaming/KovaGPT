import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const [owner, other, account, otherAccount, project, sibling, otherProject] = [
  1, 2, 3, 4, 5, 6, 7,
].map(id);
test("prospective retention is scoped, bounded and never extends resource expiry", async () => {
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
      create table developer_files(id uuid default gen_random_uuid(),owner_id uuid,project_id uuid,created_at timestamptz default now(),expires_at timestamptz default now()+interval '30 days');
      create table developer_conversations_v1(like developer_files including defaults);
      create table developer_vector_stores_v1(like developer_files including defaults);
      grant select,insert on developer_files,developer_conversations_v1,developer_vector_stores_v1 to service_role;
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
    for (const migration of [
      "developer_security_settings_v1",
      "developer_workspace_archive_v1",
      "developer_content_retention_v1",
    ])
      await db.exec(await readFile(`supabase/pending/${migration}.sql`, "utf8"));
    const manage = async (actor, op, input) =>
      (
        await db.query("select manage_developer_security_v1($1,$2,$3::jsonb) result", [
          actor,
          op,
          JSON.stringify(input),
        ])
      ).rows[0].result;
    const insert = async (table, who, p, days = 30) =>
      (
        await db.query(
          `insert into ${table}(owner_id,project_id,expires_at) values($1,$2,now()+make_interval(days=>$3)) returning extract(epoch from expires_at-created_at)/86400 days`,
          [who, p, days],
        )
      ).rows[0].days;
    const set = (days, p = null) =>
      manage(owner, "set_retention", { accountId: account, projectId: p, days });
    await db.exec("set role authenticated");
    await assert.rejects(set(7), /permission denied/);
    await db.exec("reset role;set role service_role");
    await assert.rejects(
      manage(other, "set_retention", { accountId: account, days: 7 }),
      /developer_owner_required/,
    );
    await assert.rejects(set(31), /developer_input_invalid/);
    await assert.rejects(set(7, otherProject), /developer_owner_required/);
    assert.equal(Number(await insert("developer_files", owner, project)), 30);
    await set(14);
    await set(7, project);
    await set(7, project);
    for (const table of [
      "developer_files",
      "developer_conversations_v1",
      "developer_vector_stores_v1",
    ]) {
      assert.equal(Number(await insert(table, owner, project)), 7);
      assert.equal(Number(await insert(table, owner, sibling)), 14);
      assert.equal(Number(await insert(table, other, otherProject)), 30);
      assert.equal(Number(await insert(table, owner, project, 2)), 2);
      await assert.rejects(insert(table, other, project), /developer_owner_required/);
    }
    const old = (
      await db.query(
        "select count(*)::int n from developer_files where owner_id=$1 and expires_at-created_at=interval '30 days'",
        [owner],
      )
    ).rows[0].n;
    assert.equal(old, 1);
    const view = await manage(owner, "get", { accountId: account, projectId: project });
    assert.equal(view.organization.retentionDays, 14);
    assert.equal(view.project.retentionDays, 7);
    assert.equal(view.events.length, 2);
    assert.ok(view.events.every((e) => e.event_type === "developer_content_retention_changed"));
  } finally {
    await db.close();
  }
});
