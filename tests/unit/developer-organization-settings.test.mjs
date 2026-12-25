import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const account = "33333333-3333-4333-8333-333333333333";
test("organization rename is owner scoped, audited once, and blocked by account controls", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema kova_private;grant usage on schema kova_private to service_role;
      create function kova_private.auth_user_exists(p_owner uuid) returns boolean language sql as $$select p_owner in ('${owner}'::uuid,'${other}'::uuid)$$;
      create table developer_account_owners(account_id uuid primary key,owner_id uuid not null,name text not null);
      create table account_deletion_fences(user_id uuid primary key);
      create table banned_users(user_id uuid primary key);
      create table user_preferences(user_id uuid primary key,settings jsonb);
      create table account_audit_entries(user_id uuid,event_type text,safe_description text,actor_id uuid,target_id text,result text);
      grant select,update on developer_account_owners to service_role;
      grant select on account_deletion_fences,banned_users,user_preferences to service_role;
      grant select,insert on account_audit_entries to service_role;
      insert into developer_account_owners values('${account}','${owner}','Old name');`);
    await db.exec(
      await readFile("supabase/pending/developer_organization_settings_v1.sql", "utf8"),
    );
    const rename = async (who, name) =>
      (
        await db.query("select rename_developer_organization_v1($1,$2,$3) result", [
          who,
          account,
          name,
        ])
      ).rows[0].result;
    await db.exec("set role authenticated");
    await assert.rejects(rename(owner, "New name"), /permission denied/);
    await db.exec("reset role;set role service_role");
    await assert.rejects(rename(other, "New name"), /developer_owner_required/);
    for (const name of ["", " ", "x".repeat(81), "bad\nname"])
      await assert.rejects(rename(owner, name), /developer_input_invalid/);
    assert.deepEqual(await rename(owner, " New name "), { accountId: account, name: "New name" });
    await rename(owner, "New name");
    const rows = (await db.query("select * from account_audit_entries")).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, owner);
    assert.equal(rows[0].target_id, account);
    assert.ok(!JSON.stringify(rows).includes("New name"));
    await db.exec(
      `reset role;insert into user_preferences values('${owner}','{"lockdown_mode":true}');set role service_role`,
    );
    await assert.rejects(rename(owner, "Denied"), /developer_owner_required/);
    await db.exec(
      `reset role;delete from user_preferences;insert into account_deletion_fences values('${owner}');set role service_role`,
    );
    await assert.rejects(rename(owner, "Denied"), /developer_owner_required/);
    assert.equal(
      (await db.query("select name from developer_account_owners")).rows[0].name,
      "New name",
    );
  } finally {
    await db.close();
  }
});
