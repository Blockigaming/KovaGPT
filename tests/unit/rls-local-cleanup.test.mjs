import assert from "node:assert/strict";
import test from "node:test";
import { executeLocalRlsMatrix } from "../../scripts/release/rls-two-user.mjs";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const key = (role) =>
  `${encode({ alg: "HS256" })}.${encode({ role, iss: "supabase-demo" })}.test-signature`;
const status = {
  API_URL: "http://127.0.0.1:54321",
  ANON_KEY: key("anon"),
  SERVICE_ROLE_KEY: key("service_role"),
};
const userIds = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const projectId = "33333333-3333-4333-8333-333333333333";
const matrix = {
  schemaVersion: 2,
  protectedTables: [
    {
      table: "projects",
      accessModel: "project_membership",
      operations: ["select", "update", "delete"],
      fixture: {
        idColumn: "id",
        row: { id: projectId, owner_id: "$USER_A", name: "Local RLS fixture" },
        updatePatch: { name: "Unrelated mutation" },
      },
    },
  ],
};

function localApi({
  fixtureDeleteFails = false,
  fixtureSurvives = false,
  userSurvives = false,
  signInFails = false,
  cleanupThrows = false,
  identityMismatch = false,
  crossUserUnauthorized = false,
  claimFails = false,
  metadataRemains = false,
  storageRemains = false,
  storageListingFails = false,
  membershipRemains = false,
  provenanceRemains = false,
  deletionJobRemains = false,
  genericFixture = false,
  fixtureInsertResponse = null,
} = {}) {
  const calls = [];
  const users = new Map();
  let row = null;
  let deletionScope = null;
  let job = false;
  let createdUsers = 0;
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    calls.push({ path: url.pathname, method });
    assert.equal(url.origin, status.API_URL);
    assert.equal(init.redirect, "error");
    const admin = init.headers.Authorization === `Bearer ${status.SERVICE_ROLE_KEY}`;
    if (url.pathname === "/auth/v1/admin/users" && method === "POST") {
      assert.equal(admin, true);
      const id = userIds[createdUsers++];
      const body = JSON.parse(init.body);
      users.set(id, body);
      return Response.json({ id });
    }
    if (url.pathname === "/auth/v1/token" && method === "POST") {
      if (signInFails && createdUsers === 2) return Response.json({}, { status: 400 });
      return Response.json({ access_token: `token-${createdUsers}` });
    }
    if (url.pathname === "/auth/v1/user" && method === "GET") {
      const owner = init.headers.Authorization === "Bearer token-1";
      return Response.json({
        id: identityMismatch && !owner ? userIds[0] : userIds[owner ? 0 : 1],
        role: "authenticated",
        aud: "authenticated",
      });
    }
    if (url.pathname.startsWith("/auth/v1/admin/users/")) {
      assert.equal(admin, true);
      const id = url.pathname.split("/").at(-1);
      if (method === "DELETE") {
        if (!userSurvives) users.delete(id);
        return Response.json({});
      }
      assert.equal(method, "GET");
      return Response.json(users.has(id) ? { id } : {}, { status: users.has(id) ? 200 : 404 });
    }
    if (url.pathname === "/rest/v1/rpc/claim_project_deletion") {
      assert.equal(admin, true);
      assert.equal(method, "POST");
      deletionScope = JSON.parse(init.body);
      assert.equal(deletionScope.p_user_id, userIds[0]);
      assert.equal(deletionScope.p_project_id, projectId);
      assert.match(deletionScope.p_attempt_id, /^[0-9a-f-]{36}$/u);
      job = true;
      return Response.json({ state: claimFails ? "busy" : "claimed", projectId });
    }
    if (url.pathname === "/rest/v1/project_files") {
      assert.equal(admin, true);
      assert.equal(method, "GET");
      assert.equal(url.searchParams.get("project_id"), `eq.${projectId}`);
      return Response.json(metadataRemains ? [{ id: "unremoved-child" }] : []);
    }
    if (url.pathname === "/storage/v1/object/list/project-files") {
      assert.equal(admin, true);
      assert.equal(method, "POST");
      assert.deepEqual(JSON.parse(init.body), {
        prefix: projectId,
        limit: 1,
        offset: 0,
        sortBy: { column: "name", order: "asc" },
      });
      if (storageListingFails) return Response.json({}, { status: 500 });
      return Response.json(storageRemains ? [{ name: "unexpected-object.txt" }] : []);
    }
    if (url.pathname === "/rest/v1/rpc/finalize_project_deletion") {
      assert.equal(admin, true);
      assert.equal(method, "POST");
      assert.deepEqual(JSON.parse(init.body), { ...deletionScope, p_retained_paths: [] });
      if (cleanupThrows) throw new Error("private network error must not prevent other cleanup");
      if (fixtureDeleteFails) return Response.json({}, { status: 500 });
      if (!fixtureSurvives) row = null;
      return Response.json({ deleted: true, completed: false });
    }
    if (url.pathname === "/rest/v1/project_members") {
      assert.equal(admin, true);
      assert.equal(method, "GET");
      assert.equal(url.searchParams.get("project_id"), `eq.${projectId}`);
      return Response.json(membershipRemains ? [{ user_id: userIds[0] }] : []);
    }
    if (
      ["/rest/v1/project_storage_source_provenance", "/rest/v1/project_deletion_jobs"].includes(
        url.pathname,
      )
    ) {
      assert.equal(admin, true);
      assert.equal(url.searchParams.get("project_id"), `eq.${projectId}`);
      if (method === "DELETE") {
        assert.equal(url.searchParams.get("owner_id"), `eq.${userIds[0]}`);
        if (url.pathname.endsWith("project_deletion_jobs")) {
          assert.equal(url.searchParams.get("status"), "eq.completed");
          if (!deletionJobRemains) job = false;
        }
        return Response.json([]);
      }
      assert.equal(method, "GET");
      const survives = url.pathname.endsWith("project_deletion_jobs") ? job : provenanceRemains;
      return Response.json(survives ? [{ project_id: projectId }] : []);
    }
    if (url.pathname === `/rest/v1/${genericFixture ? "writing_documents" : "projects"}`) {
      if (method === "POST") {
        assert.equal(admin, true);
        if (fixtureInsertResponse)
          return Response.json(fixtureInsertResponse.body, {
            status: fixtureInsertResponse.status,
          });
        row = JSON.parse(init.body);
        return Response.json([row]);
      }
      assert.equal(url.searchParams.get("id"), `eq.${projectId}`);
      if (crossUserUnauthorized && init.headers.Authorization === "Bearer token-2")
        return Response.json({}, { status: 401 });
      if (method === "DELETE" && admin) {
        if (!genericFixture)
          return Response.json({ message: "project_storage_cleanup_required" }, { status: 409 });
        if (cleanupThrows) throw new Error("private network error must not prevent other cleanup");
        if (fixtureDeleteFails) return Response.json({}, { status: 500 });
        const deleted = row;
        if (!fixtureSurvives) row = null;
        return Response.json(deleted ? [deleted] : []);
      }
      if (["DELETE", "PATCH"].includes(method)) return Response.json([]);
      assert.equal(method, "GET");
      const owner = init.headers.Authorization === "Bearer token-1";
      return Response.json((admin || owner) && row ? [row] : []);
    }
    throw new Error(`Unexpected local request ${method} ${url.pathname}`);
  };
  return { fetchImpl, calls, users };
}

