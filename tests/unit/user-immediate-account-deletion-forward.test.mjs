import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

// The monthly lifecycle suite is a frozen reviewed input of
// scripts/release/monthly-lifecycle-native.py, so the later self-service
// deletion migration is exercised here against the same installed schema.
// One embedded backend does not prove native multi-session contention.
const MIGRATION = "supabase/migrations/20261030141704_kova_monthly_intro_lifecycle_forward.sql";
const CANONICAL =
  "supabase/migrations/20260904231213_billing_plan_tier_and_atomic_stripe_events.sql";
const SUMMARY_FORWARD =
  "supabase/migrations/20261029235133_kova_production_subscription_summary_read_only_forward.sql";
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const MEMBER = "33333333-3333-4333-8333-333333333333";
const PLUS = "price_1UAzhHAEZlsb6DBYWw2oUCeO";
const PRO = "price_1UEw6FAEZlsb6DBYuksCKOBR";
const OLD_PRO = "price_1UAzhRAEZlsb6DBYlafU4mhc";

async function fixture() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create schema kova_private;
      revoke all on schema kova_private from public,anon,authenticated;
      grant usage on schema kova_private to service_role;
      grant usage on schema auth to anon, authenticated, service_role;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${USER}'),('${OTHER}'),('${MEMBER}');
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table public.family_links(member_id uuid primary key, owner_id uuid not null);
      create function public.family_owner_of(_user_id uuid) returns uuid
        language sql stable as $$ select owner_id from public.family_links where member_id=_user_id $$;
      create table public.account_deletion_fences (
        user_id uuid primary key references auth.users(id) on delete cascade,
        requested_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      alter table public.account_deletion_fences enable row level security;
      grant all on public.account_deletion_fences to service_role;
      create table public.billing_plan_tiers(
        environment text not null,
        stripe_price_id text not null,
        lookup_key text not null,
        tier text not null,
        primary key(environment,stripe_price_id)
      );
      alter table public.billing_plan_tiers enable row level security;
      grant select on public.billing_plan_tiers to service_role;
      create table public.subscriptions(
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references auth.users(id) on delete cascade,
        stripe_subscription_id text not null unique,
        stripe_customer_id text not null,
        product_id text not null,
        price_id text not null,
        status text not null default 'active',
        current_period_start timestamptz,
        current_period_end timestamptz,
        cancel_at_period_end boolean default false,
        environment text not null default 'sandbox',
        created_at timestamptz default now(),
        updated_at timestamptz default now(),
        last_stripe_event_created_at timestamptz,
        last_stripe_event_id text
      );
      alter table public.subscriptions enable row level security;
      grant all on public.subscriptions to service_role;
      create table public.processed_stripe_events(
        event_id text primary key, type text not null,environment text not null,
        processed_at timestamptz not null default now(),correlation_id uuid,
        event_created_at timestamptz,object_id text,outcome text not null default 'claimed',
        customer_id text,subscription_id text,invoice_id text,checkout_session_id text,
        retryable boolean not null default false,payload_hash text
      );
      alter table public.processed_stripe_events enable row level security;
      grant all on public.processed_stripe_events to service_role;
    `);
    await db.exec(`insert into public.billing_plan_tiers values
        ('live','${PLUS}','plus_monthly','plus'),
        ('live','${PRO}','pro_monthly','pro'),
        ('live','${OLD_PRO}','pro_monthly','pro');`);
    const canonical = await readFile(CANONICAL, "utf8");
    const summarySource = await readFile(SUMMARY_FORWARD, "utf8");
    for (const name of [
      "billing_user_plan_tier",
      "effective_user_plan_tier",
      "user_subscription_summary",
    ]) {
      const match = (name === "user_subscription_summary" ? summarySource : canonical).match(
        new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`, "u"),
      );
      assert.ok(match, `canonical ${name} body is available`);
      await db.exec(match[0]);
      await db.exec(`revoke all on function public.${name}(uuid) from public,anon,authenticated;
        grant execute on function public.${name}(uuid) to service_role;`);
    }
    await db.exec(await readFile(MIGRATION, "utf8"));
    await db.exec("set role service_role");
    return db;
  } catch (error) {
    await db.close();
    if (error?.code) {
      // PGlite attaches the complete SQL string to an error. Keep the useful
      // database location without dumping the whole migration for every test.
      throw new Error(
        `${error.code}: ${error.message}${error.position ? ` at SQL position ${error.position}` : ""}${error.where ? ` (${error.where})` : ""}`,
      );
    }
    throw error;
  }
}

