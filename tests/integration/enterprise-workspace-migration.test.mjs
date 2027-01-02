import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL("../../supabase/migrations/20261124102000_enterprise_workspace.sql", import.meta.url),
  "utf8",
);
const securityPolicyMigration = readFileSync(
  new URL(
    "../../supabase/migrations/20261202205000_enterprise_security_policy_entitlements.sql",
    import.meta.url,
  ),
  "utf8",
);
const owner = "11000000-0000-4000-8000-000000000001";
const member = "11000000-0000-4000-8000-000000000002";
const outsider = "11000000-0000-4000-8000-000000000003";
const otherOwner = "11000000-0000-4000-8000-000000000004";
const org = "22000000-0000-4000-8000-000000000001";
const otherOrg = "22000000-0000-4000-8000-000000000002";

test("Enterprise workspace activation, seat enforcement and shared resources stay tenant-scoped", async (t) => {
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
      policy_version text,state text not null default 'active', retention_days_draft integer);
    create table public.organization_domains(id uuid primary key default gen_random_uuid(),
      organization_id uuid, domain text, state text not null default 'pending',
      verified_at timestamptz, verification_expires_at timestamptz);
    create table public.organization_sso_connections(organization_id uuid primary key,
      domain_id uuid,provider_id uuid,state text);
    create table public.organization_members(organization_id uuid,user_id uuid,role text,
      revoked_at timestamptz, primary key(organization_id,user_id));
    create table public.organization_invitations(organization_id uuid,recipient_user_id uuid,
      state text,expires_at timestamptz);
    create table public.organization_audit_events(organization_id uuid,actor_user_id uuid,
      subject_user_id uuid,action text,details jsonb);
  `);
  await db.exec(migration);
  await db.exec(securityPolicyMigration);
  await db.query(
    "insert into auth.users values ($1,'owner@example.com'),($2,'member@example.com'),($3,'outsider@example.com'),($4,'second@example.com')",
    [owner, member, outsider, otherOwner],
  );
  const plan = {
    entitlements: {
      features: { companyKnowledge: true, workspaceAdministration: true },
      administration: ["resources"],
      models: { "kova-argon-4.6": 100, "kova-neon-4.6": 0 },
      reasoning: ["lite"],
    },
  };
  const activate = (id, user, email, seats = 2) =>
    db.query(
      "select activate_enterprise_workspace($1,$2,'Workspace',$3,$4,$5,$6,now()::date+7) as value",
      [id, user, seats, JSON.stringify(plan), owner, email],
    );
  const access = async (
    actor,
    organization,
    action,
    resourceId = null,
    revision = null,
    kind = "knowledge",
  ) =>
    (
      await db.query(
        "select access_enterprise_workspace_resources($1,$2,$3,$4,$5,$6,'Handbook','Private workspace text') as value",
        [actor, organization, kind, action, resourceId, revision],
      )
    ).rows[0].value;
  const first = (await activate(org, owner, "owner@example.com")).rows[0].value;
  assert.deepEqual((await activate(org, owner, "owner@example.com")).rows[0].value, first);
  const denied = (error) =>
    error.code === "42501" && error.message === "enterprise_security_policy_not_entitled";
  const claimDomain = () =>
    db.query(
      "insert into organization_domains(organization_id,domain) values($1,'corp.example.com') returning id",
      [org],
    );
  const saveRetention = (days) =>
    db.query("update organizations set retention_days_draft=$1 where id=$2", [days, org]);
  const setFeature = (feature, enabled) =>
    db.query(
      "update enterprise_workspace_contracts set plan=jsonb_set(plan,array['entitlements','features',$2],to_jsonb($3::boolean),true) where organization_id=$1",
      [org, feature, enabled],
    );
  const configureSso = (domainId) =>
    db.query(
      "insert into organization_sso_connections values($1,$2,gen_random_uuid(),'configured')",
      [org, domainId],
    );
  await assert.rejects(claimDomain(), denied);
  await assert.rejects(saveRetention(30), denied);
  await setFeature("securitySettings", true);
  const domain = (await claimDomain()).rows[0].id;
  await db.query(
    "update organization_domains set state='verified',verified_at=now(),verification_expires_at=now()+interval '1 day' where id=$1",
    [domain],
  );
  await saveRetention(30);
  await assert.rejects(configureSso(domain), denied);
  await setFeature("sso", true);
  await configureSso(domain);
  await setFeature("securitySettings", false);
  await assert.rejects(saveRetention(60), denied);
  await saveRetention(null);
  await setFeature("sso", false);
  await assert.rejects(
    db.query(
      "update organization_domains set verification_expires_at=now()+interval '2 days' where id=$1",
      [domain],
    ),
    denied,
  );
  await db.query("update organization_domains set state='revoked' where id=$1", [domain]);
  await db.query(
    "update organization_sso_connections set state='disabled' where organization_id=$1",
    [org],
  );
  await assert.rejects(
    db.query(
      "update organization_sso_connections set state='configured' where organization_id=$1",
      [org],
    ),
    denied,
  );
  await db.query("update enterprise_workspace_contracts set plan=$2 where organization_id=$1", [
    org,
    JSON.stringify(plan),
  ]);

  await assert.rejects(activate(org, owner, "owner@example.com", 3), { code: "40001" });
  await assert.rejects(activate(org, owner, "owner@example.com", 101), { code: "22023" });
  await assert.rejects(activate(otherOrg, otherOwner, "owner@example.com"), { code: "42501" });
  await activate(otherOrg, otherOwner, "second@example.com");
  await db.query(
    "insert into organization_members(organization_id,user_id,role) values($1,$2,'member')",
    [org, member],
  );
  await assert.rejects(
    db.query(
      "insert into organization_members(organization_id,user_id,role) values($1,$2,'member')",
      [org, outsider],
    ),
    { code: "54000" },
  );
  await assert.rejects(
    db.query("update enterprise_workspace_contracts set seat_count=1 where organization_id=$1", [
      org,
    ]),
    { code: "54000" },
  );
  const scope = (await db.query("select read_enterprise_organization_scope($1) as value", [member]))
    .rows[0].value;
  assert.deepEqual(scope[0].models, ["kova-argon-4.6"]);
  assert.equal(scope[0].id, org);
  const resource = await access(owner, org, "create");
  const listed = await access(member, org, "list");
  assert.equal(listed.seatsUsed, 2);
  assert.equal(listed.canEdit, false);
  assert.equal((await access(member, org, "read", resource.id)).content, "Private workspace text");
  const originalBytes = Buffer.byteLength("HandbookPrivate workspace text", "utf8");
  assert.equal(listed.textStorageBytes, originalBytes);
  assert.equal(listed.storageLimitBytes, null);
  await db.query(
    "update enterprise_workspace_contracts set plan=jsonb_set(plan,'{entitlements,limits}',$2::jsonb) where organization_id=$1",
    [org, JSON.stringify({ storageBytes: originalBytes + 4 })],
  );
  const capped = await access(owner, org, "list");
  assert.equal(capped.storageLimitBytes, originalBytes + 4);
  await assert.rejects(access(owner, org, "create"), { code: "54000" });
  // UTF-8, not the number of characters, is the authoritative quantity.
  await db.query(
    "insert into enterprise_workspace_resources(organization_id,kind,title,content) values($1,'knowledge','x',$2)",
    [org, "\u00e9"],
  );
  assert.equal((await access(owner, org, "list")).textStorageBytes, originalBytes + 3);
  await assert.rejects(
    db.query(
      "insert into enterprise_workspace_resources(organization_id,kind,title,content) values($1,'knowledge','x',$2)",
      [org, "\u00e9"],
    ),
    { code: "54000" },
  );
  await assert.rejects(
    db.query("update enterprise_workspace_resources set organization_id=$2 where id=$1", [
      resource.id,
      otherOrg,
    ]),
    { code: "42501" },
  );
  await db.query("delete from enterprise_workspace_resources where organization_id=$1 and id<>$2", [
    org,
    resource.id,
  ]);
  assert.equal((await access(owner, org, "list")).textStorageBytes, originalBytes);

  await db.exec(
    readFileSync(
      new URL(
        "../../supabase/migrations/20261124103000_enterprise_usage_policy.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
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
    readFileSync(
      new URL(
        "../../supabase/migrations/20261202164000_enterprise_workspace_overages.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const uploadId = "33000000-0000-4000-8000-000000000001";
  const upload = (actor, id = uploadId) =>
    db.query("select upload_enterprise_workspace_text($1,$2,$3,'knowledge','x',$4) as value", [
      actor,
      org,
      id,
      "\u00e9",
    ]);
  await assert.rejects(upload(owner), { code: "42501" });
  await db.query(
    "update enterprise_workspace_contracts set plan=jsonb_set(jsonb_set(plan,'{entitlements,features,fileUploads}','true'),'{entitlements,limits}',$2::jsonb) where organization_id=$1",
    [org, JSON.stringify({ storageBytes: originalBytes + 4, uploadCount: 1, uploadBytes: 2 })],
  );
  await assert.rejects(upload(member), { code: "42501" });
  const uploaded = (await upload(owner)).rows[0].value;
  assert.equal((await access(owner, org, "read", uploaded.id)).content, "\u00e9");
  await assert.rejects(upload(owner), { code: "23505" });
  await assert.rejects(upload(owner, "33000000-0000-4000-8000-000000000002"), { code: "54000" });
  const usage = (await db.query("select state,feature_units from enterprise_workspace_usage")).rows;
  assert.deepEqual(usage, [
    { state: "settled", feature_units: { uploadCount: 1, uploadBytes: 2 } },
  ]);
  await access(owner, org, "delete", uploaded.id, uploaded.revision);
  await assert.rejects(access(otherOwner, org, "read", resource.id), { code: "42501" });
  await assert.rejects(access(otherOwner, otherOrg, "read", resource.id), { code: "P0002" });
  await assert.rejects(access(member, org, "update", resource.id, resource.revision), {
    code: "42501",
  });
  await assert.rejects(access(owner, org, "list", null, null, "agent"), { code: "42501" });
  await assert.rejects(access(owner, org, "update", resource.id, 99), { code: "40001" });
  await db.query(
    "update enterprise_workspace_contracts set started_at=now()-interval '1 day',valid_until=now()-interval '1 second' where organization_id=$1",
    [org],
  );
  await assert.rejects(access(owner, org, "list"), { code: "42501" });
  await db.exec("set role authenticated");
  await assert.rejects(access(owner, otherOrg, "list"), { code: "42501" });
  await assert.rejects(db.query("select * from enterprise_workspace_resources"), { code: "42501" });
});