function execute(mock, targetStatus = status, targetMatrix = matrix) {
  return executeLocalRlsMatrix({
    matrix: targetMatrix,
    databaseContract: { tables: targetMatrix.protectedTables.map((entry) => entry.table) },
    status: targetStatus,
    fetchImpl: mock.fetchImpl,
  });
}

test("local matrix proves every deletion by a subsequent privileged read", async () => {
  const mock = localApi();
  const report = await execute(mock);
  assert.equal(report.result, "PASS");
  assert.equal(report.cleanedFixtureRows, 1);
  assert.equal(report.cleanedUsers, 2);
  assert.equal(mock.users.size, 0);
  assert.equal(report.hostedProjectUsed, false);
  for (const id of userIds) {
    const index = mock.calls.findIndex(
      (call) => call.path.endsWith(id) && call.method === "DELETE",
    );
    assert.deepEqual(mock.calls[index + 1], { path: `/auth/v1/admin/users/${id}`, method: "GET" });
  }
});

test("project cleanup claims a fence, proves empty storage, and finalizes before checking side effects", async () => {
  const mock = localApi();
  await execute(mock);
  const cleanupStart = mock.calls.findIndex(
    (call) => call.path === "/rest/v1/rpc/claim_project_deletion",
  );
  assert.deepEqual(mock.calls.slice(cleanupStart, cleanupStart + 10), [
    { path: "/rest/v1/rpc/claim_project_deletion", method: "POST" },
    { path: "/rest/v1/project_files", method: "GET" },
    { path: "/storage/v1/object/list/project-files", method: "POST" },
    { path: "/rest/v1/rpc/finalize_project_deletion", method: "POST" },
    { path: "/rest/v1/projects", method: "GET" },
    { path: "/rest/v1/project_members", method: "GET" },
    { path: "/rest/v1/project_storage_source_provenance", method: "DELETE" },
    { path: "/rest/v1/project_storage_source_provenance", method: "GET" },
    { path: "/rest/v1/project_deletion_jobs", method: "DELETE" },
    { path: "/rest/v1/project_deletion_jobs", method: "GET" },
  ]);
  assert.equal(
    mock.calls
      .slice(cleanupStart)
      .some((call) => call.path === "/rest/v1/projects" && call.method === "DELETE"),
    false,
  );
});

