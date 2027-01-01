import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const [owner, member, stranger, account, foreign, project, foreignProject] = Array.from(
  { length: 7 },
  (_, i) => `${String(i + 1).repeat(8)}-1111-4111-8111-111111111111`,
);
test("member lifecycle, role enforcement, isolation, expiration and audit", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create schema kova_private;grant usage on schema auth,kova_private to service_role;
      create table auth.users(id uuid primary key);insert into auth.users values('${owner}'),('${member}'),('${stranger}');
      create function kova_private.auth_user_exists(u uuid) returns boolean language sql as $$select exists(select 1 from auth.users where id=u)$$;
      create table developer_account_owners(account_id uuid primary key,owner_id uuid not null,name text not null);
      create table developer_projects(id uuid primary key,account_id uuid not null,name text not null);
      create table account_deletion_fences(user_id uuid primary key);create table banned_users(user_id uuid primary key);create table user_preferences(user_id uuid primary key,settings jsonb);
      create table account_audit_entries(user_id uuid,event_type text,safe_description text,actor_id uuid,target_id text,result text);
      grant select on auth.users,developer_account_owners,account_deletion_fences,banned_users,user_preferences to service_role;
      grant select,update on developer_projects to service_role;grant select,insert on account_audit_entries to service_role;
      insert into developer_account_owners values('${account}','${owner}','Org'),('${foreign}','${stranger}','Other');
      insert into developer_projects values('${project}','${account}','Project'),('${foreignProject}','${foreign}','Private');`);
    await db.exec(await readFile("supabase/pending/developer_organization_members_v1.sql", "utf8"));
    const call = async (actor, action, input = {}) =>
      (
        await db.query("select manage_developer_members_v1($1,$2,$3::jsonb) result", [
          actor,
          action,
          JSON.stringify({ accountId: account, ...input }),
        ])
      ).rows[0].result;
    await db.exec("set role authenticated");
    await assert.rejects(call(owner, "list"), /permission denied/);
    await db.exec("reset role;set role service_role");
    await assert.rejects(
      call(stranger, "invite", { userId: member, role: "viewer" }),
      /owner_required/,
    );
    await assert.rejects(call(owner, "invite", { userId: member, role: "owner" }), /input_invalid/);
    await call(owner, "invite", { userId: member, role: "viewer" });
    await call(owner, "invite", { userId: member, role: "project_manager" }); // no escalation or duplicate
    assert.equal((await call(owner, "list")).roster.length, 1);
    assert.deepEqual((await call(member, "list")).memberships[0].projects, []);
    assert.deepEqual((await call(stranger, "list")).memberships, []);
    await assert.rejects(call(stranger, "accept"), /owner_required/);
    await call(member, "accept");
    await call(member, "accept");
    assert.deepEqual((await call(member, "list")).memberships[0].projects, [
      { id: project, name: "Project" },
    ]);
    await assert.rejects(
      call(member, "rename_member_project", { projectId: project, name: "New" }),
      /owner_required/,
    );
    await assert.rejects(
      call(member, "set_role", { userId: member, role: "project_manager" }),
      /owner_required/,
    );
    await call(owner, "set_role", { userId: member, role: "project_manager" });
    await assert.rejects(
      call(member, "rename_member_project", { projectId: foreignProject, name: "New" }),
      /owner_required/,
    );
    await call(member, "rename_member_project", { projectId: project, name: "New" });
    assert.equal((await call(member, "list")).memberships[0].projects[0].name, "New");
    await db.exec(
      `reset role;insert into account_deletion_fences values('${owner}');set role service_role`,
    );
    assert.deepEqual((await call(member, "list")).memberships, []);
    await assert.rejects(
      call(member, "rename_member_project", { projectId: project, name: "Denied" }),
      /owner_required/,
    );
    await db.exec("reset role;delete from account_deletion_fences;set role service_role");
    await call(owner, "remove", { userId: member });
    await assert.rejects(
      call(member, "rename_member_project", { projectId: project, name: "Denied" }),
      /owner_required/,
    );
    await call(owner, "invite", { userId: member, role: "viewer" });
    await db.exec(
      "reset role;update developer_organization_members_v1 set expires_at=now()-interval '1 day';set role service_role",
    );
    await assert.rejects(call(member, "accept"), /owner_required/);
    assert.deepEqual((await call(member, "list")).memberships, []);
    await call(owner, "invite", { userId: member, role: "viewer" });
    await call(member, "decline");
    await call(owner, "invite", { userId: member, role: "viewer" });
    await call(member, "accept");
    await call(member, "leave");
    assert.deepEqual((await call(member, "list")).memberships, []);
    const audits = (await db.query("select * from account_audit_entries")).rows;
    assert.ok(audits.every((a) => a.user_id === owner));
    assert.equal(audits.filter((a) => a.event_type === "developer_members_accept").length, 2);
  } finally {
    await db.close();
  }
});
