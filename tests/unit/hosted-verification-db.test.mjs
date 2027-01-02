import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL("../../supabase/migrations/20261227005900_hosted_verification.sql", import.meta.url),
  "utf8",
);
const hash = (code = randomUUID()) => createHash("sha256").update(code).digest("hex");
const tables = ["public.documents", "storage.objects", "storage.buckets", "realtime.messages"];
const fail = { ok: false };
const ok = { ok: true };
const fixture = `
  create role authenticator;
  create role service_role;
  create role anon;
  create role authenticated;
  create schema auth;
  create schema storage;
  create schema realtime;
  create schema kova_auth_guard;
  grant usage on schema storage, realtime, kova_auth_guard to authenticated, anon, service_role;
  create function kova_auth_guard.check_request() returns void language plpgsql as $$
  begin
    if current_setting('test.existing_guard', true) = 'blocked' then raise exception 'Existing guard'; end if;
  end
  $$;
  do $$ begin execute format('alter role authenticator in database %I set pgrst.db_pre_request = %L',
      current_database(), 'kova_auth_guard.check_request'); end $$;
  create table auth.users (
    id uuid primary key, is_anonymous boolean default false, deleted_at timestamptz, banned_until timestamptz,
    email_confirmed_at timestamptz default now(), phone text, phone_change text, phone_confirmed_at timestamptz
  );
  create table auth.sessions (
    id uuid primary key, user_id uuid, aal text default 'aal1', not_after timestamptz
  );
  create table auth.mfa_amr_claims(session_id uuid, authentication_method text, updated_at timestamptz default now());
  create table auth.mfa_factors(user_id uuid, status text);
  ${tables
    .map(
      (table) => `
    create table ${table}(id int);
    insert into ${table} values (1);
    alter table ${table} enable row level security;
    create policy own on ${table} to authenticated using (id = 1) with check (id = 1);
    grant select, insert on ${table} to authenticated;
  `,
    )
    .join("")}
`;

