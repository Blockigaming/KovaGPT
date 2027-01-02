import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
const committed = JSON.parse(readFileSync("release-rls-matrix.json", "utf8"));
const matrix = {
  schemaVersion: 2,
  protectedTables: [committed.protectedTables.find((entry) => entry.table === "user_preferences")],
};

function localApi({
  softDelete = false,
  userDeleteFails = false,
  cascadeSurvives = false,
  cascadeReadFails = false,
  cascadeReadMalformed = false,
  incorrectInsertIdentity = false,
} = {}) {
  const calls = [];
  const users = new Set();
  let createdUsers = 0;
  let row = null;
  let ownerDeletionVerified = false;
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const authorization = init.headers.Authorization;
    const authority =
      authorization === `Bearer ${status.SERVICE_ROLE_KEY}`
        ? "service"
        : authorization === "Bearer token-1"
          ? "A"
          : authorization === "Bearer token-2"
            ? "B"
            : "anonymous";
    calls.push({ path: url.pathname, method, authority });
    assert.equal(url.origin, status.API_URL);
    assert.equal(init.redirect, "error");
    if (url.pathname === "/auth/v1/admin/users" && method === "POST") {
      assert.equal(authority, "service");
      const id = userIds[createdUsers++];
      users.add(id);
      return Response.json({ id });
    }
    if (url.pathname === "/auth/v1/token" && method === "POST")
      return Response.json({ access_token: `token-${createdUsers}` });
    if (url.pathname === "/auth/v1/user" && method === "GET") {
      assert.ok(["A", "B"].includes(authority));
      return Response.json({
        id: userIds[authority === "A" ? 0 : 1],
        role: "authenticated",
        aud: "authenticated",
      });
    }
    if (url.pathname.startsWith("/auth/v1/admin/users/")) {
      assert.equal(authority, "service");
      const id = url.pathname.split("/").at(-1);
      if (method === "DELETE") {
        if (id === userIds[0] && userDeleteFails) return Response.json({}, { status: 500 });
        if (id !== userIds[0] || !softDelete) {
          users.delete(id);
          if (id === userIds[0] && !cascadeSurvives) row = null;
        }
        return Response.json({});
      }
      assert.equal(method, "GET");
      if (id === userIds[0] && !users.has(id)) ownerDeletionVerified = true;
      return Response.json(users.has(id) ? { id } : {}, { status: users.has(id) ? 200 : 404 });
    }
    assert.equal(url.pathname, "/rest/v1/user_preferences");
    if (method === "POST") {
      assert.equal(authority, "A");
      assert.equal(init.headers.apikey, status.ANON_KEY);
      row = JSON.parse(init.body);
      assert.equal(row.user_id, userIds[0]);
      assert.match(row.settings.rlsMarker, /^[a-f0-9-]{36}$/u);
      return Response.json(
        [{ ...row, ...(incorrectInsertIdentity ? { user_id: userIds[1] } : {}) }],
        { status: 201 },
      );
    }
    assert.equal(url.searchParams.get("user_id"), `eq.${userIds[0]}`);
    if (["PATCH", "DELETE"].includes(method)) {
      assert.equal(authority, "B", "service-role preference writes are never allowed");
      return Response.json([]);
    }
    assert.equal(method, "GET");
    if (authority === "service" && !users.has(userIds[0])) {
      assert.equal(ownerDeletionVerified, true, "verify Auth deletion before cascade absence");
      if (cascadeReadFails) return Response.json({}, { status: 403 });
      if (cascadeReadMalformed) return Response.json({});
    }
    return Response.json(["service", "A"].includes(authority) && row ? [row] : []);
  };
  return { fetchImpl, calls, users };
}

function execute(mock, selectedMatrix = matrix) {
  return executeLocalRlsMatrix({
    matrix: selectedMatrix,
    databaseContract: { tables: selectedMatrix.protectedTables.map((entry) => entry.table) },
    status,
    fetchImpl: mock.fetchImpl,
  });
}

test("preferences use owner setup and verified Auth cascade without service-role writes", async () => {
  const mock = localApi();
  const report = await execute(mock);
  assert.equal(report.result, "PASS");
  assert.equal(report.cleanedFixtureRows, 1);
  assert.equal(report.cleanedUsers, 2);
  assert.equal(mock.users.size, 0);
  for (const check of [
    "tables",
    "anonymousReadDenied",
    "crossUserReadDenied",
    "crossUserUpdateDenied",
    "crossUserDeleteDenied",
    "serviceRoleVerified",
  ])
    assert.equal(report[check], 1);
  const preferenceCalls = mock.calls.filter((call) => call.path === "/rest/v1/user_preferences");
  assert.deepEqual(
    preferenceCalls.filter((call) => call.authority === "B").map((call) => call.method),
    ["GET", "PATCH", "DELETE"],
  );
  assert.ok(preferenceCalls.some((call) => call.authority === "anonymous"));
  assert.equal(
    preferenceCalls
      .filter((call) => call.authority === "service")
      .every((call) => call.method === "GET"),
    true,
  );
  assert.deepEqual(mock.calls.at(-1), {
    path: "/rest/v1/user_preferences",
    method: "GET",
    authority: "service",
  });
});

test("failed Auth deletion, surviving preferences, and unavailable cascade proof all block PASS", async () => {
  for (const options of [
    { softDelete: true },
    { userDeleteFails: true },
    { cascadeSurvives: true },
    { cascadeReadFails: true },
    { cascadeReadMalformed: true },
  ]) {
    const mock = localApi(options);
    await assert.rejects(execute(mock), /rls_cleanup_failed:.*fixture:user_preferences/u);
    assert.equal(
      mock.calls.filter(
        (call) => call.path.startsWith("/auth/v1/admin/users/") && call.method === "DELETE",
      ).length,
      2,
    );
  }
});

test("an owner insertion must return the exact newly created A identity", async () => {
  const mock = localApi({ incorrectInsertIdentity: true });
  await assert.rejects(
    execute(mock),
    /rls_fixture_insert_failed:user_preferences:status_201:code_unavailable/u,
  );
  assert.equal(mock.users.size, 0);
});

test("owner-seeded cascade fixtures cannot select another identity, table, or cleanup mode", async () => {
  for (const mutate of [
    (entry) => {
      entry.fixture.row.user_id = "$USER_B";
    },
    (entry) => {
      entry.fixture.idColumn = "id";
    },
    (entry) => {
      entry.table = "writing_documents";
    },
    (entry) => {
      entry.fixture.seedAuthority = "service";
    },
    (entry) => {
      entry.fixture.cleanup = "direct";
    },
    (entry) => {
      entry.fixture.seedAuthority = "unrecognized";
    },
  ]) {
    const selected = structuredClone(matrix);
    mutate(selected.protectedTables[0]);
    const mock = localApi();
    await assert.rejects(
      execute(mock, selected),
      /rls_matrix_(?:owner_fixture|fixture_authority)_invalid/u,
    );
    assert.deepEqual(mock.calls, []);
  }
});
