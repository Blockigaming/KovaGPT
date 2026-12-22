import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(
  "supabase/migrations/20261211183000_kova_hosted_apple_auth.sql",
  "utf8",
);
const policy = await readFile(
  "supabase/migrations/20261030141704_kova_monthly_intro_lifecycle_forward.sql",
  "utf8",
);
const adminPolicy = await readFile(
  "supabase/migrations/20261201221927_kova_admin_immediate_account_deletion.sql",
  "utf8",
);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const envelope = "v1.encrypted-fixture-provider-refresh-token";
const nonceEnvelope = "v1.encrypted-fixture-raw-nonce-envelope";
const at = () => new Date().toISOString();

async function fixture() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema kova_private;
      grant usage on schema kova_private to service_role;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,
        deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean default false,
        raw_app_meta_data jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz);
      create table auth.identities(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,
        provider text not null,provider_id text not null,identity_data jsonb,last_sign_in_at timestamptz,
        unique(provider,provider_id));
      create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade);
      create table auth.mfa_factors(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,status text);
      create table public.banned_users(user_id uuid primary key);
      create table public.account_deletion_fences(user_id uuid primary key references auth.users(id) on delete cascade,
        requested_at timestamptz default now(),updated_at timestamptz default now(),started_at timestamptz default now());
      grant select,insert,update on public.account_deletion_fences to service_role;
      create table kova_private.auth_legacy_retirements(account_id uuid primary key,retired_at timestamptz default now());
    `);
    // Execute the actual lifecycle, including the current admin override. This
    // fixture deliberately has no owned identity or session store.
    await db.exec(
      policy.slice(
        policy.indexOf("create table public.kova_policy_accounts"),
        policy.indexOf("create function public.kova_policy_claim_customer"),
      ),
    );
    await db.exec(
      policy.slice(
        policy.indexOf("create function public.kova_policy_account_status"),
        policy.indexOf("create function public.kova_policy_apply_legacy_event"),
      ),
    );
    await db.exec(adminPolicy);
    await db.exec(migration);
    return db;
  } catch (error) {
    await db.close();
    throw new Error(
      `${error.code ?? ""}: ${error.message}${error.where ? ` (${error.where})` : ""}`,
    );
  }
}
function databaseTest(name, run) {
  test(name, async () => {
    const db = await fixture();
    try {
      await run(db);
    } finally {
      await db.close();
    }
  });
}
const scalar = async (db, sql, args = []) => (await db.query(sql, args)).rows[0].value;
async function challenge(
  db,
  {
    subject = "apple-subject",
    consume = true,
    stage = true,
    refresh = envelope,
    now = at(),
    expires = new Date(Date.parse(now) + 240000).toISOString(),
  } = {},
) {
  const label = randomUUID();
  await db.query("select public.kova_auth_create_apple_challenge($1,$2,$3,$4,$5,$6)", [
    digest(label),
    digest(`browser-${label}`),
    digest(`nonce-${label}`),
    nonceEnvelope,
    expires,
    now,
  ]);
  if (consume)
    await db.query("select * from public.kova_auth_consume_apple_challenge($1,$2,$3)", [
      digest(label),
      digest(`browser-${label}`),
      now,
    ]);
  if (stage)
    await db.query("select public.kova_auth_stage_apple_credentials($1,$2,$3,$4)", [
      digest(label),
      subject,
      refresh,
      now,
    ]);
  return { label, digest: digest(label), subject, refresh, now, expires };
}
async function appleUser(
  db,
  { subject = "apple-subject", flow, email = "apple@example.invalid", id = randomUUID() } = {},
) {
  flow ??= await challenge(db, { subject });
  const identity = randomUUID();
  await db.exec("begin");
  try {
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),$3)",
      [id, email, { provider: "apple", providers: ["apple"] }],
    );
    await db.query("update auth.users set updated_at=clock_timestamp() where id=$1", [id]);
    await db.query(
      "insert into auth.identities(id,user_id,provider,provider_id,identity_data,last_sign_in_at) values($1,$2,'apple',$3,$4,now())",
      [identity, id, subject, { sub: subject, email, email_verified: true }],
    );
    await db.exec("commit");
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
  return { id, identity, subject, flow };
}
async function finish(db, user, flow = user.flow, changes = {}) {
  return scalar(db, "select public.kova_auth_finish_apple($1,$2,$3,$4,$5) value", [
    flow.digest,
    changes.userId ?? user.id,
    changes.subject ?? flow.subject,
    changes.refresh ?? flow.refresh,
    changes.now ?? at(),
  ]);
}
async function target(db, subject, email = null) {
  return (
    await db.query("select * from public.kova_auth_check_apple_target($1,$2)", [subject, email])
  ).rows;
}

databaseTest(
  "hosted Apple readiness derives from active guards, private tables and cascade ownership",
  async (db) => {
    assert.equal(await scalar(db, "select public.kova_auth_apple_ready() value"), true);
    assert.equal(await scalar(db, "select to_regclass('kova_private.auth_accounts') value"), null);
    for (const role of ["anon", "authenticated", "service_role"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(
        db.query("select * from kova_private.auth_apple_tokens"),
        /permission denied/,
      );
      if (role === "service_role")
        assert.equal(await scalar(db, "select public.kova_auth_apple_ready() value"), true);
      else
        await assert.rejects(
          db.query("select public.kova_auth_apple_ready()"),
          /permission denied/,
        );
      await db.exec("reset role");
    }
    for (const [table, trigger] of [
      ["auth.users", "record_apple_user_birth"],
      ["auth.identities", "guard_hosted_apple_identity"],
      ["kova_private.auth_apple_tokens", "auth_apple_revocation_on_delete"],
    ]) {
      await db.exec(`alter table ${table} disable trigger ${trigger}`);
      assert.equal(await scalar(db, "select public.kova_auth_apple_ready() value"), false);
      await db.exec(`alter table ${table} enable trigger ${trigger}`);
    }
  },
);

databaseTest(
  "challenge consumption proves browser binding, expires and is single use",
  async (db) => {
    const flow = await challenge(db, { consume: false, stage: false });
    await assert.rejects(
      db.query("select * from public.kova_auth_consume_apple_challenge($1,$2)", [
        flow.digest,
        digest("another-browser"),
      ]),
      /apple_challenge_invalid/,
    );
    assert.equal(
      await scalar(db, "select consumed_at value from kova_private.auth_apple_challenges"),
      null,
    );
    const result = (
      await db.query("select * from public.kova_auth_consume_apple_challenge($1,$2)", [
        flow.digest,
        digest(`browser-${flow.label}`),
      ])
    ).rows;
    assert.deepEqual(result, [
      { nonce_digest_hex: digest(`nonce-${flow.label}`), nonce_envelope: nonceEnvelope },
    ]);
    await assert.rejects(
      db.query("select * from public.kova_auth_consume_apple_challenge($1,$2)", [
        flow.digest,
        digest(`browser-${flow.label}`),
      ]),
      /apple_challenge_invalid/,
    );
    const expired = await challenge(db, { consume: false, stage: false });
    await assert.rejects(
      db.query("select * from public.kova_auth_consume_apple_challenge($1,$2,$3)", [
        expired.digest,
        digest(`browser-${expired.label}`),
        expired.expires,
      ]),
      /apple_challenge_invalid/,
    );
  },
);

databaseTest(
  "Apple identity requires a staged grant and its same-transaction fresh user",
  async (db) => {
    const user = await appleUser(db);
    assert.equal(
      await scalar(db, "select count(*)::int value from kova_private.auth_apple_user_births"),
      0,
    );
    assert.deepEqual(await target(db, user.subject), [{ account_id: user.id }]);
    await db.query("update auth.identities set last_sign_in_at=clock_timestamp() where id=$1", [
      user.identity,
    ]);
    const established = randomUUID();
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,'old@example.invalid',now(),'{\"provider\":\"apple\"}')",
      [established],
    );
    await challenge(db, { subject: "different-subject" });
    await assert.rejects(
      db.query(
        "insert into auth.identities(id,user_id,provider,provider_id) values($1,$2,'apple','different-subject')",
        [randomUUID(), established],
      ),
      /apple_existing_account_link_forbidden/,
    );
    const withoutGrant = await challenge(db, { subject: "unretained-subject", stage: false });
    await assert.rejects(
      appleUser(db, {
        subject: "unretained-subject",
        flow: withoutGrant,
        email: "other@example.invalid",
      }),
      /apple_verified_grant_required/,
    );
  },
);

databaseTest(
  "verified email collisions and direct hosted auto-linking cannot attach Apple to established accounts",
  async (db) => {
    const existing = randomUUID();
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values($1,'existing@example.invalid',now())",
      [existing],
    );
    await db.query(
      "insert into auth.identities(id,user_id,provider,provider_id,identity_data) values($1,$2,'google','google-subject',$3)",
      [randomUUID(), existing, { email: "existing@example.invalid" }],
    );
    await assert.rejects(
      target(db, "new-apple", "existing@example.invalid"),
      (error) => error.code === "KVA02",
    );
    assert.deepEqual(await target(db, "new-apple", "fresh@example.invalid"), [
      { account_id: null },
    ]);
    await challenge(db, { subject: "new-apple" });
    await assert.rejects(
      db.query(
        "insert into auth.identities(id,user_id,provider,provider_id,identity_data) values($1,$2,'apple','new-apple',$3)",
        [randomUUID(), existing, { sub: "new-apple", email: "existing@example.invalid" }],
      ),
      /apple_existing_account_link_forbidden/,
    );
    assert.deepEqual(
      (await db.query("select provider from auth.identities where user_id=$1", [existing])).rows,
      [{ provider: "google" }],
    );
  },
);

databaseTest("exact Apple identity bindings cannot be reassigned through updates", async (db) => {
  const user = await appleUser(db);
  for (const [column, value] of [
    ["provider", "google"],
    ["provider_id", "changed-subject"],
    ["user_id", randomUUID()],
    ["id", randomUUID()],
  ]) {
    await assert.rejects(
      db.query(`update auth.identities set ${column}=$1 where id=$2`, [value, user.identity]),
      /apple_identity_binding_immutable/,
    );
  }
  await assert.rejects(
    db.query(
      'update auth.identities set identity_data=\'{"sub":"different-subject"}\' where id=$1',
      [user.identity],
    ),
    /apple_identity_invalid/,
  );
});

databaseTest(
  "finish requires staged grant and exact owner while preserving hosted sessions and MFA",
  async (db) => {
    const user = await appleUser(db);
    await db.query("insert into auth.sessions values($1,$2)", [randomUUID(), user.id]);
    await db.query("insert into auth.mfa_factors values($1,$2,'verified')", [
      randomUUID(),
      user.id,
    ]);
    await assert.rejects(
      finish(db, user, user.flow, { userId: randomUUID() }),
      /apple_account_unavailable/,
    );
    await assert.rejects(
      finish(db, user, user.flow, { subject: "different-subject" }),
      /apple_challenge_invalid/,
    );
    await assert.rejects(
      finish(db, user, user.flow, { refresh: "v1.other-encrypted-provider-refresh-token" }),
      /apple_challenge_invalid/,
    );
    assert.equal(await finish(db, user), true);
    await assert.rejects(finish(db, user), /apple_challenge_invalid/);
    assert.deepEqual(
      (
        await db.query(
          "select identity_id,user_id,provider_subject,refresh_envelope from kova_private.auth_apple_tokens",
        )
      ).rows,
      [
        {
          identity_id: user.identity,
          user_id: user.id,
          provider_subject: user.subject,
          refresh_envelope: envelope,
        },
      ],
    );
    assert.equal(await scalar(db, "select count(*)::int value from auth.sessions"), 1);
    assert.equal(await scalar(db, "select count(*)::int value from auth.mfa_factors"), 1);
    assert.equal(
      await scalar(
        db,
        "select pending_refresh_envelope value from kova_private.auth_apple_challenges",
      ),
      null,
    );
    assert.equal(
      await scalar(db, "select public.kova_auth_reject_apple_challenge($1) value", [
        user.flow.digest,
      ]),
      false,
    );
  },
);

databaseTest(
  "fences, public bans, hosted bans and retired authority reject fresh credentials",
  async (db) => {
    for (const mode of ["fence", "public-ban", "hosted-ban", "retired"]) {
      const user = await appleUser(db, {
        subject: `apple-${mode}`,
        email: `${mode}@example.invalid`,
      });
      if (mode === "fence")
        await db.query("insert into public.account_deletion_fences(user_id) values($1)", [user.id]);
      if (mode === "public-ban")
        await db.query("insert into public.banned_users values($1)", [user.id]);
      if (mode === "hosted-ban")
        await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1", [
          user.id,
        ]);
      if (mode === "retired")
        await db.query("insert into kova_private.auth_legacy_retirements(account_id) values($1)", [
          user.id,
        ]);
      await assert.rejects(target(db, user.subject), /apple_account_unavailable/);
      await assert.rejects(finish(db, user), /apple_account_unavailable/);
      await assert.rejects(
        db.query("update auth.identities set last_sign_in_at=clock_timestamp() where id=$1", [
          user.identity,
        ]),
        /apple_account_unavailable/,
      );
    }
    assert.equal(
      await scalar(db, "select count(*)::int value from kova_private.auth_apple_tokens"),
      0,
    );
  },
);

databaseTest(
  "unchanged hosted 30-day scheduling and recovery retain Apple tokens until confirmed final deletion",
  async (db) => {
    const user = await appleUser(db);
    await finish(db, user);
    const schedule = await scalar(db, "select public.kova_policy_schedule_deletion($1) value", [
      user.id,
    ]);
    assert.equal(
      Date.parse(schedule.recoverUntil) - Date.parse(schedule.scheduledAt),
      30 * 86400000,
    );
    assert.deepEqual(await target(db, user.subject), [{ account_id: user.id }]);
    await assert.rejects(
      db.query("select public.kova_policy_begin_finalization($1)", [user.id]),
      /recovery_open/,
    );
    await assert.rejects(
      db.query("delete from auth.users where id=$1", [user.id]),
      /finalization_unconfirmed/,
    );
    assert.equal(
      await scalar(db, "select count(*)::int value from kova_private.auth_apple_revocations"),
      0,
    );
    assert.equal(
      (await scalar(db, "select public.kova_policy_recover_deletion($1) value", [user.id])).state,
      "active",
    );
    await db.query("select public.kova_policy_schedule_deletion($1)", [user.id]);
    await db.query(
      "update public.kova_policy_accounts set scheduled_at=now()-interval '31 days',recover_until=now()-interval '1 day' where user_id=$1",
      [user.id],
    );
    const claim = await scalar(db, "select public.kova_policy_begin_finalization($1) value", [
      user.id,
    ]);
    await assert.rejects(target(db, user.subject), /apple_account_unavailable/);
    assert.equal(
      await scalar(db, "select count(*)::int value from kova_private.auth_apple_tokens"),
      1,
    );
    await db.query("select public.kova_policy_confirm_finalization($1,$2)", [
      user.id,
      claim.attemptId,
    ]);
    await db.query("delete from auth.users where id=$1", [user.id]);
    assert.equal(
      await scalar(db, "select count(*)::int value from kova_private.auth_apple_tokens"),
      0,
    );
    assert.equal(
      await scalar(db, "select state value from public.kova_policy_accounts where user_id=$1", [
        user.id,
      ]),
      "deleted",
    );
    assert.deepEqual(
      (
        await db.query(
          "select refresh_envelope,provider_subject,failed_staged_at from kova_private.auth_apple_revocations",
        )
      ).rows,
      [{ refresh_envelope: envelope, provider_subject: user.subject, failed_staged_at: null }],
    );
    await assert.rejects(
      target(db, user.subject, "fresh@example.invalid"),
      /apple_revocation_pending/,
    );
  },
);

databaseTest(
  "identity unlink queues its credential and revocation requires the current lease",
  async (db) => {
    const user = await appleUser(db);
    await finish(db, user);
    await db.query("delete from auth.identities where id=$1", [user.identity]);
    assert.equal(await scalar(db, "select count(*)::int value from auth.users"), 1);
    const lease = randomUUID();
    const row = (
      await db.query("select * from public.kova_auth_claim_apple_revocation($1)", [lease])
    ).rows[0];
    assert.equal(row.refresh_envelope, envelope);
    assert.deepEqual(
      (await db.query("select * from public.kova_auth_claim_apple_revocation($1)", [randomUUID()]))
        .rows,
      [],
    );
    assert.equal(
      await scalar(db, "select public.kova_auth_ack_apple_revocation($1,$2,true) value", [
        row.id,
        randomUUID(),
      ]),
      false,
    );
    assert.equal(
      await scalar(db, "select public.kova_auth_ack_apple_revocation($1,$2,false) value", [
        row.id,
        lease,
      ]),
      true,
    );
    assert.deepEqual(
      (await db.query("select * from public.kova_auth_claim_apple_revocation($1)", [randomUUID()]))
        .rows,
      [],
    );
    const next = randomUUID(),
      later = new Date(Date.now() + 360000).toISOString();
    assert.equal(
      (
        await db.query("select * from public.kova_auth_claim_apple_revocation($1,$2)", [
          next,
          later,
        ])
      ).rows[0].id,
      row.id,
    );
    assert.equal(
      await scalar(db, "select public.kova_auth_ack_apple_revocation($1,$2,true,$3) value", [
        row.id,
        lease,
        later,
      ]),
      false,
    );
    assert.equal(
      await scalar(db, "select public.kova_auth_ack_apple_revocation($1,$2,true,$3) value", [
        row.id,
        next,
        later,
      ]),
      true,
    );
    assert.equal(
      await scalar(db, "select count(*)::int value from kova_private.auth_apple_revocations"),
      0,
    );
  },
);

databaseTest(
  "crashed sign-ins retain staged credentials until expiry queues revocation",
  async (db) => {
    const flow = await challenge(db);
    const later = new Date(Date.parse(flow.expires) + 1000).toISOString();
    const rows = (
      await db.query("select * from public.kova_auth_claim_apple_revocation($1,$2)", [
        randomUUID(),
        later,
      ])
    ).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].refresh_envelope, flow.refresh);
    assert.equal(
      await scalar(
        db,
        "select pending_refresh_envelope value from kova_private.auth_apple_challenges",
      ),
      null,
    );
    assert.equal(await scalar(db, "select count(*)::int value from auth.users"), 0);
  },
);

databaseTest(
  "later retention suppresses failed-login revocation without suppressing account deletion",
  async (db) => {
    const user = await appleUser(db);
    assert.equal(
      await scalar(db, "select public.kova_auth_reject_apple_challenge($1) value", [
        user.flow.digest,
      ]),
      true,
    );
    const replacement = await challenge(db, {
      refresh: "v1.encrypted-newer-provider-refresh-token",
    });
    assert.equal(await finish(db, user, replacement), true);
    assert.deepEqual(
      (await db.query("select * from public.kova_auth_claim_apple_revocation($1)", [randomUUID()]))
        .rows,
      [],
    );
    await db.query("delete from auth.identities where id=$1", [user.identity]);
    const rows = (
      await db.query("select * from public.kova_auth_claim_apple_revocation($1)", [randomUUID()])
    ).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].refresh_envelope, replacement.refresh);
  },
);

databaseTest(
  "in-flight failed-login revocation blocks later retention and fresh hosted login",
  async (db) => {
    const user = await appleUser(db);
    await db.query("select public.kova_auth_reject_apple_challenge($1)", [user.flow.digest]);
    const lease = randomUUID();
    const row = (
      await db.query("select * from public.kova_auth_claim_apple_revocation($1)", [lease])
    ).rows[0];
    const next = await challenge(db, { refresh: "v1.encrypted-next-provider-refresh-token" });
    await assert.rejects(finish(db, user, next), /apple_revocation_pending/);
    await assert.rejects(
      db.query("update auth.identities set last_sign_in_at=clock_timestamp() where id=$1", [
        user.identity,
      ]),
      /apple_revocation_pending/,
    );
    assert.equal(
      await scalar(db, "select public.kova_auth_ack_apple_revocation($1,$2,true) value", [
        row.id,
        lease,
      ]),
      true,
    );
    assert.equal(await finish(db, user, next), true);
  },
);