test("hosted application grants use live Supabase sessions and never create native MFA", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const query = async (sql, ...values) => (await db.query(sql, values)).rows;
  await db.exec(fixture);
  await db.exec(migration);

  async function setup({ phone = "15550100123", method = "password" } = {}) {
    const user = randomUUID();
    const hashes = Array.from({ length: 8 }, () => hash());
    await query(
      "insert into auth.users (id,phone,phone_confirmed_at) values ($1,$2,now())",
      user,
      phone,
    );
    async function session(amr = "password") {
      const id = randomUUID();
      await query("insert into auth.sessions (id,user_id) values ($1,$2)", id, user);
      await query(
        "insert into auth.mfa_amr_claims (session_id,authentication_method) values ($1,$2)",
        id,
        amr,
      );
      return id;
    }
    async function rpc(id, action, input = {}) {
      const [row] = await query(
        "select public.kova_hosted_verification($1,$2,$3,$4::jsonb) as result",
        user,
        id,
        action,
        JSON.stringify(input),
      );
      return row.result;
    }
    const first = await session(method);
    const next = await session("oauth");
    const enable = () => rpc(first, "enable", { hashes });
    return { user, hashes, session, rpc, first, next, enable };
  }

  await t.test(
    "only the service can invoke actions, browser policies and pre-request hook both enforce the grant",
    async () => {
      const { user, rpc, first, next, enable } = await setup();
      const status = await rpc(next, "status");
      assert.equal(status.enabled, false);
      assert.equal(status.required, false);
      assert.deepEqual(await rpc(next, "allowed"), { ok: true, allowed: true });
      await db.exec("set role service_role");
      assert.deepEqual(await enable(), ok);
      await db.exec("reset role");
      assert.equal((await rpc(first, "status")).remaining, 8);
      assert.equal((await rpc(next, "status")).required, true);
      assert.deepEqual(await rpc(next, "allowed"), { ok: true, allowed: false });
      await db.exec("set role authenticated");
      await assert.rejects(rpc(next, "status"), /permission denied/);
      await assert.rejects(query("select * from kova_hosted_guard.codes"), /permission denied/);
      const setClaims = async (id) =>
        query(
          "select set_config('request.jwt.claims',$1,false)",
          JSON.stringify({ role: "authenticated", sub: user, session_id: id, aal: "aal1" }),
        );
      for (const id of [next, undefined, "invalid", randomUUID()]) {
        await setClaims(id);
        await assert.rejects(
          query("select kova_auth_guard.hosted_check_request()"),
          /verification required/,
        );
        for (const table of tables) assert.deepEqual(await query(`select * from ${table}`), []);
      }
      await assert.rejects(query("insert into public.documents values (1)"), /row-level security/);
      await setClaims(first);
      await query("select kova_auth_guard.hosted_check_request()");
      for (const table of tables)
        assert.deepEqual(await query(`select * from ${table}`), [{ id: 1 }]);
      await assert.rejects(query("insert into public.documents values (2)"), /row-level security/);
      await db.exec("set test.existing_guard = 'blocked'");
      await assert.rejects(
        query("select kova_auth_guard.hosted_check_request()"),
        /Existing guard/,
      );
      await db.exec("reset test.existing_guard; reset role; set role anon");
      await query("select kova_auth_guard.hosted_check_request()");
      await assert.rejects(rpc(first, "status"), /permission denied/);
      await db.exec("reset role");
    },
  );

  await t.test(
    "enrollment requires fresh strong proof, live subject, and exactly eight distinct digests",
    async () => {
      const { first, next, hashes, enable, rpc, session } = await setup({ method: "otp" });
      assert.deepEqual(await enable(), fail);
      assert.deepEqual(await rpc(randomUUID(), "enable", { hashes }), fail);
      for (const invalid of [
        undefined,
        null,
        {},
        [],
        hashes.slice(1),
        [...hashes, hash()],
        hashes.map(() => hashes[0]),
        [...hashes.slice(1), "x".repeat(64)],
      ]) {
        assert.deepEqual(await rpc(next, "enable", { hashes: invalid }), fail);
      }
      await query(
        "update auth.mfa_amr_claims set updated_at=now()-interval '11 minutes' where session_id=$1",
        next,
      );
      assert.deepEqual(await rpc(next, "enable", { hashes }), fail);
      const passkey = await session("passkey");
      assert.deepEqual(await rpc(passkey, "enable", { hashes }), ok);
      assert.deepEqual(await rpc(passkey, "enable", { hashes }), fail);
      assert.equal((await rpc(first, "allowed")).allowed, false);
      assert.equal((await rpc(passkey, "status")).trusted, true);
      await query(
        "update kova_hosted_guard.approvals set approved_at=now()-interval '11 minutes' where session_id=$1",
        passkey,
      );
      assert.equal((await rpc(passkey, "status")).canManage, false);
      assert.deepEqual(await rpc(passkey, "disable"), fail);
    },
  );

  await t.test(
    "number matching binds requester, live trusted approver, account and a single check",
    async () => {
      const { first, next, enable, rpc, session } = await setup();
      const other = await setup();
      await enable();
      await other.enable();
      const match = { hash: hash("035175") };
      const { id } = await rpc(next, "request", match);
      const input = { id, ...match };
      const third = await session();
      const inbox = (await rpc(first, "status")).pending;
      assert.equal(inbox[0].id, id);
      assert.deepEqual(Object.keys(inbox[0]).sort(), ["expiresAt", "id"]);
      assert.deepEqual((await rpc(next, "status")).pending, []);
      assert.deepEqual(await other.rpc(other.first, "approve", input), fail);
      assert.deepEqual(await rpc(next, "approve", input), fail);
      assert.deepEqual(await rpc(first, "approve", { id, hash: hash() }), fail);
      assert.deepEqual(await rpc(next, "check", input), fail);
      assert.deepEqual(await rpc(first, "approve", input), ok);
      assert.deepEqual(await rpc(first, "approve", input), fail);
      assert.deepEqual(await rpc(third, "check", input), fail);
      assert.deepEqual(await rpc(next, "check", { id, hash: hash() }), fail);
      assert.deepEqual(await rpc(next, "check", input), ok);
      assert.deepEqual(await rpc(next, "check", input), fail);
      assert.equal((await rpc(next, "allowed")).allowed, true);
      assert.equal((await rpc(next, "status")).trusted, false);
      assert.deepEqual(await rpc(next, "trust"), ok);
      const [current] = (await rpc(next, "status")).devices.filter((device) => device.current);
      const waiting = { ...match, id: (await rpc(third, "request", match)).id };
      assert.deepEqual(await rpc(next, "approve", waiting), ok);
      assert.deepEqual(await rpc(first, "revoke", { id: current.id }), ok);
      assert.deepEqual(await rpc(third, "check", waiting), fail);
      assert.equal((await rpc(next, "allowed")).allowed, false);
      assert.deepEqual(await rpc(next, "trust"), fail);
    },
  );

  await t.test(
    "denial, attempt exhaustion, expiration, sign-out and throttling stop device approval",
    async () => {
      const { first, next, rpc, enable } = await setup();
      await enable();
      const request = async () => {
        const match = { hash: hash() };
        return { ...match, id: (await rpc(next, "request", match)).id };
      };
      const denied = await request();
      assert.deepEqual(await rpc(first, "deny", denied), ok);
      assert.deepEqual(await rpc(first, "approve", denied), fail);
      const exhausted = await request();
      for (let i = 0; i < 5; i++)
        assert.deepEqual(await rpc(first, "approve", { ...exhausted, hash: hash() }), fail);
      assert.deepEqual(await rpc(first, "approve", exhausted), fail);
      const expired = await request();
      await query(
        "update kova_hosted_guard.challenges set expires_at=now() where id=$1",
        expired.id,
      );
      assert.deepEqual(await rpc(first, "approve", expired), fail);
      const replaced = await request();
      const final = await request();
      assert.deepEqual(await rpc(first, "approve", replaced), fail);
      assert.deepEqual(await rpc(next, "request", { hash: hash() }), fail);
      assert.deepEqual(await rpc(first, "approve", final), ok);
      await query("delete from auth.sessions where id=$1", first);
      assert.deepEqual(await rpc(next, "check", final), fail);
      assert.equal((await rpc(first, "allowed")).allowed, false);
      assert.deepEqual(await rpc(next, "request", { hash: hash() }), fail);
    },
  );

  await t.test(
    "one-use recovery has no administrative or transitive trust, rotation retires prior codes",
    async () => {
      const { first, next, rpc, enable, hashes, session } = await setup({ phone: null });
      await enable();
      const third = await session();
      const one = { hash: hashes[0] };
      assert.deepEqual(await rpc(next, "recover", one), ok);
      assert.deepEqual(await rpc(third, "recover", one), fail);
      assert.equal((await rpc(next, "status")).remaining, 7);
      assert.equal((await rpc(next, "status")).canManage, false);
      assert.equal((await rpc(next, "allowed")).allowed, true);
      const [{ id }] = (await rpc(first, "status")).devices;
      for (const action of ["disable", "trust", "rotate", "enable", "revoke", "request", "send"]) {
        assert.deepEqual(await rpc(next, action, { id, hashes, hash: hash() }), fail);
      }
      const newHashes = hashes.map(() => hash());
      assert.deepEqual(await rpc(first, "rotate", { hashes: newHashes }), ok);
      assert.deepEqual(await rpc(third, "recover", { hash: hashes[1] }), fail);
      assert.equal((await rpc(next, "allowed")).allowed, false);
      assert.deepEqual(await rpc(third, "recover", { hash: newHashes[0] }), ok);
      assert.deepEqual(await rpc(first, "disable"), ok);
      assert.equal((await rpc(next, "status")).enabled, false);
      assert.equal((await rpc(next, "allowed")).allowed, true);
      assert.deepEqual(await rpc(third, "recover", { hash: newHashes[1] }), fail);
    },
  );

  await t.test("recovery failures are throttled across sessions", async () => {
    const { next, rpc, enable, hashes, session } = await setup();
    await enable();
    for (let i = 0; i < 5; i++)
      assert.deepEqual(await rpc(next, "recover", { hash: hash() }), fail);
    assert.deepEqual(await rpc(await session(), "recover", { hash: hashes[0] }), fail);
  });

  await t.test(
    "SMS requires independent sign-in, frozen confirmed destination, successful queue and same session",
    async () => {
      const { user, next, first, rpc, enable, session } = await setup();
      await enable();
      const code = { hash: hash() };
      const third = await session();
      for (const amr of ["otp", "mfa/phone", "phone", null]) {
        const phone = await session(amr);
        assert.equal((await rpc(phone, "status")).sms, false);
        assert.deepEqual(await rpc(phone, "send", code), fail);
      }
      const state = await rpc(next, "status");
      assert.equal(state.sms, true);
      assert.equal(state.maskedPhone, "••••0123");
      assert.equal(JSON.stringify(state).includes("15550100123"), false);
      assert.deepEqual(await rpc(next, "send", code), { ok: true, phone: "+15550100123" });
      assert.deepEqual(await rpc(third, "send", code), fail);
      assert.deepEqual(await rpc(next, "verify", code), fail);
      assert.deepEqual(await rpc(third, "queued", code), fail);
      assert.deepEqual(await rpc(next, "queued", { hash: hash() }), fail);
      assert.deepEqual(await rpc(next, "queued", code), ok);
      assert.deepEqual(await rpc(next, "queued", code), fail);
      assert.deepEqual(await rpc(third, "verify", code), fail);
      await query("update auth.users set phone_change='15550100124' where id=$1", user);
      assert.deepEqual(await rpc(next, "verify", code), fail);
      await query("update auth.users set phone_change='' where id=$1", user);
      assert.deepEqual(await rpc(next, "verify", code), ok);
      assert.deepEqual(await rpc(next, "verify", code), fail);
      assert.equal((await rpc(next, "allowed")).allowed, true);
      await query("update auth.users set phone_confirmed_at=now() where id=$1", user);
      assert.equal((await rpc(next, "allowed")).allowed, false);
      assert.equal((await rpc(first, "status")).sms, false);
      await query("update auth.users set phone='15550100124' where id=$1", user);
      assert.equal((await rpc(third, "status")).sms, false);
      assert.deepEqual(await rpc(third, "send", code), fail);
    },
  );

  await t.test(
    "SMS expiration, resend, exhaustion and hourly limits invalidate codes",
    async () => {
      const { next, user, enable, rpc } = await setup();
      await enable();
      const issue = async () => {
        await query(
          "update kova_hosted_guard.attempts set attempted_at=attempted_at-interval '61 seconds' where user_id=$1",
          user,
        );
        const code = { hash: hash() };
        assert.equal((await rpc(next, "send", code)).ok, true);
        assert.deepEqual(await rpc(next, "queued", code), ok);
        return code;
      };
      const old = await issue();
      const expired = await issue();
      assert.deepEqual(await rpc(next, "verify", old), fail);
      await query(
        "update kova_hosted_guard.challenges set expires_at=now() where user_id=$1",
        user,
      );
      assert.deepEqual(await rpc(next, "verify", expired), fail);
      const blocked = await issue();
      for (let i = 0; i < 5; i++)
        assert.deepEqual(await rpc(next, "verify", { hash: hash() }), fail);
      assert.deepEqual(await rpc(next, "verify", blocked), fail);
      await query(
        "update kova_hosted_guard.attempts set attempted_at=attempted_at-interval '61 seconds' where user_id=$1",
        user,
      );
      assert.deepEqual(await rpc(next, "send", { hash: hash() }), fail);
    },
  );

  await t.test(
    "application verification cannot replace native MFA or authorize expired or suspended sessions",
    async () => {
      const { user, next, first, enable, rpc, hashes } = await setup();
      await enable();
      await query("insert into auth.mfa_factors values ($1,'verified')", user);
      assert.equal((await rpc(first, "allowed")).allowed, false);
      assert.deepEqual(await rpc(next, "recover", { hash: hashes[0] }), fail);
      await query("update auth.sessions set aal='aal2' where user_id=$1", user);
      assert.equal((await rpc(first, "allowed")).allowed, true);
      for (const aal of ["aal1", "aal2"]) {
        await query(
          "select set_config('request.jwt.claims',$1,false)",
          JSON.stringify({
            role: "authenticated",
            sub: user,
            session_id: first,
            aal,
          }),
        );
        assert.deepEqual(await query("select kova_auth_guard.hosted_session_verified() as valid"), [
          { valid: aal === "aal2" },
        ]);
      }
      await query("update auth.sessions set not_after=now() where id=$1", next);
      assert.deepEqual(await rpc(next, "recover", { hash: hashes[0] }), fail);
      await query("update auth.users set banned_until=now()+interval '1 hour' where id=$1", user);
      assert.equal((await rpc(first, "allowed")).allowed, false);
    },
  );

  await t.test(
    "revoking the last live trusted device requires an independent SMS fallback",
    async () => {
      const { first, next, enable, rpc } = await setup({ phone: null });
      await enable();
      const [device] = (await rpc(first, "status")).devices;
      assert.deepEqual(await rpc(first, "revoke", { id: device.id }), fail);
      const match = { hash: hash() };
      const input = { ...match, id: (await rpc(next, "request", match)).id };
      assert.deepEqual(await rpc(first, "approve", input), ok);
      assert.deepEqual(await rpc(next, "check", input), ok);
      assert.deepEqual(await rpc(next, "revoke", { id: device.id }), fail);
      assert.deepEqual(await rpc(next, "trust"), ok);
      assert.deepEqual(await rpc(next, "revoke", { id: device.id }), ok);
      const [last] = (await rpc(next, "status")).devices;
      assert.deepEqual(await rpc(next, "revoke", { id: last.id }), fail);
      assert.deepEqual(await rpc(next, "disable"), ok);
      const withSms = await setup();
      await withSms.enable();
      const [current] = (await withSms.rpc(withSms.first, "status")).devices;
      assert.deepEqual(await withSms.rpc(withSms.first, "revoke", { id: current.id }), ok);
      assert.equal((await withSms.rpc(withSms.first, "status")).required, true);
    },
  );
});
