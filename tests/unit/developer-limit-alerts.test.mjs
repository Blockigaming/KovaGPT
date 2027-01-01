import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const [owner, account, organization, project, key, version] = [1, 2, 3, 4, 5, 6].map(id);
async function fixture() {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;grant usage on schema auth to service_role;
  create table auth.users(id uuid primary key);insert into auth.users values('${owner}');
  create table app_notifications(id uuid primary key default gen_random_uuid(),owner_id uuid references auth.users(id),type text,title text,safe_preview text,action_url text,source_entity text,delivery_state text);grant all on app_notifications to service_role;`);
  await db.exec(
    await readFile(
      "supabase/migrations/20260803143000_developer_api_profit_protection.sql",
      "utf8",
    ),
  );
  await db.exec(
    await readFile("supabase/migrations/20260905004111_developer_billing_runtime.sql", "utf8"),
  );
  await db.exec(`create schema kova_private;grant usage on schema kova_private to service_role;
  create function kova_private.auth_user_exists(p_user uuid) returns boolean language sql as $$select exists(select 1 from auth.users where id=p_user)$$;
  grant select on auth.users to service_role;
  create table developer_account_owners(account_id uuid primary key references developer_credit_accounts(id),owner_id uuid not null references auth.users(id));
  create table account_deletion_fences(user_id uuid primary key);
  create table notification_preferences(user_id uuid primary key,in_app_enabled boolean,categories jsonb);
  grant select on developer_account_owners,account_deletion_fences,notification_preferences to service_role;`);
  await db.exec(await readFile("supabase/pending/developer_limit_alerts_v1.sql", "utf8"));
  await db.exec(`insert into developer_credit_accounts(id,organization_id,currency,available_amount) values('${account}','${organization}','USD',100);
 insert into api_pricing_versions(id,version,currency,minimum_request_charge,rounding_increment,allowance_configuration,public_price_configuration,status,approved_by,approved_at,effective_at,expires_at)
 values('${version}',1,'USD',1,.0001,'{}','{}','approved','${owner}',now(),now()-interval '1 hour',now()+interval '1 day');
 insert into developer_billing_keys(id,account_id,project_id,enabled,expires_at,capabilities) values('${key}','${account}','${project}',true,now()+interval '1 day',array['chat']);
 insert into developer_billing_limits values('${account}','organization','${organization}',30,100,100,3),('${account}','project','${project}',30,100,100,3),('${account}','key','${key}',30,100,100,3);
 insert into developer_account_owners values('${account}','${owner}');
 set role service_role;`);
  return db;
}
async function admit(db, name = "request", charge = 20, hash = "a".repeat(64), apiKey = key) {
  const quote = {
    pricingVersionId: version,
    currency: "USD",
    customerCharge: charge,
    maximumReservedCharge: charge,
    promotionalSubsidy: 0,
    estimatedUpstreamCost: 4,
    riskBufferAmount: 1,
    roundingDifference: 0,
    upstreamBreakdown: { input_tokens: 4 },
  };
  return (
    await db.query(
      "select admit_developer_billing($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb) result",
      [apiKey, name, hash, "azure_openai", "luna", "chat", version, JSON.stringify(quote), "{}"],
    )
  ).rows[0].result;
}
test("actual admissions capture scoped thresholds, deliver once, and retain budget enforcement", async () => {
  const db = await fixture();
  try {
    await db.exec(
      "reset role;update developer_billing_limits set request_limit=30,daily_limit=75,monthly_limit=75;set role service_role",
    );
    await admit(db, "first", 30);
    await admit(db, "second", 30);
    assert.equal(
      (await db.query("select count(*)::int n from developer_limit_alerts_v1 where threshold=80"))
        .rows[0].n,
      6,
    );
    await admit(db, "third", 15);
    assert.equal(
      (await db.query("select count(*)::int n from developer_limit_alerts_v1 where threshold=100"))
        .rows[0].n,
      9,
    );
    await assert.rejects(admit(db, "fourth", 1), /developer_budget_exceeded/);
    await admit(db, "third", 15); // duplicate does not add obligations
    const deliver = async (limit = 25) =>
      (await db.query("select deliver_developer_limit_alerts_v1($1) n", [limit])).rows[0].n;
    assert.equal(await deliver(2), 2);
    assert.equal(await deliver(), 13);
    assert.equal(await deliver(), 0);
    const rows = (await db.query("select * from app_notifications")).rows;
    assert.equal(rows.length, 15);
    assert.equal(new Set(rows.map((r) => r.source_entity)).size, 15);
    assert.ok(
      rows.every(
        (r) =>
          r.owner_id === owner &&
          r.type === "usage_threshold" &&
          r.action_url === "/developers/console?section=limits",
      ),
    );
    await db.exec("reset role;set role authenticated");
    await assert.rejects(deliver(), /permission denied/);
    await assert.rejects(db.query("select * from developer_limit_alerts_v1"), /permission denied/);
  } finally {
    await db.close();
  }
});
test("preferences and deletion fences suppress delivery; failed delivery is retried atomically", async () => {
  const db = await fixture();
  try {
    await db.exec(
      "reset role;update developer_billing_limits set request_limit=30,daily_limit=30,monthly_limit=30;set role service_role",
    );
    await admit(db, "first", 30);
    await db.exec(
      "reset role;alter table app_notifications add constraint fixture_failure check(type<>'usage_threshold');set role service_role",
    );
    await assert.rejects(
      db.query("select deliver_developer_limit_alerts_v1(25)"),
      /fixture_failure/,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from developer_limit_alerts_v1 where delivered_at is null",
        )
      ).rows[0].n,
      6,
    );
    await db.exec(
      `reset role;alter table app_notifications drop constraint fixture_failure;insert into notification_preferences values('${owner}',true,'{"billing":false}');set role service_role`,
    );
    assert.equal((await db.query("select deliver_developer_limit_alerts_v1(25) n")).rows[0].n, 0);
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from developer_limit_alerts_v1 where delivered_at is null",
        )
      ).rows[0].n,
      0,
    );
    await db.exec(
      `reset role;delete from notification_preferences;update developer_limit_alerts_v1 set delivered_at=null;insert into account_deletion_fences values('${owner}');set role service_role`,
    );
    assert.equal((await db.query("select deliver_developer_limit_alerts_v1(25) n")).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int n from app_notifications")).rows[0].n, 0);
  } finally {
    await db.close();
  }
});

test("two accounts and projects never receive each other's alerts", async () => {
  const db = await fixture();
  const [otherOwner, otherAccount, otherOrg, otherProject, otherKey] = [11, 12, 13, 14, 15].map(id);
  try {
    await db.exec(`reset role;
      insert into auth.users values('${otherOwner}');
      insert into developer_credit_accounts(id,organization_id,currency,available_amount) values('${otherAccount}','${otherOrg}','USD',100);
      insert into developer_account_owners values('${otherAccount}','${otherOwner}');
      insert into developer_billing_keys(id,account_id,project_id,enabled,expires_at,capabilities) values('${otherKey}','${otherAccount}','${otherProject}',true,now()+interval '1 day',array['chat']);
      insert into developer_billing_limits values('${otherAccount}','organization','${otherOrg}',30,30,30,3),('${otherAccount}','project','${otherProject}',30,30,30,3),('${otherAccount}','key','${otherKey}',30,30,30,3);
      set role service_role`);
    await admit(db, "first", 30);
    await admit(db, "first", 30, "a".repeat(64), otherKey);
    assert.equal((await db.query("select deliver_developer_limit_alerts_v1(25) n")).rows[0].n, 6);
    const rows = (await db.query("select owner_id,source_entity from app_notifications")).rows;
    assert.ok(
      rows.every((r) => r.owner_id === otherOwner && r.source_entity.includes(otherAccount)),
    );
    assert.equal(rows.length, 6);
  } finally {
    await db.close();
  }
});
