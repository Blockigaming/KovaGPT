import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationsDirectory = new URL("../../supabase/migrations/", import.meta.url);
const historicalMigrations = await Promise.all(
  [
    "20260722123000_connectors_tasks_sharing_settings_audit.sql",
    "20260823220903_client_privilege_hardening.sql",
    "20260903200000_account_lockdown_mode.sql",
  ].map((name) => readFile(new URL(name, migrationsDirectory), "utf8")),
);
const migration = await readFile(
  new URL("20261215072000_kova_user_preferences_service_read.sql", migrationsDirectory),
  "utf8",
);
const ownerA = "11111111-1111-4111-8111-111111111111";
const ownerB = "22222222-2222-4222-8222-222222222222";
const tablePrivileges = [
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "TRUNCATE",
  "REFERENCES",
  "TRIGGER",
  "MAINTAIN",
];

async function database(t) {
  const db = new PGlite();
  t.after(() => db.close());
  // Only prerequisites outside these migrations are supplied by the fixture.
  // user_preferences, its policies, grants, and trigger come from the actual SQL.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema kova_private;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    create table public.scheduled_tasks (id uuid primary key);
  `);
  for (const sql of historicalMigrations) await db.exec(sql);
  await db.query("insert into auth.users(id) values ($1), ($2)", [ownerA, ownerB]);
  return db;
}

async function asRole(db, role, userId, action) {
  assert.ok(["anon", "authenticated", "service_role"].includes(role));
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await action();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

async function privileges(db, role) {
  const result = await db.query(
    `select privilege, has_table_privilege($1, 'public.user_preferences', privilege) as allowed
       from unnest($2::text[]) with ordinality as p(privilege, position)
      order by position`,
    [role, tablePrivileges],
  );
  return Object.fromEntries(result.rows.map(({ privilege, allowed }) => [privilege, allowed]));
}

function expectedPrivileges(...allowed) {
  return Object.fromEntries(tablePrivileges.map((name) => [name, allowed.includes(name)]));
}

async function catalog(db) {
  const queries = {
    roles: `select rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb,
                   rolcanlogin, rolreplication, rolbypassrls
              from pg_roles where rolname in ('anon', 'authenticated', 'service_role', 'postgres')
             order by rolname`,
    schemas: `select nspname, pg_get_userbyid(nspowner) as owner, nspacl::text as acl
                from pg_namespace where nspname in ('auth', 'public', 'kova_private')
               order by nspname`,
    relations: `select n.nspname as schema, c.relname, c.relkind,
                       pg_get_userbyid(c.relowner) as owner,
                       c.relrowsecurity, c.relforcerowsecurity, c.reloptions
                  from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname in ('auth', 'public', 'kova_private')
                 order by n.nspname, c.relname`,
    columns: `select n.nspname as schema, c.relname, a.attname,
                     format_type(a.atttypid, a.atttypmod) as type,
                     a.attnotnull, a.attidentity, a.attgenerated, a.attacl::text as acl,
                     pg_get_expr(d.adbin, d.adrelid) as default_expression
                from pg_attribute a join pg_class c on c.oid = a.attrelid
                join pg_namespace n on n.oid = c.relnamespace
                left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
               where n.nspname in ('auth', 'public', 'kova_private')
                 and a.attnum > 0 and not a.attisdropped
               order by n.nspname, c.relname, a.attnum`,
    constraints: `select n.nspname as schema, c.relname, con.conname,
                         pg_get_constraintdef(con.oid) as definition
                    from pg_constraint con join pg_class c on c.oid = con.conrelid
                    join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname in ('auth', 'public', 'kova_private')
                   order by n.nspname, c.relname, con.conname`,
    policies: `select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
                 from pg_policies where schemaname in ('auth', 'public', 'kova_private')
                order by schemaname, tablename, policyname`,
    triggers: `select n.nspname as schema, c.relname, t.tgname, t.tgenabled,
                      pg_get_triggerdef(t.oid) as definition
                 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                 join pg_namespace n on n.oid = c.relnamespace
                where n.nspname in ('auth', 'public', 'kova_private')
                order by n.nspname, c.relname, t.tgname`,
    routines: `select n.nspname as schema, p.proname,
                      pg_get_function_identity_arguments(p.oid) as arguments,
                      pg_get_userbyid(p.proowner) as owner, p.proacl::text as acl,
                      pg_get_functiondef(p.oid) as definition
                 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('auth', 'public', 'kova_private')
                order by n.nspname, p.proname, arguments`,
    defaults: `select pg_get_userbyid(d.defaclrole) as owner,
                      coalesce(n.nspname, '') as schema, d.defaclobjtype,
                      d.defaclacl::text as acl
                 from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace
                order by owner, schema, d.defaclobjtype`,
    tableAcl: `select n.nspname || '.' || c.relname as table_name,
                      pg_get_userbyid(a.grantor) as grantor,
                      case when a.grantee = 0 then 'PUBLIC'
                           else pg_get_userbyid(a.grantee) end as grantee,
                      a.privilege_type, a.is_grantable
                 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                where n.nspname in ('auth', 'public', 'kova_private') and c.relkind in ('r', 'p')
                order by table_name, grantee, privilege_type, grantor`,
  };
  const result = {};
  for (const [name, query] of Object.entries(queries)) result[name] = (await db.query(query)).rows;
  return result;
}

async function insertOwnerPreferences(db, userId) {
  const result = await asRole(db, "authenticated", userId, () =>
    db.query(
      `insert into public.user_preferences(user_id, settings)
       values ($1, '{"rlsMarker":"preferences-service-read","lockdown_mode":true}')
       returning user_id`,
      [userId],
    ),
  );
  assert.deepEqual(result.rows, [{ user_id: userId }]);
}

async function assertOwnerIsolation(db) {
  const own = await asRole(db, "authenticated", ownerA, () =>
    db.query("select user_id from public.user_preferences where user_id = $1", [ownerA]),
  );
  assert.deepEqual(own.rows, [{ user_id: ownerA }]);
  await asRole(db, "authenticated", ownerB, async () => {
    const read = await db.query("select user_id from public.user_preferences where user_id = $1", [
      ownerA,
    ]);
    assert.deepEqual(read.rows, []);
    const update = await db.query(
      "update public.user_preferences set settings = '{}' where user_id = $1 returning user_id",
      [ownerA],
    );
    assert.deepEqual(update.rows, []);
    await assert.rejects(
      () => db.query("delete from public.user_preferences where user_id = $1", [ownerA]),
      { code: "42501" },
    );
    await assert.rejects(
      () => db.query("insert into public.user_preferences(user_id) values ($1)", [ownerA]),
      { code: "42501" },
    );
  });
  await asRole(db, "anon", null, async () => {
    for (const sql of [
      "select user_id from public.user_preferences where user_id = $1",
      "insert into public.user_preferences(user_id) values ($1)",
      "update public.user_preferences set settings = '{}' where user_id = $1",
      "delete from public.user_preferences where user_id = $1",
    ]) {
      await assert.rejects(() => db.query(sql, [ownerA]), { code: "42501" });
    }
  });
}

test("the historical migrations reproduce missing service authority without an owner write failure", async (t) => {
  const db = await database(t);
  assert.deepEqual(await privileges(db, "service_role"), expectedPrivileges());
  assert.deepEqual(await privileges(db, "anon"), expectedPrivileges());
  assert.deepEqual(
    await privileges(db, "authenticated"),
    expectedPrivileges("SELECT", "INSERT", "UPDATE"),
  );
  await insertOwnerPreferences(db, ownerA);
  await asRole(db, "service_role", null, async () => {
    await assert.rejects(
      () => db.query("insert into public.user_preferences(user_id) values ($1)", [ownerB]),
      { code: "42501" },
    );
    await assert.rejects(() => db.query("select user_id from public.user_preferences"), {
      code: "42501",
    });
  });
  await assertOwnerIsolation(db);
});

test("the forward grants only service SELECT, preserves the catalog, and is idempotent", async (t) => {
  const db = await database(t);
  const before = await catalog(db);
  await db.exec(migration);
  const after = await catalog(db);
  const serviceGrant = (entry) =>
    entry.table_name === "public.user_preferences" && entry.grantee === "service_role";
  assert.deepEqual(after.tableAcl.filter(serviceGrant), [
    {
      table_name: "public.user_preferences",
      grantor: "postgres",
      grantee: "service_role",
      privilege_type: "SELECT",
      is_grantable: false,
    },
  ]);
  assert.deepEqual(
    after.tableAcl.filter((entry) => !serviceGrant(entry)),
    before.tableAcl,
  );
  assert.deepEqual({ ...after, tableAcl: null }, { ...before, tableAcl: null });
  assert.deepEqual(await privileges(db, "service_role"), expectedPrivileges("SELECT"));
  assert.deepEqual(await privileges(db, "anon"), expectedPrivileges());
  assert.deepEqual(
    await privileges(db, "authenticated"),
    expectedPrivileges("SELECT", "INSERT", "UPDATE"),
  );
  await db.exec(migration);
  assert.deepEqual(await catalog(db), after);

  await insertOwnerPreferences(db, ownerA);
  await insertOwnerPreferences(db, ownerB);
  await assertOwnerIsolation(db);
  await asRole(db, "service_role", null, async () => {
    const read = await db.query("select user_id from public.user_preferences order by user_id");
    assert.deepEqual(read.rows, [{ user_id: ownerA }, { user_id: ownerB }]);
    for (const sql of [
      "insert into public.user_preferences(user_id) values ($1)",
      "update public.user_preferences set settings = '{}' where user_id = $1",
      "delete from public.user_preferences where user_id = $1",
    ]) {
      await assert.rejects(() => db.query(sql, [ownerA]), { code: "42501" });
    }
    await assert.rejects(() => db.query("truncate table public.user_preferences"), {
      code: "42501",
    });
  });

  // Model the completed hard Auth-user deletion, not a privileged table DELETE.
  const deleted = await db.query("delete from auth.users where id = $1 returning id", [ownerA]);
  assert.deepEqual(deleted.rows, [{ id: ownerA }]);
  await asRole(db, "service_role", null, async () => {
    const absent = await db.query(
      "select user_id from public.user_preferences where user_id = $1",
      [ownerA],
    );
    assert.deepEqual(absent.rows, []);
    const remaining = await db.query(
      "select user_id from public.user_preferences order by user_id",
    );
    assert.deepEqual(remaining.rows, [{ user_id: ownerB }]);
  });
});

test("the forward preserves pre-existing historical service and client grants", async (t) => {
  const db = await database(t);
  // The captured historical lineage already has all eight service privileges
  // and four client DML privileges; this forward must neither revoke nor expand them.
  await db.exec(`
    grant all privileges on table public.user_preferences to service_role;
    grant select, insert, update, delete on table public.user_preferences to anon, authenticated;
  `);
  assert.deepEqual(await privileges(db, "service_role"), expectedPrivileges(...tablePrivileges));
  const before = await catalog(db);
  await db.exec(migration);
  await db.exec(migration);
  assert.deepEqual(await catalog(db), before);
  for (const role of ["anon", "authenticated"]) {
    assert.deepEqual(
      await privileges(db, role),
      expectedPrivileges("SELECT", "INSERT", "UPDATE", "DELETE"),
    );
  }
});
