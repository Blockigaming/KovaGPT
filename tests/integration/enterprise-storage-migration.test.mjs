import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
const owner = "11000000-0000-4000-8000-000000000001",
  member = "11000000-0000-4000-8000-000000000002",
  outsider = "11000000-0000-4000-8000-000000000003";
const org = "22000000-0000-4000-8000-000000000001",
  otherOrg = "22000000-0000-4000-8000-000000000002";
const fileId = "33000000-0000-4000-8000-000000000001",
  secondFile = "33000000-0000-4000-8000-000000000002";
const requestId = "44000000-0000-4000-8000-000000000001",
  secondRequest = "44000000-0000-4000-8000-000000000002";
const writeAttempt = "99000000-0000-4000-8000-000000000001";
async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema kova_private;
    create table auth.users(id uuid primary key,email text unique);
    create function kova_private.verified_auth_user_for_email(p_email text) returns uuid language sql stable as $$ select id from auth.users where email=p_email $$;
    create function kova_private.auth_account_available(p_user uuid,boolean) returns boolean language sql stable as $$ select exists(select 1 from auth.users where id=p_user) $$;
    create function kova_private.lock_organization_accounts(uuid[]) returns void language plpgsql as $$ begin return; end $$;
    create table public.organizations(id uuid primary key,name text,created_by uuid,policy_version text,state text not null default 'active');
    create table public.organization_members(organization_id uuid,user_id uuid,role text,revoked_at timestamptz,primary key(organization_id,user_id));
    create table public.organization_invitations(organization_id uuid,recipient_user_id uuid,state text,expires_at timestamptz);
    create table public.organization_audit_events(organization_id uuid,actor_user_id uuid,subject_user_id uuid,action text,details jsonb);
    create table public.kova_enterprise_sales(request_id uuid primary key,organization_id uuid,state text,accepted_owner uuid,plan jsonb,active_until timestamptz,stripe_subscription_id text,stripe_customer_id text,stripe_environment text);
    create table public.kova_enterprise_sales_history(request_id uuid,action text,actor uuid,private_note text);
  `);
  for (const name of [
    "20261124102000_enterprise_workspace.sql",
    "20261124103000_enterprise_usage_policy.sql",
    "20261202164000_enterprise_workspace_overages.sql",
    "20261202200940_enterprise_execution_metering.sql",
    "20261202202000_enterprise_storage_and_assistants.sql",
  ])
    await db.exec(readFileSync(`supabase/migrations/${name}`, "utf8"));
  await db.query(
    "insert into auth.users values ($1,'owner@example.com'),($2,'member@example.com'),($3,'outsider@example.com')",
    [owner, member, outsider],
  );
  const plan = {
    entitlements: {
      features: {
        fileUploads: true,
        customAssistants: true,
        companyKnowledge: true,
        workspaceAdministration: true,
        adFree: true,
      },
      limits: { uploadCount: 10, uploadBytes: 1000, storageBytes: 100, customAssistants: 1 },
      models: { "kova-argon-4.6": 100 },
      reasoning: ["lite"],
      administration: ["resources"],
      workspaceCredits: 100000,
      spendCapCents: 100,
      creditReset: "monthly",
      pluginIds: [],
      experimentalKeys: [],
    },
  };
  await db.query(
    "select activate_enterprise_workspace($1,$2,'Workspace',5,$3,$2,'owner@example.com',null)",
    [org, owner, JSON.stringify(plan)],
  );
  await db.query(
    "select activate_enterprise_workspace($1,$2,'Other',5,$3,$2,'outsider@example.com',null)",
    [otherOrg, outsider, JSON.stringify(plan)],
  );
  await db.query("insert into organization_members values ($1,$2,'member',null)", [org, member]);
  return db;
}
async function reserve(
  db,
  { actor = owner, organization = org, id = fileId, req = requestId, size = 8, text = "body" } = {},
) {
  return (
    await db.query(
      "select reserve_enterprise_file_upload($1,$2,$3,$4,'test.pdf','application/pdf',$5,$6,$7) value",
      [actor, organization, req, id, size, "a".repeat(64), text],
    )
  ).rows[0].value;
}
async function access(db, file, operation, actor = owner, organization = org) {
  return (
    await db.query("select access_enterprise_file($1,$2,$3,$4,$5) value", [
      actor,
      organization,
      file?.id ?? null,
      file?.generation ?? null,
      operation,
    ])
  ).rows[0].value;
}
async function claimWrite(db, file, attempt = writeAttempt, actor = owner) {
  return (
    await db.query("select claim_enterprise_file_write($1,$2,$3,$4,$5) value", [
      actor,
      org,
      file.id,
      file.generation,
      attempt,
    ])
  ).rows[0].value;
}
async function finishWrite(db, file, attempt = writeAttempt, outcome = "confirmed", actor = owner) {
  return (
    await db.query("select finish_enterprise_file_write($1,$2,$3,$4,$5) value", [
      actor,
      file.id,
      file.generation,
      attempt,
      outcome,
    ])
  ).rows[0].value;
}
async function confirmWrite(db, file) {
  const receipt = await claimWrite(db, file);
  await finishWrite(db, file, receipt.attemptId);
}
test("Enterprise file identity, retries, read scope and settlement remain organization-bound", async (t) => {
  const db = await fixture(t);
  await assert.rejects(reserve(db, { actor: outsider }), { code: "42501" });
  const file = await reserve(db);
  assert.match(file.storage_path, new RegExp(`^enterprise/${org}/`));
  assert.equal(file.state, "pending");
  assert.deepEqual(await reserve(db), file);
  await assert.rejects(reserve(db, { size: 9 }), { code: "40001" });
  await assert.rejects(reserve(db, { id: secondFile }), { code: "23505" });
  assert.equal(
    (await db.query("select count(*)::int n from enterprise_workspace_usage")).rows[0].n,
    1,
  );
  await assert.rejects(access(db, file, "read"), { code: "P0002" });
  await assert.rejects(access(db, file, "publish"), { code: "40001" });
  await confirmWrite(db, file);
  await access(db, file, "publish");
  await access(db, file, "publish");
  assert.equal((await access(db, file, "read", member)).id, fileId);
  await assert.rejects(access(db, file, "read", outsider), { code: "42501" });
  await assert.rejects(access(db, file, "read", outsider, otherOrg), { code: "P0002" });
  await assert.rejects(access(db, file, "retire", member), { code: "42501" });
  assert.equal(
    (await db.query("select state,feature_units from enterprise_workspace_usage")).rows[0].state,
    "settled",
  );
  const context = (
    await db.query("select read_enterprise_inference_context($1,$2,$3) value", [
      member,
      org,
      [fileId],
    ])
  ).rows[0].value;
  assert.equal(context.resources[0].kind, "file");
  assert.equal(context.resources[0].content, "body");
  await db.query("update organization_members set revoked_at=now() where user_id=$1", [member]);
  await assert.rejects(access(db, file, "read", member), { code: "42501" });
});
test("binary storage and text storage share a cap and capacity releases only after physical cleanup", async (t) => {
  const db = await fixture(t);
  const file = await reserve(db, { size: 80, text: "1234567890" });
  await assert.rejects(reserve(db, { id: secondFile, req: secondRequest }), { code: "54000" });
  await assert.rejects(
    db.query(
      "select access_enterprise_workspace_resources($1,$2,'knowledge','create',null,null,'title','content')",
      [owner, org],
    ),
    { code: "54000" },
  );
  await confirmWrite(db, file);
  await access(db, file, "publish");
  await access(db, file, "retire");
  await assert.rejects(access(db, file, "read"), { code: "P0002" });
  await assert.rejects(reserve(db, { id: secondFile, req: secondRequest }), { code: "54000" });
  await access(db, file, "deleted");
  await access(db, file, "deleted");
  const next = await reserve(db, { id: secondFile, req: secondRequest });
  assert.equal(next.state, "pending");
});
test("custom assistant capacity, administration and inference honor the current contract", async (t) => {
  const db = await fixture(t);
  const create = (actor) =>
    db.query(
      "select access_enterprise_workspace_resources($1,$2,'assistant','create',null,null,'Assistant','Use supplied evidence') value",
      [actor, org],
    );
  await assert.rejects(create(member), { code: "42501" });
  const assistant = (await create(owner)).rows[0].value;
  await assert.rejects(create(owner), { code: "54000" });
  const scopes = (
    await db.query("select read_enterprise_organization_scope($1,$2) value", [member, org])
  ).rows[0].value;
  assert.equal(scopes[0].canAssistants, true);
  assert.equal(scopes[0].features.adFree, true);
  assert.equal(
    (
      await db.query("select read_enterprise_inference_context($1,$2,$3) value", [
        member,
        org,
        [assistant.id],
      ])
    ).rows[0].value.resources[0].kind,
    "assistant",
  );
  await db.query(
    "update enterprise_workspace_contracts set plan=jsonb_set(plan,'{entitlements,features,customAssistants}','false') where organization_id=$1",
    [org],
  );
  await assert.rejects(
    db.query("select read_enterprise_inference_context($1,$2,$3)", [member, org, [assistant.id]]),
    { code: "42501" },
  );
});
test("contract changes or suspension block pending publication and public roles cannot bypass file RPCs", async (t) => {
  const db = await fixture(t),
    file = await reserve(db);
  await confirmWrite(db, file);
  await db.query(
    "update enterprise_workspace_contracts set revision=revision+1 where organization_id=$1",
    [org],
  );
  await assert.rejects(access(db, file, "publish"), { code: "40001" });
  await db.query(
    "update enterprise_workspace_contracts set state='suspended' where organization_id=$1",
    [org],
  );
  await assert.rejects(access(db, file, "list"), { code: "42501" });
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from enterprise_workspace_files"), { code: "42501" });
  await assert.rejects(access(db, file, "list"), { code: "42501" });
  await assert.rejects(claimWrite(db, file), { code: "42501" });
  await assert.rejects(finishWrite(db, file), { code: "42501" });
});

test("original-file retirement retains capacity until the sole in-flight write has a receipt and physical cleanup", async (t) => {
  const db = await fixture(t),
    file = await reserve(db, { actor: member, size: 80, text: "1234567890" });
  assert.equal((await claimWrite(db, file, writeAttempt, member)).claimed, true);
  const nextAttempt = "99000000-0000-4000-8000-000000000002";
  assert.deepEqual(await claimWrite(db, file, nextAttempt, member), {
    claimed: false,
    attemptId: writeAttempt,
    state: "inflight",
  });
  await access(db, file, "retire");
  await assert.rejects(access(db, file, "deleted"), { code: "40001" });
  await assert.rejects(claimWrite(db, file, nextAttempt, member), { code: "40001" });
  await assert.rejects(reserve(db, { id: secondFile, req: secondRequest }), { code: "54000" });
  await db.query("update organization_members set revoked_at=now() where user_id=$1", [member]);
  assert.equal(await finishWrite(db, file, writeAttempt, "confirmed", member), true);
  await assert.rejects(reserve(db, { id: secondFile, req: secondRequest }), { code: "54000" });
  await access(db, file, "deleted");
  assert.equal((await reserve(db, { id: secondFile, req: secondRequest })).state, "pending");
});

test("original-file write receipts cannot settle another attempt, generation, or owner", async (t) => {
  const db = await fixture(t),
    file = await reserve(db);
  await claimWrite(db, file);
  await assert.rejects(finishWrite(db, file, writeAttempt, "confirmed", member), { code: "40001" });
  await assert.rejects(finishWrite(db, { ...file, generation: secondFile }), { code: "40001" });
  assert.equal(await finishWrite(db, file, writeAttempt, "rejected"), true);
  const nextAttempt = "99000000-0000-4000-8000-000000000002";
  assert.equal((await claimWrite(db, file, nextAttempt)).claimed, true);
  await assert.rejects(finishWrite(db, file), { code: "40001" });
  await assert.rejects(access(db, file, "publish"), { code: "40001" });
  await finishWrite(db, file, nextAttempt);
  await access(db, file, "publish");
});
