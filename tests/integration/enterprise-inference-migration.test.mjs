import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { workUuid } from "../../src/lib/work-execution-protocol.mjs";

const migration = readFileSync(
  "supabase/migrations/20261124103000_enterprise_usage_policy.sql",
  "utf8",
);
const org = "fa000000-0000-4000-8000-000000000001";
const otherOrg = "fa000000-0000-4000-8000-000000000002";
const owner = "aa000000-0000-4000-8000-000000000001";
const member = "aa000000-0000-4000-8000-000000000002";
const outsider = "aa000000-0000-4000-8000-000000000003";
const request = "ee000000-0000-4000-8000-000000000001";
const another = "ee000000-0000-4000-8000-000000000002";
const note = "ca000000-0000-4000-8000-000000000001";
const otherNote = "ca000000-0000-4000-8000-000000000002";

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema kova_private;
    create function kova_private.auth_account_available(uuid, boolean) returns boolean
      language sql stable as $$ select true $$;
    create function kova_private.lock_organization_accounts(uuid[]) returns void
      language plpgsql as $$ begin return; end $$;
    create table public.organizations (id uuid primary key, state text not null);
    create table public.organization_members
      (organization_id uuid, user_id uuid, role text, revoked_at timestamptz);
    create table public.enterprise_workspace_contracts (
      organization_id uuid primary key, state text, plan jsonb, revision bigint,
      started_at timestamptz, valid_until timestamptz);
    create table public.enterprise_workspace_resources (
      id uuid primary key, organization_id uuid, kind text, title text, content text
    );
  `);
  await db.exec(migration);
  await db.query("insert into organizations values ($1,'active'),($2,'active')", [org, otherOrg]);
  await db.query(
    "insert into organization_members values ($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')",
    [org, owner, member, otherOrg, outsider],
  );
  const plan = {
    entitlements: {
      features: { usageAnalytics: true, companyKnowledge: true },
      models: { "kova-argon-4.6": 3 },
      reasoning: ["lite"],
      workspaceCredits: 400,
      spendCapCents: 1,
      creditReset: "monthly",
      memberRequestLimit: 1,
      memberTokenLimit: 200,
    },
  };
  await db.query(
    `insert into enterprise_workspace_contracts values
      ($1,'active',$3,1,now()-interval '3 months',null),($2,'active',$3,1,now(),null)`,
    [org, otherOrg, JSON.stringify(plan)],
  );
  await db.query(
    `insert into enterprise_workspace_resources values
      ($1,$2,'knowledge','Handbook','Current handbook'),
      ($3,$4,'knowledge','Other handbook','A different workspace')`,
    [note, org, otherNote, otherOrg],
  );
  return db;
}

test("Enterprise reservations enforce scope, negotiated caps, and exactly-once settlement", async (t) => {
  const db = await fixture(t);
  const reserve = (actor, requestId, extra = {}) =>
    db.query("select reserve_enterprise_inference($1,$2,$3,$4,$5,$6,$7,$8,$9)", [
      actor,
      org,
      requestId,
      extra.revision ?? 1,
      "kova-argon-4.6",
      extra.reasoning ?? "lite",
      extra.input ?? 80,
      extra.output ?? 40,
      extra.cost ?? 9000,
    ]);
  const finish = (actor, requestId, input, output, cost) =>
    db.query("select finish_enterprise_inference($1,$2,$3,$4,$5,$6) as settled", [
      actor,
      org,
      requestId,
      input,
      output,
      cost,
    ]);
  await assert.rejects(reserve(outsider, request), { code: "42501" });
  await assert.rejects(reserve(owner, request, { reasoning: "high" }), { code: "42501" });
  await assert.rejects(reserve(owner, request, { revision: 2 }), { code: "40001" });
  await assert.rejects(reserve(owner, request, { input: 201 }), { code: "54000" });
  await reserve(owner, request);
  await assert.rejects(reserve(owner, request), { code: "23505" });
  await assert.rejects(reserve(member, another), { code: "54000" });
  assert.equal((await finish(member, request, 10, 10, 0)).rows[0].settled, false);
  assert.equal((await finish(owner, request, 35, 10, 100)).rows[0].settled, true);
  assert.equal((await finish(owner, request, 7, 1, 0)).rows[0].settled, false);
  await assert.rejects(reserve(owner, another), { code: "54000" });
  await reserve(member, another);
  assert.equal((await finish(member, another, null, null, null)).rows[0].settled, false);
  await db.query(
    "update enterprise_workspace_contracts set valid_until=now() where organization_id=$1",
    [org],
  );
  await assert.rejects(reserve(owner, request), { code: "42501" });
});

test("Enterprise analytics and resources never expose another organization's usage or text", async (t) => {
  const db = await fixture(t);
  const getContext = (actor, resources) =>
    db.query("select read_enterprise_inference_context($1,$2,$3) as value", [
      actor,
      org,
      resources,
    ]);
  await assert.rejects(getContext(outsider, []), { code: "42501" });
  await assert.rejects(getContext(member, [otherNote]), { code: "42501" });
  const context = (await getContext(member, [note])).rows[0].value;
  assert.deepEqual(context.resources, [
    { kind: "knowledge", title: "Handbook", content: "Current handbook" },
  ]);
  await db.query(
    "select reserve_enterprise_inference($1,$2,$3,1,'kova-argon-4.6','lite',80,40,5)",
    [owner, org, request],
  );
  const getUsage = (actor) =>
    db.query("select read_enterprise_inference_usage($1,$2) as value", [actor, org]);
  await assert.rejects(getUsage(outsider), { code: "42501" });
  const own = (await getUsage(member)).rows[0].value;
  assert.equal(own.scope, "member");
  assert.equal(own.totals.requests, 0);
  assert.equal(own.members, undefined);
  const aggregate = (await getUsage(owner)).rows[0].value;
  assert.equal(aggregate.scope, "organization");
  assert.equal(aggregate.totals.workspaceCredits, 120);
  assert.equal(aggregate.totals.unreconciledRequests, 1);
  assert.equal(aggregate.members[0].memberId, owner);
  await db.exec("set role authenticated");
  await assert.rejects(getUsage(owner), { code: "42501" });
  await assert.rejects(db.query("select * from enterprise_workspace_usage"), { code: "42501" });
});

test("Enterprise analytics page through all member usage while preserving organization totals", async (t) => {
  const db = await fixture(t);
  await db.query(
    `insert into enterprise_workspace_usage
      (organization_id,request_id,member_id,period_start,model,reasoning,input_tokens,output_tokens,cost_micros)
      select $1,gen_random_uuid(),gen_random_uuid(),now(),'kova-argon-4.6','lite',1,1,5
      from generate_series(1,101)`,
    [org],
  );
  const page = async (actor, cursor = null) =>
    (
      await db.query("select read_enterprise_inference_usage($1,$2,$3) as value", [
        actor,
        org,
        cursor,
      ])
    ).rows[0].value;
  const first = await page(owner);
  assert.equal(first.totals.requests, 101);
  assert.equal(first.members.length, 100);
  assert.equal(first.nextMemberCursor, first.members.at(-1).memberId);
  const next = await page(owner, first.nextMemberCursor);
  assert.equal(next.totals.requests, 101);
  assert.equal(next.members.length, 1);
  assert.equal(next.nextMemberCursor, null);
  assert.equal(
    first.members.some((row) => row.memberId === next.members[0].memberId),
    false,
  );
  assert.equal((await page(member, next.members[0].memberId)).members, undefined);
});

test("accepted paid overages reserve against the spending cap and invoice only settled tokens", async (t) => {
  const db = await fixture(t);
  await db.exec(`
    create table public.kova_enterprise_sales (
      request_id uuid primary key, organization_id uuid, state text, accepted_owner uuid, plan jsonb,
      active_until timestamptz, stripe_subscription_id text, stripe_customer_id text,
      stripe_environment text
    );
    create table public.kova_enterprise_sales_history (
      request_id uuid, action text, actor uuid, private_note text
    );
  `);
  await db.exec(
    readFileSync("supabase/migrations/20261202164000_enterprise_workspace_overages.sql", "utf8"),
  );
  const plan = {
    interval: "month",
    currency: "usd",
    overages: [{ allowance: "workspaceTokens", unitSize: 10, amountCents: 2, invoiceDueDays: 14 }],
    entitlements: {
      models: { "kova-argon-4.6": 5 },
      reasoning: ["lite"],
      workspaceCredits: 40,
      spendCapCents: 12,
      creditReset: "monthly",
    },
  };
  await db.query(
    "update enterprise_workspace_contracts set plan=$2, valid_until=now()+interval '1 day' where organization_id=$1",
    [org, JSON.stringify(plan)],
  );
  const reserve = (requestId, input, output) =>
    db.query("select reserve_enterprise_inference($1,$2,$3,1,'kova-argon-4.6','lite',$4,$5,100)", [
      owner,
      org,
      requestId,
      input,
      output,
    ]);
  await assert.rejects(reserve(request, 45, 10), { code: "54000" });
  await db.query(
    `
    insert into kova_enterprise_sales
    select $2,organization_id,'active',$3,plan,valid_until,'sub_test','cus_test','sandbox'
      from enterprise_workspace_contracts where organization_id=$1
  `,
    [org, note, owner],
  );
  await reserve(request, 70, 20);
  await assert.rejects(reserve(another, 20, 5), { code: "54000" });
  await db.query("update enterprise_overage_periods set stripe_customer_id='wrong'");
  await assert.rejects(reserve(another, 1, 1), { code: "40001" });
  await db.query("update enterprise_overage_periods set stripe_customer_id='cus_test'");
  await reserve(another, 4, 1);
  assert.equal(
    (
      await db.query("select finish_enterprise_inference($1,$2,$3,null,null,null) as done", [
        owner,
        org,
        another,
      ])
    ).rows[0].done,
    false,
  );
  const {
    rows: [period],
  } = await db.query("select id from enterprise_overage_periods");
  const claim = (lead = note) =>
    db.query("select claim_enterprise_overage_invoice($1,$2) as invoice", [lead, period.id]);
  await assert.rejects(claim(), { code: "P0002" });
  await db.query("update enterprise_overage_periods set period_end=now()-interval '1 second'");
  await assert.rejects(claim(), { code: "40001" });
  assert.equal(
    (
      await db.query("select finish_enterprise_inference($1,$2,$3,50,5,50) as done", [
        owner,
        org,
        request,
      ])
    ).rows[0].done,
    true,
  );
  await assert.rejects(claim(otherNote), { code: "P0002" });
  await assert.rejects(claim(), { code: "40001" });
  const reconcile = (lead = note, input = 0) =>
    db.query("select reconcile_enterprise_overage_usage($1,$2,$3,$4,$5,0,0,$6)", [
      lead,
      period.id,
      another,
      owner,
      input,
      "Verified provider receipt: no tokens charged",
    ]);
  await assert.rejects(reconcile(otherNote), { code: "P0002" });
  await assert.rejects(reconcile(note, 5), { code: "22023" });
  await reconcile();
  await assert.rejects(reconcile(), { code: "40001" });
  const history = (await db.query("select * from kova_enterprise_sales_history")).rows;
  assert.equal(history.length, 1);
  assert.equal(history[0].actor, owner);
  assert.match(history[0].private_note, /Verified provider receipt/);
  const first = (await claim()).rows[0].invoice;
  assert.equal(first.invoice_amount_cents, 4);
  assert.equal(first.invoice_breakdown.workspaceTokens.chargeCents, 4);
  assert.equal(first.stripe_environment, "sandbox");
  assert.deepEqual((await claim()).rows[0].invoice, first);
  assert.equal(first.invoice_send_requested_at, null);
  assert.equal(first.stripe_send_accepted_at, null);
  await assert.rejects(
    db.query("update enterprise_overage_periods set stripe_send_accepted_at=now() where id=$1", [
      period.id,
    ]),
    { code: "23514" },
  );
  await db.query(
    "update enterprise_overage_periods set invoice_send_requested_at=now() where id=$1",
    [period.id],
  );
  await db.query(
    "update enterprise_overage_periods set stripe_send_accepted_at=now() where id=$1",
    [period.id],
  );
});

test("feature and token reservations share one negotiated cap and closed invoice", async (t) => {
  const db = await fixture(t);
  await db.exec(`
    create table public.kova_enterprise_sales (
      request_id uuid primary key, organization_id uuid, state text, accepted_owner uuid, plan jsonb,
      active_until timestamptz, stripe_subscription_id text, stripe_customer_id text,
      stripe_environment text
    );
    create table public.kova_enterprise_sales_history (
      request_id uuid, action text, actor uuid, private_note text
    );
  `);
  await db.exec(
    readFileSync("supabase/migrations/20261202164000_enterprise_workspace_overages.sql", "utf8"),
  );
  const plan = {
    interval: "month",
    currency: "usd",
    overages: [
      { allowance: "workspaceTokens", unitSize: 10, amountCents: 2, invoiceDueDays: 14 },
      { allowance: "uploadCount", unitSize: 1, amountCents: 3, invoiceDueDays: 14 },
      { allowance: "uploadBytes", unitSize: 10, amountCents: 1, invoiceDueDays: 14 },
    ],
    entitlements: {
      features: { fileUploads: true },
      limits: { uploadCount: 1, uploadBytes: 10 },
      models: { "kova-argon-4.6": 5 },
      reasoning: ["lite"],
      workspaceCredits: 40,
      spendCapCents: 10,
      creditReset: "monthly",
    },
  };
  await db.query(
    "update enterprise_workspace_contracts set plan=$2,valid_until=now()+interval '1 day' where organization_id=$1",
    [org, JSON.stringify(plan)],
  );
  const feature = (actor, id, units, revision = 1) =>
    db.query("select reserve_enterprise_feature_usage($1,$2,$3,$4,'fileUploads',$5,0)", [
      actor,
      org,
      id,
      revision,
      JSON.stringify(units),
    ]);
  await assert.rejects(feature(outsider, request, { uploadCount: 1, uploadBytes: 1 }), {
    code: "42501",
  });
  await assert.rejects(feature(owner, request, { uploadCount: 1 }), { code: "22023" });
  await assert.rejects(feature(owner, request, { uploadCount: 2, uploadBytes: 10 }), {
    code: "54000",
  });
  await db.query(
    `
    insert into kova_enterprise_sales select $2,organization_id,'active',$3,plan,valid_until,'sub_test','cus_test','sandbox'
    from enterprise_workspace_contracts where organization_id=$1
  `,
    [org, note, owner],
  );
  await feature(owner, request, { uploadCount: 2, uploadBytes: 25 });
  await assert.rejects(feature(owner, request, { uploadCount: 1, uploadBytes: 1 }), {
    code: "23505",
  });
  await assert.rejects(
    db.query("select reserve_enterprise_inference($1,$2,$3,1,'kova-argon-4.6','lite',60,10,1)", [
      owner,
      org,
      another,
    ]),
    { code: "54000" },
  );
  await db.query("select reserve_enterprise_inference($1,$2,$3,1,'kova-argon-4.6','lite',45,5,1)", [
    owner,
    org,
    another,
  ]);
  const finish = await db.query("select finish_enterprise_feature_usage($1,$2,$3,$4,0) as done", [
    owner,
    org,
    request,
    JSON.stringify({ uploadCount: 2, uploadBytes: 20 }),
  ]);
  assert.equal(finish.rows[0].done, true);
  assert.equal(
    (
      await db.query("select finish_enterprise_feature_usage($1,$2,$3,$4,0) as done", [
        owner,
        org,
        request,
        JSON.stringify({ uploadCount: 0, uploadBytes: 0 }),
      ])
    ).rows[0].done,
    false,
  );
  await db.query("select finish_enterprise_inference($1,$2,$3,45,5,1)", [owner, org, another]);
  const period = (await db.query("select id from enterprise_overage_periods")).rows[0];
  await db.query("update enterprise_overage_periods set period_end=now()-interval '1 second'");
  const invoice = (
    await db.query("select claim_enterprise_overage_invoice($1,$2) as invoice", [note, period.id])
  ).rows[0].invoice;
  assert.equal(invoice.invoice_amount_cents, 6);
  assert.equal(invoice.invoice_breakdown.workspaceTokens.chargeCents, 2);
  assert.equal(invoice.invoice_breakdown.uploadCount.chargeCents, 3);
  assert.equal(invoice.invoice_breakdown.uploadBytes.chargeCents, 1);
});

test("image admission requires the negotiated entitlement and enforces the image limit", async (t) => {
  const db = await fixture(t);
  await db.exec(`
    create table public.kova_enterprise_sales (
      request_id uuid primary key, organization_id uuid, state text, accepted_owner uuid, plan jsonb,
      active_until timestamptz, stripe_subscription_id text, stripe_customer_id text, stripe_environment text
    );
    create table public.kova_enterprise_sales_history (
      request_id uuid, action text, actor uuid, private_note text
    );
  `);
  await db.exec(
    readFileSync("supabase/migrations/20261202164000_enterprise_workspace_overages.sql", "utf8"),
  );
  const reserve = (actor, id) =>
    db.query(
      "select reserve_enterprise_feature_usage($1,$2,$3,1,'imageGeneration','{\"images\":1}',500)",
      [actor, org, id],
    );
  await assert.rejects(reserve(owner, request), { code: "42501" });
  await db.query(
    "update enterprise_workspace_contracts set plan=jsonb_set(jsonb_set(plan,'{entitlements,features,imageGeneration}','true'),'{entitlements,limits}','{\"images\":1}') where organization_id=$1",
    [org],
  );
  await assert.rejects(reserve(outsider, request), { code: "42501" });
  await reserve(owner, request);
  await assert.rejects(reserve(owner, another), { code: "54000" });
  await assert.rejects(reserve(owner, request), { code: "23505" });
  assert.equal(
    (
      await db.query(
        "select finish_enterprise_feature_usage($1,$2,$3,'{\"images\":1}',200) as ok",
        [member, org, request],
      )
    ).rows[0].ok,
    false,
  );
  assert.equal(
    (
      await db.query(
        "select finish_enterprise_feature_usage($1,$2,$3,'{\"images\":1}',200) as ok",
        [owner, org, request],
      )
    ).rows[0].ok,
    true,
  );
  assert.equal(
    (
      await db.query("select finish_enterprise_feature_usage($1,$2,$3,'{\"images\":0}',0) as ok", [
        owner,
        org,
        request,
      ])
    ).rows[0].ok,
    false,
  );
  await assert.rejects(reserve(owner, another), { code: "54000" });
});

const meteredFeatures = {
  work: ["workRuns"],
  autonomousCoding: ["codingRuns"],
  acceleratedExecution: ["acceleratedRuns"],
  deepResearch: ["researchRuns"],
  imageGeneration: ["images"],
  fileUploads: ["uploadCount", "uploadBytes"],
  voice: ["voiceSeconds"],
  cloudBrowser: ["cloudBrowserSeconds"],
  computerUse: ["computerUseSeconds"],
  plugins: ["pluginCalls"],
  scheduledTasks: ["scheduledTaskRuns"],
};

async function executionFixture(t) {
  const db = await fixture(t);
  await db.exec(`
    create table public.kova_enterprise_sales (
      request_id uuid primary key, organization_id uuid, state text, accepted_owner uuid, plan jsonb,
      active_until timestamptz, stripe_subscription_id text, stripe_customer_id text, stripe_environment text
    );
    create table public.kova_enterprise_sales_history (request_id uuid, action text, actor uuid, private_note text);
  `);
  for (const name of [
    "20261202164000_enterprise_workspace_overages.sql",
    "20261202200940_enterprise_execution_metering.sql",
  ])
    await db.exec(readFileSync(`supabase/migrations/${name}`, "utf8"));
  const metrics = [...Object.values(meteredFeatures).flat(), "workspaceTokens"];
  const plan = {
    interval: "month",
    currency: "usd",
    overages: metrics.map((allowance) => ({
      allowance,
      unitSize: 1,
      amountCents: 1,
      invoiceDueDays: 14,
    })),
    entitlements: {
      features: {
        ...Object.fromEntries(Object.keys(meteredFeatures).map((key) => [key, true])),
        experimentalFeatures: true,
      },
      limits: Object.fromEntries(
        metrics.filter((key) => key !== "workspaceTokens").map((key) => [key, 0]),
      ),
      models: { "kova-argon-4.6": 100 },
      reasoning: ["lite"],
      workspaceCredits: 0,
      spendCapCents: 100,
      creditReset: "monthly",
      pluginIds: ["approved-plugin"],
      experimentalKeys: ["approved-experiment"],
    },
  };
  await db.query(
    "update enterprise_workspace_contracts set plan=$2,valid_until=now()+interval '1 day' where organization_id=$1",
    [org, JSON.stringify(plan)],
  );
  await db.query(
    `insert into kova_enterprise_sales
    select $2,organization_id,'active',$3,plan,valid_until,'sub_test','cus_test','sandbox'
      from enterprise_workspace_contracts where organization_id=$1`,
    [org, note, owner],
  );
  return db;
}

test("every consumptive feature is dispatched once and settles into one exact invoice", async (t) => {
  const db = await executionFixture(t);
  for (const [feature, metrics] of Object.entries(meteredFeatures)) {
    const id = (await db.query("select gen_random_uuid() id")).rows[0].id;
    const units = JSON.stringify(Object.fromEntries(metrics.map((key) => [key, 1])));
    await db.query("select reserve_enterprise_execution($1,$2,$3,1,$4,$5,0,$6,null)", [
      owner,
      org,
      id,
      feature,
      units,
      feature === "plugins" ? "approved-plugin" : null,
    ]);
    const attempts = await Promise.all(
      [1, 2].map(() =>
        db.query("select dispatch_enterprise_feature_usage($1,$2,$3,1) ok", [owner, org, id]),
      ),
    );
    assert.deepEqual(attempts.map((result) => result.rows[0].ok).sort(), [false, true]);
    assert.equal(
      (await db.query("select release_enterprise_execution($1,$2,$3) ok", [owner, org, id])).rows[0]
        .ok,
      false,
    );
    for (let repeat = 0; repeat < 2; repeat++)
      assert.equal(
        (
          await db.query("select finish_enterprise_feature_usage($1,$2,$3,$4,0) ok", [
            owner,
            org,
            id,
            units,
          ])
        ).rows[0].ok,
        true,
      );
    assert.equal(
      (
        await db.query("select finish_enterprise_feature_usage($1,$2,$3,$4,0) ok", [
          member,
          org,
          id,
          units,
        ])
      ).rows[0].ok,
      false,
    );
  }
  await db.query("select reserve_enterprise_inference($1,$2,$3,1,'kova-argon-4.6','lite',1,1,1)", [
    owner,
    org,
    request,
  ]);
  assert.equal(
    (await db.query("select dispatch_enterprise_inference($1,$2,$3) ok", [owner, org, request]))
      .rows[0].ok,
    true,
  );
  assert.equal(
    (await db.query("select dispatch_enterprise_inference($1,$2,$3) ok", [owner, org, request]))
      .rows[0].ok,
    false,
  );
  for (let repeat = 0; repeat < 2; repeat++)
    assert.equal(
      (
        await db.query("select finish_enterprise_inference($1,$2,$3,1,1,1) ok", [
          owner,
          org,
          request,
        ])
      ).rows[0].ok,
      true,
    );
  await db.exec("update enterprise_overage_periods set period_end=now()-interval '1 second'");
  const period = (await db.query("select id from enterprise_overage_periods")).rows[0];
  const invoice = (
    await db.query("select claim_enterprise_overage_invoice($1,$2) value", [note, period.id])
  ).rows[0].value;
  assert.equal(Object.keys(invoice.invoice_breakdown).length, 13);
  assert.equal(invoice.invoice_amount_cents, 14);
  assert.equal(invoice.invoice_breakdown.workspaceTokens.chargeCents, 2);
});

test("scope revocation blocks dispatch but cannot erase provider settlement", async (t) => {
  const db = await executionFixture(t);
  const reserve = (id, plugin) =>
    db.query(
      "select reserve_enterprise_execution($1,$2,$3,1,'plugins','{\"pluginCalls\":1}',1,$4,null)",
      [owner, org, id, plugin],
    );
  await assert.rejects(reserve(request, null), { code: "42501" });
  await assert.rejects(reserve(request, "unapproved"), { code: "42501" });
  assert.equal(
    (await db.query("select count(*)::int n from enterprise_workspace_usage")).rows[0].n,
    0,
  );
  await reserve(request, "approved-plugin");
  await reserve(another, "approved-plugin");
  assert.equal(
    (
      await db.query("select dispatch_enterprise_feature_usage($1,$2,$3,1) ok", [
        owner,
        org,
        request,
      ])
    ).rows[0].ok,
    true,
  );
  await db.query("update organization_members set revoked_at=now() where user_id=$1", [owner]);
  await assert.rejects(
    db.query("select dispatch_enterprise_feature_usage($1,$2,$3,1)", [owner, org, another]),
    { code: "42501" },
  );
  assert.equal(
    (
      await db.query(
        "select finish_enterprise_feature_usage($1,$2,$3,'{\"pluginCalls\":1}',1) ok",
        [owner, org, request],
      )
    ).rows[0].ok,
    true,
  );
  assert.equal(
    (await db.query("select release_enterprise_execution($1,$2,$3) ok", [owner, org, another]))
      .rows[0].ok,
    true,
  );
  assert.equal(
    (await db.query("select release_enterprise_execution($1,$2,$3) ok", [owner, org, another]))
      .rows[0].ok,
    true,
  );
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query("select read_enterprise_execution_scope($1,$2,'work')", [owner, org]),
    { code: "42501" },
  );
  await assert.rejects(
    db.query("select dispatch_enterprise_feature_usage($1,$2,$3,1)", [owner, org, request]),
    { code: "42501" },
  );
});

test("contract revisions and expired periods cannot dispatch old reservations", async (t) => {
  const db = await executionFixture(t);
  await db.query("select reserve_enterprise_execution($1,$2,$3,1,'work','{\"workRuns\":1}',0)", [
    owner,
    org,
    request,
  ]);
  await db.query("select reserve_enterprise_inference($1,$2,$3,1,'kova-argon-4.6','lite',1,1,1)", [
    owner,
    org,
    another,
  ]);
  await db.query("update enterprise_workspace_contracts set revision=2 where organization_id=$1", [
    org,
  ]);
  await assert.rejects(
    db.query("select dispatch_enterprise_feature_usage($1,$2,$3,1)", [owner, org, request]),
    { code: "40001" },
  );
  await assert.rejects(
    db.query("select dispatch_enterprise_inference($1,$2,$3)", [owner, org, another]),
    { code: "40001" },
  );
  await db.query("update enterprise_workspace_contracts set revision=1 where organization_id=$1", [
    org,
  ]);
  await db.exec("update enterprise_overage_periods set period_end=now()-interval '1 second'");
  await assert.rejects(
    db.query("select dispatch_enterprise_feature_usage($1,$2,$3,1)", [owner, org, request]),
    { code: "40001" },
  );
  await assert.rejects(
    db.query("select dispatch_enterprise_inference($1,$2,$3)", [owner, org, another]),
    { code: "40001" },
  );
});

async function workFeatureFixture(t) {
  const db = await executionFixture(t);
  await db.exec(
    "create table public.work_execution_runs(id uuid primary key,owner_id uuid,status text,state jsonb)",
  );
  await db.exec(`create table public.banned_users(user_id uuid); create table public.account_deletion_fences(user_id uuid);
    create table public.user_preferences(user_id uuid,settings jsonb); create table public.feature_flags(name text,enabled boolean);
    create table public.work_browser_sessions(id uuid primary key, owner_id uuid,run_id uuid,sequence bigint,mode text,operation text,expires_at timestamptz);
    create function public.admit_work_browser_owner(p_owner uuid,p_run uuid,p_session uuid,p_revision bigint,p_sequence bigint,p_operation text)
      returns jsonb language plpgsql as $$ declare s public.work_browser_sessions; begin
      if p_operation='open' then insert into public.work_browser_sessions values(p_session,p_owner,p_run,0,'takeover',p_operation,now()+interval '1 hour'); end if;
      update public.work_browser_sessions set sequence=sequence+1,operation=p_operation
        where id=p_session and owner_id=p_owner and run_id=p_run and sequence=p_sequence returning * into s;
      if not found then raise exception 'sequence' using errcode='40001'; end if;
      return jsonb_build_object('sessionId',s.id,'runId',s.run_id,'sequence',s.sequence,'expiresAt',floor(extract(epoch from s.expires_at)*1000)); end $$;`);
  await db.exec(
    readFileSync("supabase/migrations/20261202203000_enterprise_work_features.sql", "utf8"),
  );
  const state = {
    runnerId: otherOrg,
    runnerBuild: "b".repeat(40),
    epoch: 1,
    request: { organizationId: org },
    enterpriseScope: { organizationId: org, revision: 1 },
    deadline: Date.now() + 60000,
    lease: { expiresAt: Date.now() + 60000 },
    step: {
      id: request,
      epoch: 1,
      inputHash: "a".repeat(64),
      input: { enterpriseScope: { organizationId: org, revision: 1 } },
    },
  };
  await db.query("insert into work_execution_runs values($1,$2,'running',$3)", [
    note,
    owner,
    state,
  ]);
  const callback = (feature, phase = "admit", reservation = null, units = null, patch = {}) =>
    db.query("select enterprise_work_feature($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) value", [
      patch.runner ?? otherOrg,
      "b".repeat(40),
      patch.owner ?? owner,
      note,
      patch.step ?? request,
      patch.epoch ?? 1,
      patch.hash ?? "a".repeat(64),
      feature,
      patch.operation ?? null,
      phase,
      reservation,
      units,
    ]);
  return { db, state, callback };
}

test("Work feature callbacks bind the durable runner and count coding once for the complete run", async (t) => {
  const { db, callback, state } = await workFeatureFixture(t);
  for (const patch of [
    { owner: outsider },
    { runner: org },
    { epoch: 2 },
    { hash: "c".repeat(64) },
  ])
    await assert.rejects(callback("autonomousCoding", "admit", null, null, patch), {
      code: "42501",
    });
  const grant = (await callback("autonomousCoding")).rows[0].value;
  assert.equal(workUuid(grant.reservationId), grant.reservationId);
  assert.equal(grant.allowed, true);
  assert.deepEqual(grant.units, { codingRuns: 1 });
  await assert.rejects(callback("autonomousCoding"), { code: "40001" });
  assert.equal(
    (await callback("autonomousCoding", "check", grant.reservationId)).rows[0].value.allowed,
    true,
  );
  assert.equal(
    (await callback("autonomousCoding", "finish", grant.reservationId, { codingRuns: 1 })).rows[0]
      .value.settled,
    true,
  );
  state.step.id = another;
  state.step.inputHash = "c".repeat(64);
  await db.query("update work_execution_runs set state=$2 where id=$1", [note, state]);
  const again = (
    await callback("autonomousCoding", "admit", null, null, { step: another, hash: "c".repeat(64) })
  ).rows[0].value;
  assert.equal(again.alreadyCounted, true);
  assert.equal(again.reservationId, grant.reservationId);
  assert.equal(
    (
      await db.query(
        "select sum((feature_units->>'codingRuns')::int)::int n from enterprise_workspace_usage",
      )
    ).rows[0].n,
    1,
  );
  await db.query("update enterprise_workspace_contracts set revision=2 where organization_id=$1", [
    org,
  ]);
  await assert.rejects(
    callback("autonomousCoding", "admit", null, null, { step: another, hash: "c".repeat(64) }),
    { code: "40001" },
  );
});

test("Work plugin receipts require the approved operation and remain settleable after revocation", async (t) => {
  const { db, callback, state } = await workFeatureFixture(t);
  const approved = JSON.stringify({
    operationId: "approved-plugin",
    method: "GET",
    url: "https://example.com/data",
    body: null,
  });
  state.approval = {
    id: another,
    status: "consumed",
    action: "read",
    canonicalInput: approved,
    expiresAt: Date.now() + 60000,
  };
  state.effect = { id: another, status: "started" };
  state.step.input.approval = { ...state.approval, status: "approved" };
  await db.query("update work_execution_runs set state=$2 where id=$1", [note, state]);
  await assert.rejects(callback("plugins"), { code: "42501" });
  await assert.rejects(callback("plugins", "admit", null, null, { operation: "wrong-plugin" }), {
    code: "42501",
  });
  const grant = (await callback("plugins", "admit", null, null, { operation: "approved-plugin" }))
    .rows[0].value;
  await db.query("update organization_members set revoked_at=now() where user_id=$1", [owner]);
  await assert.rejects(
    callback("plugins", "check", grant.reservationId, null, { operation: "approved-plugin" }),
    { code: "42501" },
  );
  await assert.rejects(
    callback(
      "plugins",
      "finish",
      grant.reservationId,
      { pluginCalls: 1 },
      { operation: "wrong-plugin" },
    ),
    { code: "42501" },
  );
  for (let replay = 0; replay < 2; replay++)
    assert.equal(
      (
        await callback(
          "plugins",
          "finish",
          grant.reservationId,
          { pluginCalls: 1 },
          { operation: "approved-plugin" },
        )
      ).rows[0].value.settled,
      true,
    );
  assert.equal(
    (
      await callback(
        "plugins",
        "finish",
        grant.reservationId,
        { pluginCalls: 0 },
        { operation: "approved-plugin" },
      )
    ).rows[0].value.settled,
    false,
  );
  await db.exec("set role authenticated");
  await assert.rejects(callback("autonomousCoding"), { code: "42501" });
});

test("known-unused coding attempts can be retried on a new step without double charging the run", async (t) => {
  const { db, callback, state } = await workFeatureFixture(t);
  const unused = (await callback("autonomousCoding")).rows[0].value;
  assert.equal(
    (await callback("autonomousCoding", "finish", unused.reservationId, { codingRuns: 0 })).rows[0]
      .value.settled,
    true,
  );
  state.step.id = another;
  state.step.inputHash = "c".repeat(64);
  await db.query("update work_execution_runs set state=$2 where id=$1", [note, state]);
  const patch = { step: another, hash: "c".repeat(64) };
  const used = (await callback("autonomousCoding", "admit", null, null, patch)).rows[0].value;
  assert.notEqual(used.reservationId, unused.reservationId);
  assert.equal(used.alreadyCounted, false);
  assert.equal(
    (await callback("autonomousCoding", "finish", used.reservationId, { codingRuns: 1 }, patch))
      .rows[0].value.settled,
    true,
  );
  const rows = (await db.query("select feature_units,state from enterprise_workspace_usage")).rows;
  assert.equal(rows.length, 2);
  assert.equal(
    rows.reduce((total, row) => total + row.feature_units.codingRuns, 0),
    1,
  );
});

test("owner browser commands atomically meter bounded seconds and retain settlement after closure", async (t) => {
  const { db, state } = await workFeatureFixture(t);
  state.step = null;
  await db.query("update work_execution_runs set status='paused',state=$2 where id=$1", [
    note,
    state,
  ]);
  const admit = (operation, sequence, actor = owner) =>
    db.query("select admit_enterprise_work_browser_owner($1,$2,$3,1,$4,$5) value", [
      actor,
      note,
      otherNote,
      sequence,
      operation,
    ]);
  const check = (sequence) =>
    db.query("select check_enterprise_work_browser_owner($1,$2,$3,$4) ok", [
      owner,
      note,
      otherNote,
      sequence,
    ]);
  const finish = (sequence, seconds) =>
    db.query("select finish_enterprise_work_browser_owner($1,$2,$3,$4,$5) ok", [
      owner,
      note,
      otherNote,
      sequence,
      seconds,
    ]);
  await assert.rejects(admit("open", 0, outsider), { code: "42501" });
  assert.equal((await admit("open", 0)).rows[0].value.sequence, 1);
  assert.equal((await check(1)).rows[0].ok, true);
  assert.equal((await finish(1, 3)).rows[0].ok, true);
  await assert.rejects(admit("navigate", 0), { code: "40001" });
  assert.equal((await admit("click", 1)).rows[0].value.sequence, 2);
  const usage = (
    await db.query("select feature_units from enterprise_workspace_usage where state='reserved'")
  ).rows;
  assert.deepEqual(usage.map((row) => Object.keys(row.feature_units)[0]).sort(), [
    "cloudBrowserSeconds",
    "computerUseSeconds",
  ]);
  await db.query("update organization_members set revoked_at=now() where user_id=$1", [owner]);
  await assert.rejects(check(2), { code: "42501" });
  await assert.rejects(finish(2, 31), { code: "22023" });
  assert.equal((await finish(2, 2)).rows[0].ok, true);
  assert.equal((await finish(2, 2)).rows[0].ok, true);
  assert.equal((await finish(2, 0)).rows[0].ok, false);
  await db.exec("update work_browser_sessions set operation='close'");
  assert.equal((await check(2)).rows[0].ok, true);
  assert.equal(
    (
      await db.query(
        "select sum((feature_units->>'cloudBrowserSeconds')::int)::int n from enterprise_workspace_usage",
      )
    ).rows[0].n,
    5,
  );
});
