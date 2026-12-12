import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const member = "33333333-3333-4333-8333-333333333333";
const source = await readFile(
  "supabase/migrations/20261211190000_kova_apple_store_subscriptions.sql",
  "utf8",
);
const previous = await readFile(
  "supabase/migrations/20260904231213_billing_plan_tier_and_atomic_stripe_events.sql",
  "utf8",
);
const originalResolver = previous.match(
  /create or replace function public\.billing_user_plan_tier\(_user_id uuid\)[\s\S]*?\$\$;/u,
)[0];

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema kova_private;
    grant usage on schema kova_private to service_role;
    create table auth.users(id uuid primary key);
    create table public.account_deletion_fences(user_id uuid primary key);
    create table public.banned_users(user_id uuid primary key);
    create table public.family_links(member_id uuid primary key,owner_id uuid not null);
    create function public.family_owner_of(id uuid) returns uuid language sql stable as $$
      select owner_id from public.family_links where member_id=id;
    $$;
    create table public.subscriptions(user_id uuid not null,environment text not null,
      status text not null,current_period_end timestamptz,price_id text);
    create table public.billing_plan_tiers(environment text,stripe_price_id text,tier text);
    insert into public.billing_plan_tiers values('live','fixture_plus','plus'),('live','fixture_pro','pro');
    insert into auth.users values('${owner}'),('${other}'),('${member}');
  `);
  await db.exec(
    originalResolver.replaceAll("billing_user_plan_tier", "test_previous_billing_user_plan_tier"),
  );
  await db.exec(source);
  return db;
}

async function account(db, id = owner, create = true) {
  return (
    await db.query("select public.apple_store_account_context($1::uuid,$2::boolean) value", [
      id,
      create,
    ])
  ).rows[0].value;
}
async function tier(db, id = owner) {
  return (await db.query("select public.billing_user_plan_tier($1::uuid) value", [id])).rows[0]
    .value;
}
async function apply(db, token, changes = {}) {
  const data = {
    userId: owner,
    token,
    environment: "Production",
    original: "100",
    transaction: "200",
    product: "fixture.plus",
    tier: "plus",
    status: 1,
    expires: new Date(Date.now() + 86400_000).toISOString(),
    revoked: false,
    signed: new Date().toISOString(),
    sequence: 1,
    ...changes,
  };
  return (
    await db.query(
      `select public.apple_store_apply_subscription($1::uuid,$2::uuid,$3::text,$4::text,
    $5::text,$6::text,$7::text,$8::integer,$9::timestamptz,$10::boolean,$11::timestamptz,$12::bigint) value`,
      [
        data.userId,
        data.token,
        data.environment,
        data.original,
        data.transaction,
        data.product,
        data.tier,
        data.status,
        data.expires,
        data.revoked,
        data.signed,
        data.sequence,
      ],
    )
  ).rows[0].value;
}

test("Apple subscription database enforces ownership, status freshness and service-only authority", async (t) => {
  const db = await fixture();
  try {
    const own = await account(db);
    const second = await account(db, other);
    assert.notEqual(own.accountToken, owner);
    assert.notEqual(own.accountToken, second.accountToken);
    assert.deepEqual(own, await account(db));
    await t.test(
      "account-bound subscription applies idempotently and participates in paid tier resolution",
      async () => {
        assert.equal(await apply(db, own.accountToken), true);
        assert.equal(await tier(db), "plus");
        assert.equal(await tier(db, other), "free");
        assert.equal(await apply(db, own.accountToken), false);
        assert.equal((await account(db)).subscriptions.length, 1);
      },
    );
    await t.test(
      "a token or original transaction cannot be reassigned to another account",
      async () => {
        await assert.rejects(
          apply(db, second.accountToken, { sequence: 2 }),
          /apple_store_account_mismatch/u,
        );
        await assert.rejects(
          apply(db, second.accountToken, { userId: other, sequence: 2 }),
          /apple_store_account_mismatch/u,
        );
        assert.equal(await tier(db, other), "free");
        assert.equal(await tier(db), "plus");
      },
    );
    await t.test(
      "a delayed active response cannot restore access after a later refund",
      async () => {
        await apply(db, own.accountToken, { revoked: true, status: 5, sequence: 5 });
        assert.equal(await tier(db), "free");
        assert.equal(await apply(db, own.accountToken, { sequence: 4 }), false);
        assert.equal(await tier(db), "free");
        assert.equal(
          await apply(db, own.accountToken, {
            sequence: 20,
            signed: new Date(Date.now() - 60_000).toISOString(),
          }),
          false,
          "later requests cannot replace newer signed revocation evidence",
        );
        assert.equal(await tier(db), "free");
        await apply(db, own.accountToken, { product: "fixture.pro", tier: "pro", sequence: 6 });
        assert.equal(await tier(db), "pro");
      },
    );
    await t.test("expired, billing retry and stale observations do not grant a plan", async () => {
      await apply(db, own.accountToken, { status: 3, sequence: 7 });
      assert.equal(await tier(db), "free");
      await apply(db, own.accountToken, {
        expires: new Date(Date.now() - 1000).toISOString(),
        sequence: 8,
      });
      assert.equal(await tier(db), "free");
      await apply(db, own.accountToken, { status: 4, sequence: 9 });
      assert.equal(await tier(db), "plus");
      await db.exec(
        "update kova_private.apple_store_subscriptions set checked_at=now()-interval '16 minutes'",
      );
      assert.equal(await tier(db), "free");
    });
    await t.test(
      "test transactions are recorded separately and never grant production access",
      async () => {
        await apply(db, second.accountToken, {
          userId: other,
          environment: "Sandbox",
          tier: "pro",
          sequence: 10,
        });
        assert.equal(await tier(db, other), "free");
        assert.equal((await account(db, other)).subscriptions[0].environment, "Sandbox");
      },
    );
    await t.test("family refresh queries include the persisted owner's transactions", async () => {
      await db.query("insert into public.family_links values($1,$2)", [member, owner]);
      const refresh = (
        await db.query("select public.apple_store_refresh_context($1) value", [member])
      ).rows[0].value;
      assert.equal(refresh.length, 2);
      assert.equal(refresh.find((row) => row.userId === owner).accountToken, own.accountToken);
    });
    await t.test(
      "anonymous and authenticated clients have no direct tables or reconciliation permissions",
      async () => {
        for (const role of ["anon", "authenticated"]) {
          for (const table of ["apple_store_accounts", "apple_store_subscriptions"]) {
            const result = await db.query(
              "select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') allowed",
              [role, "kova_private." + table],
            );
            assert.equal(result.rows[0].allowed, false);
          }
          for (const fn of [
            "apple_store_next_observation()",
            "apple_store_account_context(uuid,boolean)",
            "apple_store_owner(uuid)",
            "apple_store_refresh_context(uuid)",
          ]) {
            assert.equal(
              (
                await db.query("select has_function_privilege($1,$2,'EXECUTE') allowed", [
                  role,
                  "public." + fn,
                ])
              ).rows[0].allowed,
              false,
            );
          }
        }
        assert.equal(
          (
            await db.query(
              "select has_function_privilege('service_role','public.apple_store_account_context(uuid,boolean)','EXECUTE') allowed",
            )
          ).rows[0].allowed,
          true,
        );
      },
    );
    await t.test("deletion fences and bans prevent purchase or restore writes", async () => {
      await db.query("insert into public.account_deletion_fences values($1)", [owner]);
      await assert.rejects(
        apply(db, own.accountToken, { sequence: 11 }),
        /apple_store_account_unavailable/u,
      );
      await assert.rejects(account(db), /apple_store_account_unavailable/u);
      assert.equal(
        (await db.query("select public.apple_store_owner($1) value", [own.accountToken])).rows[0]
          .value,
        null,
      );
      await db.query("delete from public.account_deletion_fences where user_id=$1", [owner]);
      await db.query("insert into public.banned_users values($1)", [owner]);
      await assert.rejects(
        apply(db, own.accountToken, { sequence: 12 }),
        /apple_store_account_unavailable/u,
      );
      assert.equal(await tier(db), "free");
      await db.query("delete from public.banned_users where user_id=$1", [owner]);
    });
    await t.test(
      "real account deletion cascades provider ownership; it cannot be silently restored",
      async () => {
        await db.query("delete from auth.users where id=$1", [owner]);
        assert.equal((await account(db, owner, false)).accountToken, null);
        assert.deepEqual((await account(db, owner, false)).subscriptions, []);
        await assert.rejects(
          apply(db, own.accountToken, { sequence: 13 }),
          /apple_store_account_unavailable/u,
        );
      },
    );
  } finally {
    await db.close();
  }
});

test("the Apple extension preserves existing Stripe tier and ambiguity behavior", async () => {
  const db = await fixture();
  try {
    for (const prices of [
      ["fixture_plus"],
      ["fixture_pro"],
      ["unmapped"],
      ["fixture_plus", "fixture_pro"],
      ["fixture_plus", "fixture_plus"],
      [],
    ]) {
      for (const status of ["active", "trialing", "past_due", "canceled", "unpaid", "paused"]) {
        await db.exec("delete from public.subscriptions");
        for (const price of prices)
          await db.query(
            "insert into public.subscriptions values($1,'live',$2,now()+interval '1 day',$3)",
            [owner, status, price],
          );
        const before = (
          await db.query("select public.test_previous_billing_user_plan_tier($1) value", [owner])
        ).rows[0].value;
        assert.equal(await tier(db), before, JSON.stringify({ prices, status }));
      }
    }
    await db.exec("delete from public.subscriptions");
    const own = await account(db);
    await apply(db, own.accountToken, { tier: "pro" });
    await db.query(
      "insert into public.subscriptions values($1,'live','active',now()+interval '1 day','unmapped')",
      [owner],
    );
    assert.equal(await tier(db), "free", "an unresolved Stripe billing conflict remains closed");
  } finally {
    await db.close();
  }
});