test("unclaimed projects or nonempty/unreadable storage cannot reach metadata finalization", async () => {
  for (const options of [
    { claimFails: true },
    { metadataRemains: true },
    { storageRemains: true },
    { storageListingFails: true },
  ]) {
    const mock = localApi(options);
    await assert.rejects(execute(mock), /rls_cleanup_failed:fixture:projects/u);
    assert.equal(
      mock.calls.some((call) => call.path.endsWith("finalize_project_deletion")),
      false,
    );
    assert.equal(mock.users.size, 0);
  }
});

test("project membership, provenance, and completed-job cleanup must all be verified", async () => {
  for (const options of [
    { membershipRemains: true },
    { provenanceRemains: true },
    { deletionJobRemains: true },
  ]) {
    const mock = localApi(options);
    await assert.rejects(execute(mock), /rls_cleanup_failed:fixture:projects/u);
    assert.equal(mock.users.size, 0);
  }
});

test("a failed or ineffective fixture cleanup blocks PASS and still cleans every user", async () => {
  for (const options of [
    { fixtureDeleteFails: true },
    { fixtureSurvives: true },
    { cleanupThrows: true },
  ]) {
    const mock = localApi(options);
    await assert.rejects(execute(mock), /rls_cleanup_failed:fixture:projects/u);
    assert.equal(mock.users.size, 0);
    assert.equal(
      mock.calls.filter(
        (call) => call.path.startsWith("/auth/v1/admin/users/") && call.method === "DELETE",
      ).length,
      2,
    );
  }
});

test("ordinary fixture DELETE failures and surviving rows still block PASS", async () => {
  const genericMatrix = structuredClone(matrix);
  genericMatrix.protectedTables[0].table = "writing_documents";
  genericMatrix.protectedTables[0].accessModel = "direct_user";
  genericMatrix.protectedTables[0].fixture.row = {
    id: projectId,
    owner_id: "$USER_A",
    title: "Local RLS document",
    content: "Fixture content",
  };
  genericMatrix.protectedTables[0].fixture.updatePatch = { title: "Unrelated mutation" };
  for (const options of [
    { fixtureDeleteFails: true },
    { fixtureSurvives: true },
    { cleanupThrows: true },
  ]) {
    const mock = localApi({ ...options, genericFixture: true });
    await assert.rejects(
      execute(mock, status, genericMatrix),
      /rls_cleanup_failed:fixture:writing_documents/u,
    );
    assert.equal(mock.users.size, 0);
    assert.equal(
      mock.calls.some((call) => call.path.includes("/rpc/")),
      false,
    );
  }
});

