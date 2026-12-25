import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_MATRIX_PATH = "release-rls-matrix.json";
const DENIED_STATUSES = new Set([401, 403]);
const AUTHENTICATED_DENIED_STATUSES = new Set([403]);
const PRODUCTION_PROJECT_REF = "mfbycmbjygcfkrsuepxf";

export function projectRefFromUrl(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    const match = url.hostname.match(/^([a-z0-9]{20})\.supabase\.co$/u);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function validateRlsMatrix(matrix, databaseContract) {
  if (matrix?.schemaVersion !== 2) throw new Error("rls_matrix_schema_invalid");
  const protectedTables = Array.isArray(matrix.protectedTables) ? matrix.protectedTables : [];
  if (!protectedTables.length) throw new Error("rls_matrix_empty");
  const declared = new Set(databaseContract?.tables ?? []);
  const names = new Set();
  const bindings = new Set(["USER_A", "USER_B", "EMAIL_A", "EMAIL_B", "MARKER"]);

  for (const entry of protectedTables) {
    if (!entry || typeof entry.table !== "string" || !entry.table)
      throw new Error("rls_matrix_table_invalid");
    if (names.has(entry.table)) throw new Error(`rls_matrix_duplicate:${entry.table}`);
    names.add(entry.table);
    if (!declared.has(entry.table)) throw new Error(`rls_matrix_unknown_table:${entry.table}`);
    if (
      !Array.isArray(entry.operations) ||
      !["select", "update", "delete"].every((op) => entry.operations.includes(op))
    ) {
      throw new Error(`rls_matrix_operations_incomplete:${entry.table}`);
    }
    if (
      !["direct_user", "project_membership", "shared_resource", "server_managed"].includes(
        entry.accessModel,
      )
    ) {
      throw new Error(`rls_matrix_access_model_invalid:${entry.table}`);
    }
    const fixture = entry.fixture;
    if (!fixture || typeof fixture !== "object")
      throw new Error(`rls_matrix_fixture_missing:${entry.table}`);
    if (typeof fixture.idColumn !== "string" || !fixture.idColumn)
      throw new Error(`rls_matrix_id_column_missing:${entry.table}`);
    if (!fixture.row || typeof fixture.row !== "object" || Array.isArray(fixture.row))
      throw new Error(`rls_matrix_row_missing:${entry.table}`);
    if (
      !fixture.updatePatch ||
      typeof fixture.updatePatch !== "object" ||
      Array.isArray(fixture.updatePatch)
    ) {
      throw new Error(`rls_matrix_update_patch_missing:${entry.table}`);
    }
    const seedAuthority = fixture.seedAuthority ?? "service";
    const cleanup = fixture.cleanup ?? "direct";
    if (
      !["service", "owner"].includes(seedAuthority) ||
      !["direct", "auth-user-cascade"].includes(cleanup)
    )
      throw new Error(`rls_matrix_fixture_authority_invalid:${entry.table}`);
    if (
      entry.table === "user_preferences" ||
      seedAuthority === "owner" ||
      cleanup === "auth-user-cascade"
    ) {
      if (
        entry.table !== "user_preferences" ||
        entry.accessModel !== "direct_user" ||
        fixture.idColumn !== "user_id" ||
        fixture.row.user_id !== "$USER_A" ||
        seedAuthority !== "owner" ||
        cleanup !== "auth-user-cascade"
      )
        throw new Error(`rls_matrix_owner_fixture_invalid:${entry.table}`);
    }
    for (const [binding, column] of Object.entries(fixture.bindings ?? {})) {
      if (!/^[A-Z][A-Z0-9_]*$/u.test(binding) || typeof column !== "string" || !column)
        throw new Error(`rls_matrix_binding_invalid:${entry.table}`);
      bindings.add(binding);
    }
  }

  return {
    protectedTableCount: protectedTables.length,
    fixtureCount: protectedTables.filter((entry) => entry.fixture).length,
    bindings: [...bindings].sort(),
  };
}

export function assertSafeRlsTarget({ supabaseUrl, expectedRef, productionRef, execute }) {
  const actualRef = projectRefFromUrl(supabaseUrl);
  if (!actualRef || actualRef !== expectedRef) throw new Error("rls_rehearsal_target_mismatch");
  if (execute && [PRODUCTION_PROJECT_REF, productionRef].includes(actualRef))
    throw new Error("rls_rehearsal_production_target_prohibited");
  return actualRef;
}

export function localRlsCredentials(status) {
  // Read these values only from `supabase status -o json`, never from inherited
  // SUPABASE_* deployment credentials. This path cannot target a hosted project.
  if (status?.API_URL !== "http://127.0.0.1:54321")
    throw new Error("rls_local_loopback_target_required");
  for (const [name, role] of [
    ["ANON_KEY", "anon"],
    ["SERVICE_ROLE_KEY", "service_role"],
  ]) {
    let claims;
    try {
      const pieces = status[name].split(".");
      if (pieces.length !== 3 || pieces.some((piece) => !piece)) throw new Error();
      claims = JSON.parse(Buffer.from(pieces[1], "base64url"));
    } catch {
      throw new Error("rls_local_cli_credentials_required");
    }
    if (claims?.iss !== "supabase-demo" || claims?.role !== role)
      throw new Error("rls_local_cli_credentials_required");
  }
  return {
    supabaseUrl: status.API_URL,
    publishableKey: status.ANON_KEY,
    serviceKey: status.SERVICE_ROLE_KEY,
  };
}

export async function executeLocalRlsMatrix({
  matrix,
  databaseContract,
  status,
  fetchImpl = fetch,
}) {
  validateRlsMatrix(matrix, databaseContract);
  const credentials = localRlsCredentials(status);
  const result = await executeMatrix({ matrix, ...credentials, fetchImpl });
  return { ...result, target: "local-loopback", hostedProjectUsed: false };
}

function substitute(value, context) {
  if (typeof value === "string") {
    return value.replace(/\$([A-Z][A-Z0-9_]*)/gu, (_match, name) => {
      if (!(name in context)) throw new Error(`rls_fixture_binding_missing:${name}`);
      return String(context[name]);
    });
  }
  if (Array.isArray(value)) return value.map((item) => substitute(item, context));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substitute(item, context)]),
    );
  }
  return value;
}

