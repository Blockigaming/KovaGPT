import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const readMigration = (name) =>
  readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
const administrator = "11111111-1111-4111-8111-111111111111";
const purchaser = "22222222-2222-4222-8222-222222222222";
const outsider = "33333333-3333-4333-8333-333333333333";
const submitted = "44444444-4444-4444-8444-444444444444";
const online = "55555555-5555-4555-8555-555555555555";
const plan = {
  name: "Enterprise custom",
  organizationName: "Buyer organization",
  seatCount: 1001,
  contractMonths: 12,
  entitlements: { features: { workspaceAdministration: true } },
};

test("Enterprise sales locks exact quotes and gates access on an accepted signed or paid contract", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema kova_private;
    create table auth.users(id uuid primary key,email text unique);
    create function kova_private.verified_auth_user_for_email(p_email text) returns uuid
      language sql stable as $$ select id from auth.users where email=p_email $$;
    create function kova_private.auth_account_available(p_user uuid,boolean) returns boolean
      language sql stable as $$ select exists(select 1 from auth.users where id=p_user) $$;
    create function kova_private.lock_organization_accounts(uuid[]) returns void
      language plpgsql as $$ begin return; end $$;
    create table public.organizations(id uuid primary key,name text,created_by uuid,
      policy_version text,state text not null default 'active',updated_at timestamptz,revision int default 1);
    create table public.organization_members(organization_id uuid,user_id uuid,role text,
      revoked_at timestamptz, primary key(organization_id,user_id));
    create table public.organization_invitations(organization_id uuid,recipient_user_id uuid,
      state text,expires_at timestamptz);
    create table public.organization_audit_events(organization_id uuid,actor_user_id uuid,
      subject_user_id uuid,action text,details jsonb);
    create table public.kova_enterprise_requests(id uuid primary key,email text);
  `);
  await db.exec(readMigration("20261124102000_enterprise_workspace.sql"));
  await db.exec(readMigration("20261124110000_kova_enterprise_sales.sql"));
  await db.exec(readMigration("20261202205100_enterprise_negotiated_seat_capacity.sql"));
  await db.query(
    "insert into auth.users values ($1,'admin@example.com'),($2,'buyer@example.com'),($3,'outsider@example.com')",
    [administrator, purchaser, outsider],
  );
  await db.query(
    "insert into kova_enterprise_requests values ($1,'buyer@example.com'),($2,'buyer@example.com')",
    [submitted, online],
  );
  const change = async (request, revision, action, actor, payload = {}) =>
    (
      await db.query("select kova_enterprise_sales_apply($1,$2,$3,$4,$5) as result", [
        request,
        revision,
        action,
        actor,
        JSON.stringify(payload),
      ])
    ).rows[0].result;
  const draft = await change(submitted, 0, "proposal", administrator, { plan, amountCents: 9900 });
  assert.equal(draft.state, "negotiating");
  await assert.rejects(
    change(submitted, draft.revision, "activate_contract", administrator, {
      note: "Signed contract number",
    }),
    { code: "22023" },
  );
  const offered = await change(submitted, draft.revision, "offer", administrator);
  await assert.rejects(change(submitted, draft.revision, "reject", administrator), {
    code: "40001",
  });
  await assert.rejects(change(submitted, offered.revision, "accept", outsider), { code: "42501" });
  const email = await change(submitted, offered.revision, "send_quote", administrator);
  const duplicate = await change(submitted, email.revision, "send_quote", administrator);
  assert.equal(duplicate.revision, email.revision);
  const claim = (await db.query("select claim_kova_enterprise_quote_email() as result")).rows[0]
    .result;
  assert.equal(claim.proposal_id, offered.proposal_id);
  assert.equal(claim.recipient, "buyer@example.com");
  const accepted = await change(submitted, email.revision, "accept", purchaser);
  const activation = await change(
    submitted,
    accepted.revision,
    "activate_contract",
    administrator,
    { note: "Signed commercial contract 0035" },
  );
  assert.equal(activation.state, "active");
  await assert.rejects(
    change(submitted, accepted.revision, "activate_contract", administrator, {
      note: "Signed commercial contract 0035",
    }),
    { code: "40001" },
  );
  const renewal = await change(submitted, activation.revision, "renew_contract", administrator, {
    plan: { ...plan, seatCount: 6 },
    amountCents: 12900,
    note: "Signed renewal agreement 0897",
  });
  assert.equal(renewal.organization_id, activation.organization_id);
  assert.ok(Date.parse(renewal.active_until) > Date.parse(activation.active_until));
  const contract = (
    await db.query(
      "select seat_count,valid_until=$2::timestamptz as matches_expiry from enterprise_workspace_contracts where organization_id=$1",
      [activation.organization_id, renewal.active_until],
    )
  ).rows[0];
  assert.equal(contract.seat_count, 6);
  assert.equal(contract.matches_expiry, true);

  const onlineDraft = await change(online, 0, "proposal", administrator, {
    plan,
    amountCents: 9900,
  });
  const onlineOffer = await change(online, onlineDraft.revision, "offer", administrator);
  const onlineAccept = await change(online, onlineOffer.revision, "accept", purchaser);
  const pending = await change(online, onlineAccept.revision, "checkout", purchaser, {
    checkoutId: "cs_test_checkout",
    environment: "sandbox",
  });
  assert.equal(pending.organization_id, null);
  const paid = {
    eventId: "evt_1",
    checkoutId: "cs_test_checkout",
    environment: "sandbox",
    subscriptionId: "sub_01",
    customerId: "cus_01",
    activeUntil: new Date(Date.now() + 86_400_000).toISOString(),
  };
  await assert.rejects(
    change(online, pending.revision, "stripe_paid", null, { ...paid, checkoutId: "other" }),
    { code: "42501" },
  );
  const active = await change(online, pending.revision, "stripe_paid", null, paid);
  assert.equal(active.state, "active");
  assert.equal(
    (await change(online, pending.revision, "stripe_paid", null, paid)).revision,
    active.revision,
  );
  const canceled = await change(online, active.revision, "stripe_lifecycle", null, {
    ...paid,
    eventId: "evt_2",
    state: "canceled",
  });
  assert.equal(canceled.state, "canceled");
  assert.equal(
    (
      await db.query("select state from enterprise_workspace_contracts where organization_id=$1", [
        active.organization_id,
      ])
    ).rows[0].state,
    "canceled",
  );
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from kova_enterprise_sales"), { code: "42501" });
  await assert.rejects(db.query("select * from kova_enterprise_quote_emails"), { code: "42501" });
});
