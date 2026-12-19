import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
export const owner = "11000000-0000-4000-8000-000000000001",
  member = "11000000-0000-4000-8000-000000000002",
  outsider = "11000000-0000-4000-8000-000000000003";
export const org = "22000000-0000-4000-8000-000000000001",
  otherOrg = "22000000-0000-4000-8000-000000000002";
export async function enterpriseStorageFixture(t) {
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
        work: true,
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
