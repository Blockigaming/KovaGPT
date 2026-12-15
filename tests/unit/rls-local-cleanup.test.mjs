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
} = {}) {
  const calls = [];
  const users = new Map();
  let row = null;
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
    if (url.pathname === "/rest/v1/projects") {
      if (method === "POST") {
        assert.equal(admin, true);
        row = JSON.parse(init.body);
        return Response.json([row]);
      }
      assert.equal(url.searchParams.get("id"), `eq.${projectId}`);
      if (crossUserUnauthorized && init.headers.Authorization === "Bearer token-2")
        return Response.json({}, { status: 401 });
      if (method === "DELETE" && admin) {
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

function execute(mock, targetStatus = status) {
  return executeLocalRlsMatrix({
    matrix,
    databaseContract: { tables: ["projects"] },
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