async function request(url, init, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.text();
  let data;
  try {
    data = body ? JSON.parse(body) : null;
  } catch {
    data = body;
  }
  return { response, data };
}

function assertDenied(result, code, deniedStatuses = DENIED_STATUSES) {
  if (result.response.ok) {
    if (!Array.isArray(result.data) || result.data.length !== 0) throw new Error(code);
    return;
  }
  if (!deniedStatuses.has(result.response.status)) {
    throw new Error(`${code}:unexpected_status_${result.response.status}`);
  }
}

function dataHeaders(key, token = null) {
  return {
    apikey: key,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
}

async function selectFixture(supabaseUrl, entry, fixture, headers, fetchImpl = fetch) {
  const filter = `${encodeURIComponent(fixture.idColumn)}=eq.${encodeURIComponent(String(fixture.id))}`;
  return request(`${supabaseUrl}/rest/v1/${entry.table}?${filter}`, { headers }, fetchImpl);
}

async function assertFixtureStillExists(supabaseUrl, entry, fixture, adminHeaders, fetchImpl) {
  const result = await selectFixture(supabaseUrl, entry, fixture, adminHeaders, fetchImpl);
  if (!result.response.ok || !Array.isArray(result.data) || result.data.length !== 1)
    throw new Error(`rls_fixture_missing_after_denial:${entry.table}`);
}

async function cleanupProjectFixture({ supabaseUrl, fixture, ownerId, adminHeaders, fetchImpl }) {
  const projectId = String(fixture.id);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
  if (fixture.idColumn !== "id" || !uuid.test(projectId) || !uuid.test(ownerId))
    throw new Error("project_fixture_cleanup_scope_invalid");

  const call = (url, init) => request(url, { headers: adminHeaders, ...init }, fetchImpl);
  const assertEmpty = async (table, filters) => {
    const query = new URLSearchParams({ ...filters, limit: "1" });
    const remaining = await call(`${supabaseUrl}/rest/v1/${table}?${query}`);
    if (!remaining.response.ok || !Array.isArray(remaining.data) || remaining.data.length !== 0)
      throw new Error("project_fixture_cleanup_unverified");
  };
  const scope = {
    p_user_id: ownerId,
    p_project_id: projectId,
    p_attempt_id: crypto.randomUUID(),
  };
  const claimed = await call(`${supabaseUrl}/rest/v1/rpc/claim_project_deletion`, {
    method: "POST",
    body: JSON.stringify(scope),
  });
  if (
    !claimed.response.ok ||
    claimed.data?.state !== "claimed" ||
    claimed.data?.projectId !== projectId
  )
    throw new Error("project_fixture_cleanup_claim_failed");

  // Child fixtures are removed in reverse order. This runner uploads no Storage
  // objects, so any remaining metadata or object must block finalization.
  await assertEmpty("project_files", { project_id: `eq.${projectId}` });
  const storage = await call(`${supabaseUrl}/storage/v1/object/list/project-files`, {
    method: "POST",
    body: JSON.stringify({
      prefix: projectId,
      limit: 1,
      offset: 0,
      sortBy: { column: "name", order: "asc" },
    }),
  });
  if (!storage.response.ok || !Array.isArray(storage.data) || storage.data.length !== 0)
    throw new Error("project_fixture_storage_not_empty");

  const finalized = await call(`${supabaseUrl}/rest/v1/rpc/finalize_project_deletion`, {
    method: "POST",
    body: JSON.stringify({ ...scope, p_retained_paths: [] }),
  });
  if (!finalized.response.ok || finalized.data?.deleted !== true)
    throw new Error("project_fixture_cleanup_finalize_failed");
  await assertEmpty("projects", { id: `eq.${projectId}` });
  await assertEmpty("project_members", { project_id: `eq.${projectId}` });

  // A native file fixture creates provenance without a cascading foreign key.
  // The completed deletion job also persists until its owner is deleted.
  for (const [table, filters, verification] of [
    [
      "project_storage_source_provenance",
      { project_id: `eq.${projectId}`, owner_id: `eq.${ownerId}` },
      { project_id: `eq.${projectId}` },
    ],
    [
      "project_deletion_jobs",
      { project_id: `eq.${projectId}`, owner_id: `eq.${ownerId}`, status: "eq.completed" },
      { project_id: `eq.${projectId}` },
    ],
  ]) {
    const deleted = await call(`${supabaseUrl}/rest/v1/${table}?${new URLSearchParams(filters)}`, {
      method: "DELETE",
    });
    if (!deleted.response.ok) throw new Error("project_fixture_cleanup_unverified");
    await assertEmpty(table, verification);
  }
}

async function executeMatrix({
  matrix,
  supabaseUrl,
  serviceKey,
  publishableKey,
  fetchImpl = fetch,
}) {
  const marker = crypto.randomUUID();
  const password = `${crypto.randomUUID()}Aa1!`;
  const users = [];
  const createdRows = [];
  const cascadeRows = [];
  const cleanedUserIds = new Set();
  const adminHeaders = dataHeaders(serviceKey, serviceKey);
  const context = { MARKER: marker };
  const call = (url, init) => request(url, init, fetchImpl);
  let result;
  let executionFailure = null;
  const cleanupFailures = [];
  let cleanedFixtureRows = 0;
  let cleanedUsers = 0;

  try {
    for (const label of ["A", "B"]) {
      const email = `rls-${marker}-${label.toLowerCase()}@example.invalid`;
      const created = await call(`${supabaseUrl}/auth/v1/admin/users`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          email,
          password,
          email_confirm: true,
          app_metadata: { kova_rls_rehearsal: marker },
        }),
      });
      if (!created.response.ok || !created.data?.id)
        throw new Error(`rls_user_create_failed:${label}`);
      // Record the account before sign-in so a failed token exchange still
      // deletes and verifies removal of the newly created user.
      const user = { id: created.data.id, email, token: null };
      users.push(user);
      const signedIn = await call(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: dataHeaders(publishableKey),
        body: JSON.stringify({ email, password }),
      });
      if (!signedIn.response.ok || !signedIn.data?.access_token)
        throw new Error(`rls_user_signin_failed:${label}`);
      user.token = signedIn.data.access_token;
      const verified = await call(`${supabaseUrl}/auth/v1/user`, {
        method: "GET",
        headers: dataHeaders(publishableKey, user.token),
      });
      if (
        !verified.response.ok ||
        verified.data?.id !== user.id ||
        verified.data?.role !== "authenticated" ||
        verified.data?.aud !== "authenticated"
      )
        throw new Error(`rls_user_identity_failed:${label}`);
      context[`USER_${label}`] = user.id;
      context[`EMAIL_${label}`] = user.email;
    }

    const headersA = dataHeaders(publishableKey, users[0].token);
    const headersB = dataHeaders(publishableKey, users[1].token);
    const anonymousHeaders = dataHeaders(publishableKey);

    for (const entry of matrix.protectedTables) {
      const fixtureDefinition = entry.fixture;
      const row = substitute(structuredClone(fixtureDefinition.row), context);
      const inserted = await call(`${supabaseUrl}/rest/v1/${entry.table}`, {
        method: "POST",
        // Preferences are written through their existing owner policy. The
        // server needs read access, not extra DML privileges to seed a test.
        headers: fixtureDefinition.seedAuthority === "owner" ? headersA : adminHeaders,
        body: JSON.stringify(row),
      });
      if (
        !inserted.response.ok ||
        !Array.isArray(inserted.data) ||
        !inserted.data[0] ||
        inserted.data[0][fixtureDefinition.idColumn] === undefined ||
        (fixtureDefinition.seedAuthority === "owner" &&
          inserted.data[0][fixtureDefinition.idColumn] !== context.USER_A)
      ) {
        // Keep the protocol evidence needed to diagnose a real database failure
        // without printing response messages, details, hints, rows, or tokens.
        const status = inserted.response.status;
        const rawCode = inserted.data?.code;
        const code =
          typeof rawCode === "string" && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/u.test(rawCode)
            ? rawCode
            : "unavailable";
        throw new Error(`rls_fixture_insert_failed:${entry.table}:status_${status}:code_${code}`);
      }

      const insertedRow = inserted.data[0];
      const fixture = {
        idColumn: fixtureDefinition.idColumn,
        id: insertedRow[fixtureDefinition.idColumn],
        updatePatch: substitute(structuredClone(fixtureDefinition.updatePatch), context),
      };
      createdRows.push({ entry, fixture });
      for (const [binding, column] of Object.entries(fixtureDefinition.bindings ?? {})) {
        if (insertedRow[column] === undefined)
          throw new Error(`rls_fixture_binding_column_missing:${entry.table}:${column}`);
        context[binding] = insertedRow[column];
      }

      const ownerRead = await selectFixture(supabaseUrl, entry, fixture, headersA, fetchImpl);
      if (!ownerRead.response.ok || !Array.isArray(ownerRead.data) || ownerRead.data.length !== 1)
        throw new Error(`rls_owner_read_failed:${entry.table}`);

      assertDenied(
        await selectFixture(supabaseUrl, entry, fixture, anonymousHeaders, fetchImpl),
        `rls_anonymous_read_allowed:${entry.table}`,
      );
      assertDenied(
        await selectFixture(supabaseUrl, entry, fixture, headersB, fetchImpl),
        `rls_cross_user_read_allowed:${entry.table}`,
        AUTHENTICATED_DENIED_STATUSES,
      );

      const filter = `${encodeURIComponent(fixture.idColumn)}=eq.${encodeURIComponent(String(fixture.id))}`;
      assertDenied(
        await call(`${supabaseUrl}/rest/v1/${entry.table}?${filter}`, {
          method: "PATCH",
          headers: headersB,
          body: JSON.stringify(fixture.updatePatch),
        }),
        `rls_cross_user_update_allowed:${entry.table}`,
        AUTHENTICATED_DENIED_STATUSES,
      );
      await assertFixtureStillExists(supabaseUrl, entry, fixture, adminHeaders, fetchImpl);

      assertDenied(
        await call(`${supabaseUrl}/rest/v1/${entry.table}?${filter}`, {
          method: "DELETE",
          headers: headersB,
        }),
        `rls_cross_user_delete_allowed:${entry.table}`,
        AUTHENTICATED_DENIED_STATUSES,
      );
      await assertFixtureStillExists(supabaseUrl, entry, fixture, adminHeaders, fetchImpl);
    }

    result = {
      users: users.length,
      tables: matrix.protectedTables.length,
      anonymousReadDenied: matrix.protectedTables.length,
      crossUserReadDenied: matrix.protectedTables.length,
      crossUserUpdateDenied: matrix.protectedTables.length,
      crossUserDeleteDenied: matrix.protectedTables.length,
      serviceRoleVerified: matrix.protectedTables.length,
      result: "PASS",
    };
  } catch (error) {
    executionFailure = error;
  } finally {
    for (const { entry, fixture } of createdRows.reverse()) {
      try {
        if (entry.fixture.cleanup === "auth-user-cascade") {
          // The preferences FK owns this deletion lifecycle. Count no cleanup
          // until the Auth user is gone and a privileged read proves absence.
          cascadeRows.push({ entry, fixture });
          continue;
        }
        if (entry.table === "projects") {
          await cleanupProjectFixture({
            supabaseUrl,
            fixture,
            ownerId: context.USER_A,
            adminHeaders,
            fetchImpl,
          });
          cleanedFixtureRows++;
          continue;
        }
        const deleted = await call(
          `${supabaseUrl}/rest/v1/${entry.table}?${encodeURIComponent(fixture.idColumn)}=eq.${encodeURIComponent(String(fixture.id))}`,
          { method: "DELETE", headers: adminHeaders },
        );
        const remaining = await selectFixture(supabaseUrl, entry, fixture, adminHeaders, fetchImpl);
        if (
          !deleted.response.ok ||
          !remaining.response.ok ||
          !Array.isArray(remaining.data) ||
          remaining.data.length !== 0
        )
          throw new Error("fixture_cleanup_unverified");
        cleanedFixtureRows++;
      } catch {
        cleanupFailures.push(`fixture:${entry.table}`);
      }
    }
    for (const user of users.reverse()) {
      try {
        const deleted = await call(`${supabaseUrl}/auth/v1/admin/users/${user.id}`, {
          method: "DELETE",
          headers: adminHeaders,
        });
        const remaining = await call(`${supabaseUrl}/auth/v1/admin/users/${user.id}`, {
          method: "GET",
          headers: adminHeaders,
        });
        if (!deleted.response.ok || remaining.response.status !== 404)
          throw new Error("user_cleanup_unverified");
        cleanedUsers++;
        cleanedUserIds.add(user.id);
      } catch {
        cleanupFailures.push("user");
      }
    }
    for (const { entry, fixture } of cascadeRows) {
      try {
        if (!cleanedUserIds.has(String(fixture.id)))
          throw new Error("cascade_owner_cleanup_unverified");
        const remaining = await selectFixture(supabaseUrl, entry, fixture, adminHeaders, fetchImpl);
        if (!remaining.response.ok || !Array.isArray(remaining.data) || remaining.data.length !== 0)
          throw new Error("cascade_fixture_cleanup_unverified");
        cleanedFixtureRows++;
      } catch {
        cleanupFailures.push(`fixture:${entry.table}`);
      }
    }
  }
  if (cleanupFailures.length) {
    const cleanupFailure = new Error(`rls_cleanup_failed:${cleanupFailures.join(",")}`);
    if (executionFailure)
      throw new AggregateError(
        [executionFailure, cleanupFailure],
        "rls_execution_and_cleanup_failed",
      );
    throw cleanupFailure;
  }
  if (executionFailure) throw executionFailure;
  return { ...result, cleanedFixtureRows, cleanedUsers };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const execute = process.argv.includes("--execute");
  const matrixPath = resolve(process.env.KOVA_RLS_MATRIX ?? DEFAULT_MATRIX_PATH);
  const contractPath = resolve(process.env.KOVA_DATABASE_CONTRACT ?? "database-contract.json");
  if (!existsSync(matrixPath) || !existsSync(contractPath))
    throw new Error("rls_rehearsal_inputs_missing");
  const matrix = JSON.parse(readFileSync(matrixPath, "utf8"));
  const contract = JSON.parse(readFileSync(contractPath, "utf8"));
  const inventory = validateRlsMatrix(matrix, contract);
  if (!execute) {
    console.log(
      `RLS_TWO_USER_DRY_RUN=${JSON.stringify({ ...inventory, executionReady: inventory.fixtureCount === inventory.protectedTableCount })}`,
    );
    process.exit(0);
  }

  const supabaseUrl = process.env.SUPABASE_URL ?? "";
  const expectedRef = process.env.SUPABASE_PROJECT_REF ?? "";
  const productionRef = process.env.KOVA_PRODUCTION_SUPABASE_PROJECT_REF ?? "";
  assertSafeRlsTarget({ supabaseUrl, expectedRef, productionRef, execute });
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const publishableKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? "";
  if (!serviceKey || !publishableKey) throw new Error("rls_rehearsal_credentials_missing");
  const result = await executeMatrix({ matrix, supabaseUrl, serviceKey, publishableKey });
  console.log(`RLS_TWO_USER_RESULT=${JSON.stringify(result)}`);
}