test("a successful user DELETE is insufficient if Auth still returns that user", async () => {
  const mock = localApi({ userSurvives: true });
  await assert.rejects(execute(mock), /rls_cleanup_failed:user,user/u);
  assert.equal(
    mock.calls.filter(
      (call) => call.path.startsWith("/auth/v1/admin/users/") && call.method === "DELETE",
    ).length,
    2,
  );
});

test("an account created before a failed sign-in is still deleted and checked", async () => {
  const mock = localApi({ signInFails: true });
  await assert.rejects(execute(mock), /rls_user_signin_failed:B/u);
  assert.equal(mock.users.size, 0);
  assert.equal(
    mock.calls.filter(
      (call) => call.path.startsWith("/auth/v1/admin/users/") && call.method === "DELETE",
    ).length,
    2,
  );
  assert.equal(
    mock.calls.some((call) => call.path.startsWith("/rest/")),
    false,
  );
});

test("failed fixture inserts retain only protocol status and a bounded database error code", async () => {
  for (const [responseStatus, code] of [
    [400, "55000"],
    [409, "23505"],
    [406, "PGRST116"],
  ]) {
    const mock = localApi({
      fixtureInsertResponse: {
        status: responseStatus,
        body: {
          code,
          message: "REDACTION_SENTINEL_response_message",
          details: `Bearer ${status.SERVICE_ROLE_KEY}`,
          hint: "REDACTION_SENTINEL_upstream_hint",
        },
      },
    });
    await assert.rejects(execute(mock), (error) => {
      assert.equal(
        error.message,
        `rls_fixture_insert_failed:projects:status_${responseStatus}:code_${code}`,
      );
      assert.equal(error.cause, undefined);
      assert.doesNotMatch(error.stack, /REDACTION_SENTINEL|Bearer|test-signature/u);
      return true;
    });
    assert.equal(mock.users.size, 0);
    assert.equal(
      mock.calls.some((call) => call.path.includes("/rpc/")),
      false,
    );
    assert.equal(
      mock.calls.filter(
        (call) => call.path.startsWith("/auth/v1/admin/users/") && call.method === "DELETE",
      ).length,
      2,
    );
  }
});

test("untrusted codes and malformed successful insert responses never enter failure output", async () => {
  for (const fixtureInsertResponse of [
    { status: 400, body: { code: status.SERVICE_ROLE_KEY, message: "REDACTION_SENTINEL" } },
    { status: 400, body: { code: "23505\nREDACTION_SENTINEL", details: "REDACTION_SENTINEL" } },
    { status: 400, body: { code: { secret: "REDACTION_SENTINEL" } } },
    { status: 201, body: [] },
  ]) {
    const mock = localApi({ fixtureInsertResponse });
    await assert.rejects(execute(mock), (error) => {
      assert.equal(
        error.message,
        `rls_fixture_insert_failed:projects:status_${fixtureInsertResponse.status}:code_unavailable`,
      );
      assert.doesNotMatch(error.stack, /REDACTION_SENTINEL|test-signature/u);
      return true;
    });
    assert.equal(mock.users.size, 0);
  }
});

test("the secondary identity must authenticate as its created user before any fixture writes", async () => {
  const mock = localApi({ identityMismatch: true });
  await assert.rejects(execute(mock), /rls_user_identity_failed:B/u);
  assert.equal(mock.users.size, 0);
  assert.equal(
    mock.calls.some((call) => call.path.startsWith("/rest/")),
    false,
  );
});

test("an invalid cross-user session cannot masquerade as passing RLS isolation", async () => {
  const mock = localApi({ crossUserUnauthorized: true });
  await assert.rejects(
    execute(mock),
    /rls_cross_user_read_allowed:projects:unexpected_status_401/u,
  );
  assert.equal(mock.users.size, 0);
});

test("a hosted local-status URL is rejected before any request, including cleanup", async () => {
  const mock = localApi();
  await assert.rejects(
    execute(mock, { ...status, API_URL: "https://mfbycmbjygcfkrsuepxf.supabase.co" }),
    /local_loopback_target_required/u,
  );
  assert.deepEqual(mock.calls, []);
});