async function rpc(db, name, args = []) {
  assert.match(
    name,
    /^(kova_policy_[a-z_]+|kova_monthly_subscription_summary|billing_user_plan_tier|effective_user_plan_tier)$/u,
  );
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`;
  return (await db.query(sql, args)).rows[0].value;
}

async function admin(db, execute) {
  await db.exec("reset role");
  try {
    return await execute();
  } finally {
    await db.exec("set role service_role");
  }
}

async function authCount(db, user = USER) {
  return admin(
    db,
    async () =>
      (await db.query("select count(*)::int as n from auth.users where id=$1", [user])).rows[0].n,
  );
}

async function mapped(db, user = USER, customer = "cus_One", environment = "live") {
  const claim = await rpc(db, "kova_policy_claim_customer", [user, environment]);
  const completed = await rpc(db, "kova_policy_complete_customer", [
    user,
    environment,
    claim.requestId,
    customer,
  ]);
  assert.equal(completed, customer);
  return customer;
}

test("self-service immediate deletion preserves the service-only account fence and billing guards", async () => {
  const db = await fixture();
  try {
    await admin(db, async () => {
      await db.exec(
        await readFile(
          "supabase/migrations/20261201221927_kova_admin_immediate_account_deletion.sql",
          "utf8",
        ),
      );
      await db.exec(
        await readFile(
          "supabase/migrations/20261216193000_kova_user_immediate_account_deletion.sql",
          "utf8",
        ),
      );
      const { rows } = await db.query(`select
        has_function_privilege('anon','public.kova_policy_request_user_immediate_deletion(uuid,uuid,timestamptz)','EXECUTE') as anon,
        has_function_privilege('authenticated','public.kova_policy_request_user_immediate_deletion(uuid,uuid,timestamptz)','EXECUTE') as authenticated,
        has_function_privilege('service_role','public.kova_policy_request_user_immediate_deletion(uuid,uuid,timestamptz)','EXECUTE') as service,
        has_table_privilege('service_role','kova_private.user_immediate_deletion_requests','DELETE') as service_delete,
        has_table_privilege('service_role','kova_private.user_immediate_deletion_requests','UPDATE') as service_update`);
      assert.deepEqual(rows[0], {
        anon: false,
        authenticated: false,
        service: true,
        service_delete: false,
        service_update: false,
      });
    });
    const request = (user, confirmation = user, stamp = new Date().toISOString()) =>
      rpc(db, "kova_policy_request_user_immediate_deletion", [user, confirmation, stamp]);
    await assert.rejects(request(USER, OTHER), /account_immediate_deletion_confirmation_required/);
    await assert.rejects(
      request(USER, USER, new Date(Date.now() - 301000).toISOString()),
      /account_immediate_deletion_confirmation_required/,
    );
    await assert.rejects(
      request(USER, USER, new Date(Date.now() + 31000).toISOString()),
      /account_immediate_deletion_confirmation_required/,
    );
    assert.equal((await rpc(db, "kova_policy_account_status", [USER])).state, "active");
    assert.equal((await rpc(db, "kova_policy_schedule_deletion", [OTHER])).state, "scheduled");
    assert.equal((await rpc(db, "kova_policy_recover_deletion", [OTHER])).state, "active");
    await rpc(db, "kova_policy_claim_customer", [MEMBER, "live"]);
    assert.equal((await request(MEMBER)).state, "finalizing");
    await assert.rejects(
      rpc(db, "kova_policy_begin_finalization", [MEMBER]),
      /billing_policy_checkout_reconciliation_pending/,
    );
    assert.equal(await authCount(db, MEMBER), 1);
    await mapped(db);
    const result = await request(USER);
    assert.equal(result.state, "finalizing");
    assert.deepEqual(await request(USER), result);
    assert.equal((await rpc(db, "kova_policy_account_status", [USER])).state, "finalizing");
    await assert.rejects(
      rpc(db, "kova_policy_recover_deletion", [USER]),
      /account_policy_recovery_closed/,
    );
    assert.ok((await rpc(db, "kova_policy_due_deletions", [2])).includes(USER));
    assert.equal(await authCount(db), 1);
    const claim = await rpc(db, "kova_policy_begin_finalization", [USER]);
    assert.equal(claim.state, "finalizing");
    assert.equal(claim.customers[0].customerId, "cus_One");
    await assert.rejects(rpc(db, "kova_policy_confirm_finalization", [USER, claim.attemptId]));
    await assert.rejects(
      rpc(db, "kova_policy_begin_finalization", [USER]),
      /account_policy_finalization_busy/,
    );
    await assert.rejects(admin(db, () => db.query("delete from auth.users where id=$1", [USER])));
    const fence = await admin(db, () =>
      db.query("select user_id from public.account_deletion_fences where user_id=$1", [USER]),
    );
    assert.equal(fence.rows[0].user_id, USER);
    assert.equal(await authCount(db), 1);
    assert.equal(await authCount(db, OTHER), 1);
    assert.equal((await rpc(db, "kova_policy_account_status", [OTHER])).state, "active");
  } finally {
    await db.close();
  }
});
