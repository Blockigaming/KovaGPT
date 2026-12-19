import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { PRODUCTION_INTEGRATION_TARGET as target } from "../../scripts/release/production-integration-readonly.mjs";
import {
  productionIntegrationSetupPlan,
  provisionProductionIntegrationOnce,
} from "../../scripts/release/provision-production-integration-once.mjs";

const now = Date.parse("2026-12-15T04:00:00Z");
const sha = "a".repeat(40);
const ids = {
  A: "11111111-1111-4111-8111-111111111111",
  B: "22222222-2222-4222-8222-222222222222",
};
const projectIds = {
  A: "33333333-3333-4333-8333-333333333333",
  B: "44444444-4444-4444-8444-444444444444",
};
const administrator = "55555555-5555-4555-8555-555555555555";
const canary = "private-response-content-do-not-log";
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (label, changes = {}) =>
  `${encode({ alg: "ES256" })}.${encode({
    iss: `${target.supabaseOrigin}/auth/v1`,
    aud: "authenticated",
    role: "authenticated",
    sub: ids[label],
    session_id: projectIds[label],
    iat: now / 1000,
    exp: now / 1000 + 3600,
    ...changes,
  })}.test-signature`;
const serviceKey = `${encode({ alg: "HS256" })}.${encode({ role: "service_role", ref: target.projectRef })}.private-test-signature`;
const email = (label) => `kova-readonly-integration-${label.toLowerCase()}@example.invalid`;
const hash = (label) => `${label.toLowerCase().repeat(64)}`;
const environment = () => ({
  KOVA_PRODUCTION_INTEGRATION_BASE_URL: target.appOrigin,
  SUPABASE_URL: target.supabaseOrigin,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_public_key_12345678",
  SUPABASE_SERVICE_ROLE_KEY: serviceKey,
  KOVA_EXPECTED_SHA: sha,
  KOVA_ADMIN_USER_IDS: administrator,
  DATABASE_URL: "private-database-credential-must-never-reach-verifier",
});

function productionApi(overrides = {}) {
  const requests = [];
  const users = new Map();
  const projects = new Map();
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    const admin = init.headers.Authorization === `Bearer ${serviceKey}`;
    const label = ["A", "B"].find(
      (candidate) => init.headers.Authorization === `Bearer ${token(candidate)}`,
    );
    requests.push({ url, init, method, body, admin, label });
    assert.ok([target.appOrigin, target.supabaseOrigin].includes(url.origin));
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.ok(init.signal instanceof AbortSignal);
    const custom = await overrides.respond?.({
      url,
      init,
      method,
      body,
      admin,
      label,
      requests,
      users,
      projects,
    });
    if (custom) return custom;

    if (url.origin === target.appOrigin) {
      assert.equal(init.headers.apikey, undefined);
      assert.equal(admin, false);
      assert.equal(method, "GET");
      if (url.pathname === "/api/version") return Response.json({ sha });
      if (url.pathname === "/api/readyz") return Response.json({ status: "ready" });
      assert.ok(label);
      assert.equal(init.headers["X-Kova-Expected-Owner"], ids[label]);
      if (url.pathname === "/api/admin/developer-billing") {
        assert.equal(url.search, "?page=-1");
        return Response.json({ error: "forbidden" }, { status: 403 });
      }
      if (url.pathname === "/api/integrations/accounts") {
        assert.equal(url.search, "");
        return Response.json({ accounts: [], private: canary });
      }
    }
    assert.equal(init.headers.apikey, admin ? serviceKey : environment().SUPABASE_PUBLISHABLE_KEY);
    if (url.pathname === "/auth/v1/admin/users" && method === "GET") {
      assert.equal(admin, true);
      assert.equal(url.searchParams.get("page"), "1");
      assert.equal(url.searchParams.get("per_page"), "200");
      return Response.json({ users: [] }, { headers: { "x-total-count": "0" } });
    }
    if (url.pathname === "/auth/v1/admin/users" && method === "POST") {
      assert.equal(admin, true);
      const createdLabel = ["A", "B"].find((candidate) => body.id === ids[candidate]);
      assert.ok(createdLabel);
      assert.deepEqual(body, {
        id: ids[createdLabel],
        email: email(createdLabel),
        email_confirm: true,
        role: "authenticated",
        app_metadata: {
          kova_integration_scope: target.accountScope,
          kova_integration_label: createdLabel,
        },
      });
      assert.equal(users.has(body.id), false);
      const user = {
        ...body,
        role: "authenticated",
        aud: "authenticated",
        email_confirmed_at: new Date(now).toISOString(),
        private: canary,
      };
      users.set(user.id, user);
      return Response.json(user, { status: 201 });
    }
    if (url.pathname === "/auth/v1/admin/generate_link") {
      assert.equal(admin, true);
      assert.equal(method, "POST");
      const createdLabel = ["A", "B"].find((candidate) => body.email === email(candidate));
      assert.ok(createdLabel);
      assert.deepEqual(body, { type: "recovery", email: email(createdLabel) });
      assert.ok(users.has(ids[createdLabel]));
      return Response.json({
        ...users.get(ids[createdLabel]),
        verification_type: "recovery",
        hashed_token: hash(createdLabel),
        action_link: `https://private-action-link.invalid/${canary}`,
        email_otp: "private-otp",
      });
    }
    if (url.pathname === "/auth/v1/verify") {
      assert.equal(admin, false);
      assert.equal(method, "POST");
      assert.equal(init.headers.Authorization, undefined);
      const createdLabel = ["A", "B"].find((candidate) => body.token_hash === hash(candidate));
      assert.ok(createdLabel);
      assert.deepEqual(body, { token_hash: hash(createdLabel), type: "recovery" });
      return Response.json({
        access_token: token(createdLabel),
        refresh_token: `private-refresh-${createdLabel}`,
        user: users.get(ids[createdLabel]),
      });
    }
    if (url.pathname === "/auth/v1/user") {
      assert.equal(admin, false);
      assert.equal(method, "GET");
      assert.ok(label);
      return Response.json(users.get(ids[label]));
    }
    if (url.pathname === "/rest/v1/projects") {
      if (method === "POST") {
        assert.equal(admin, false);
        assert.ok(label);
        assert.equal(init.headers.Prefer, "return=representation");
        assert.deepEqual(body, {
          id: projectIds[label],
          owner_id: ids[label],
          name: `__kova_readonly_integration_${label}__`,
        });
        assert.equal(projects.has(body.id), false);
        projects.set(body.id, body);
        return Response.json([body], { status: 201 });
      }
      assert.equal(method, "GET");
      assert.equal(url.searchParams.get("select"), "id,owner_id,name");
      if (admin) {
        assert.equal(url.searchParams.get("limit"), "3");
        assert.equal(
          url.searchParams.get("or"),
          `(name.in.(__kova_readonly_integration_A__,__kova_readonly_integration_B__),id.in.(${projectIds.A},${projectIds.B}))`,
        );
        return Response.json([]);
      }
      assert.equal(url.searchParams.get("limit"), "2");
      const projectId = url.searchParams.get("id").replace(/^eq\./u, "");
      const project = projects.get(projectId);
      return Response.json(project && label && project.owner_id === ids[label] ? [project] : []);
    }
    throw new Error(`Unexpected request ${method} ${url.pathname}`);
  };
  return { fetchImpl, requests, users, projects };
}

async function run(mock, options = {}) {
  const allocated = [ids.A, projectIds.A, ids.B, projectIds.B];
  const receipts = [];
  const report = await provisionProductionIntegrationOnce({
    environment: environment(),
    fetchImpl: mock.fetchImpl,
    now: () => now,
    randomUUID: () => allocated.shift(),
    onReceipt: async (receipt) => receipts.push(receipt),
    ...options,
  });
  return { report, receipts };
}

function assertRedacted(receipts) {
  const serialized = JSON.stringify(receipts);
  for (const sensitive of [
    canary,
    serviceKey,
    environment().SUPABASE_PUBLISHABLE_KEY,
    environment().DATABASE_URL,
    administrator,
    ...["A", "B"].flatMap((label) => [
      email(label),
      hash(label),
      token(label),
      `private-refresh-${label}`,
    ]),
    "private-action-link",
    "private-otp",
  ])
    assert.equal(serialized.includes(sensitive), false, "Receipt contains a sensitive value");
}

test("one-time setup performs only eight bounded mutations and passes the actual read-only verifier", async () => {
  const mock = productionApi();
  const { report, receipts } = await run(mock);
  assert.equal(report.status, "passed");
  assert.equal(report.verification.status, "passed");
  assert.equal(report.verification.mutationRequests, 0);
  assert.equal(Object.keys(report.verification.checks).length, 14);
  assert.deepEqual(
    report.createdUsers,
    ["A", "B"].map((label) => ({ label, id: ids[label] })),
  );
  assert.deepEqual(
    report.createdProjects,
    ["A", "B"].map((label) => ({ label, id: projectIds[label] })),
  );
  assert.deepEqual(report.mutationRequests, {
    createUsers: 2,
    generateLinksWithoutDelivery: 2,
    verifySessions: 2,
    createOwnProjects: 2,
  });
  assert.deepEqual(
    mock.requests
      .filter((request) => request.method !== "GET")
      .map((request) => `${request.method} ${request.url.pathname}`),
    [
      "POST /auth/v1/admin/users",
      "POST /auth/v1/admin/users",
      "POST /auth/v1/admin/generate_link",
      "POST /auth/v1/verify",
      "POST /auth/v1/admin/generate_link",
      "POST /auth/v1/verify",
      "POST /rest/v1/projects",
      "POST /rest/v1/projects",
    ],
  );
  assert.equal(mock.users.size, 2);
  assert.equal(mock.projects.size, 2);
  assertRedacted([...receipts, report]);
  for (const receipt of receipts) {
    assert.ok(receipt.createdUsers.every((user) => mock.users.has(user.id)));
    assert.ok(receipt.createdProjects.every((project) => mock.projects.has(project.id)));
  }
});

test("wrong targets, missing live allowlist, privileged planned IDs, and invalid credentials make no network requests", async () => {
  for (const changes of [
    { SUPABASE_URL: "https://otherproject.supabase.co" },
    { KOVA_PRODUCTION_INTEGRATION_BASE_URL: "https://staging.kovagpt.com" },
    { KOVA_EXPECTED_SHA: "missing" },
    { KOVA_ADMIN_USER_IDS: undefined },
    { KOVA_ADMIN_USER_IDS: ids.A },
    { SUPABASE_SERVICE_ROLE_KEY: "missing" },
    {
      SUPABASE_SERVICE_ROLE_KEY: `${encode({ alg: "HS256" })}.${encode({ role: "anon", ref: target.projectRef })}.invalid`,
    },
    { SUPABASE_PUBLISHABLE_KEY: serviceKey },
  ]) {
    const mock = productionApi();
    const { report } = await run(mock, { environment: { ...environment(), ...changes } });
    assert.equal(report.status, "failed");
    assert.equal(mock.requests.length, 0);
    assertRedacted([report]);
  }
});

test("an explicitly observed empty live allowlist requires the exact administration-disabled response", async () => {
  const mock = productionApi({
    respond: ({ url }) =>
      url.pathname === "/api/admin/developer-billing"
        ? Response.json({ error: "diagnostics_unavailable" }, { status: 503 })
        : undefined,
  });
  const { report, receipts } = await run(mock, {
    environment: { ...environment(), KOVA_ADMIN_USER_IDS: "" },
  });
  assert.equal(report.status, "passed");
  assert.equal(report.administratorRestriction, "administration_disabled");
  assert.deepEqual(report.verification.administratorRestrictions, {
    A: "administration_disabled",
    B: "administration_disabled",
  });
  assert.deepEqual(report.mutationRequests, {
    createUsers: 2,
    generateLinksWithoutDelivery: 2,
    verifySessions: 2,
    createOwnProjects: 2,
  });
  assertRedacted([...receipts, report]);

  const missing = environment();
  delete missing.KOVA_ADMIN_USER_IDS;
  const blocked = productionApi();
  const missingResult = await run(blocked, { environment: missing });
  assert.equal(missingResult.report.failureCategory, "actual_live_admin_allowlist_required");
  assert.equal(blocked.requests.length, 0);
});

test("allowlist drift, generic503, authentication503, and administrator400 stop before Project inserts", async () => {
  for (const [allowlist, status, error] of [
    ["", 403, "forbidden"],
    [administrator, 503, "diagnostics_unavailable"],
    ["", 503, "Authentication is temporarily unavailable."],
    ["", 503, "billing_diagnostics_unavailable"],
    ["", 503, undefined],
    ["", 400, "invalid_page"],
  ]) {
    const mock = productionApi({
      respond: ({ url }) =>
        url.pathname === "/api/admin/developer-billing"
          ? Response.json(error ? { error } : {}, { status })
          : undefined,
    });
    const { report } = await run(mock, {
      environment: { ...environment(), KOVA_ADMIN_USER_IDS: allowlist },
    });
    assert.equal(report.failureCategory, "non_administrator_denial_required");
    assert.equal(
      mock.requests.some(
        (request) => request.url.pathname === "/rest/v1/projects" && request.method === "POST",
      ),
      false,
    );
    assertRedacted([report]);
  }
});

test("existing reserved identities, marker scope, or fixtures stop before any mutation", async () => {
  for (const conflict of ["email", "scope", "fixture"]) {
    const mock = productionApi({
      respond: ({ url, method }) => {
        if (url.pathname === "/auth/v1/admin/users" && method === "GET" && conflict !== "fixture")
          return Response.json(
            {
              users: [
                {
                  id: administrator,
                  email: conflict === "email" ? email("A") : "unrelated@example.invalid",
                  app_metadata:
                    conflict === "scope" ? { kova_integration_scope: target.accountScope } : {},
                },
              ],
            },
            { headers: { "x-total-count": "1" } },
          );
        if (url.pathname === "/rest/v1/projects" && method === "GET" && conflict === "fixture")
          return Response.json([{ id: administrator, name: "existing fixture" }]);
      },
    });
    const { report } = await run(mock);
    assert.equal(report.status, "failed");
    assert.ok(mock.requests.every((request) => request.method === "GET"));
    assert.deepEqual(report.createdUsers, []);
    assert.deepEqual(report.createdProjects, []);
  }
});

test("incomplete, unbounded, or unauthenticated absence checks cannot create users", async () => {
  for (const response of [
    () => Response.json({ users: [] }),
    () => Response.json({ users: [] }, { headers: { "x-total-count": "1" } }),
    () => Response.json({ users: [] }, { headers: { "x-total-count": "4001" } }),
    () => Response.json({ error: canary }, { status: 403 }),
  ]) {
    const mock = productionApi({
      respond: ({ url }) => (url.pathname === "/auth/v1/admin/users" ? response() : undefined),
    });
    const { report } = await run(mock);
    assert.equal(report.status, "failed");
    assert.ok(mock.requests.every((request) => request.method === "GET"));
    assertRedacted([report]);
  }
});

test("a second-page conflict is detected before creating either account", async () => {
  const pageOneUsers = Array.from({ length: 200 }, (_, index) => ({
    id: `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`,
    app_metadata: {},
  }));
  const mock = productionApi({
    respond: ({ url, method }) => {
      if (url.pathname === "/auth/v1/admin/users" && method === "GET")
        return Response.json(
          {
            users:
              url.searchParams.get("page") === "1"
                ? pageOneUsers
                : [{ id: administrator, email: email("B") }],
          },
          { headers: { "x-total-count": "201" } },
        );
    },
  });
  const { report } = await run(mock);
  assert.equal(report.failureCategory, "dedicated_identities_already_exist");
  assert.equal(
    mock.requests.filter((request) => request.url.pathname === "/auth/v1/admin/users").length,
    2,
  );
  assert.ok(mock.requests.every((request) => request.method === "GET"));
});

test("an uncertain create outcome preserves only confirmed IDs and is never retried or deleted", async () => {
  const mock = productionApi({
    respond: ({ url, method, body }) => {
      if (url.pathname === "/auth/v1/admin/users" && method === "POST" && body.id === ids.B)
        throw new Error(`${canary} ${serviceKey} ${token("A")}`);
    },
  });
  const { report, receipts } = await run(mock);
  assert.equal(report.status, "failed");
  assert.equal(report.phase, "create-user-B");
  assert.deepEqual(report.createdUsers, [{ label: "A", id: ids.A }]);
  assert.deepEqual(report.createdProjects, []);
  assert.equal(mock.requests.filter((request) => request.method === "POST").length, 2);
  assert.ok(mock.requests.every((request) => ["GET", "POST"].includes(request.method)));
  assertRedacted([...receipts, report]);
  assert.equal(JSON.stringify(report).includes(ids.B), false);
});

test("a disappeared new user cannot trigger implicit signup, a session retry, or compensating writes", async () => {
  const mock = productionApi({
    respond: ({ url, body, users }) => {
      if (url.pathname === "/auth/v1/admin/generate_link") {
        assert.deepEqual(body, { type: "recovery", email: email("A") });
        users.delete(ids.A);
        return Response.json({ code: "user_not_found", message: canary }, { status: 404 });
      }
    },
  });
  const { report, receipts } = await run(mock);
  assert.equal(report.failureCategory, "session_link_generation_failed");
  assert.equal(report.phase, "generate-link-A");
  assert.equal(report.createdUsers.length, 2);
  assert.deepEqual(report.createdProjects, []);
  assert.deepEqual(
    mock.requests
      .filter((request) => request.method !== "GET")
      .map((request) => `${request.method} ${request.url.pathname}`),
    ["POST /auth/v1/admin/users", "POST /auth/v1/admin/users", "POST /auth/v1/admin/generate_link"],
  );
  assertRedacted([...receipts, report]);
});

test("long-lived sessions and actual administrator authorization stop before project creation", async () => {
  for (const mode of ["long-token", "administrator", "mfa-required"]) {
    const mock = productionApi({
      respond: ({ url, body, users }) => {
        if (mode === "long-token" && url.pathname === "/auth/v1/verify") {
          const label = body.token_hash === hash("A") ? "A" : "B";
          return Response.json({
            access_token: token(label, { exp: now / 1000 + 86400 }),
            user: users.get(ids[label]),
          });
        }
        if (url.pathname === "/api/admin/developer-billing")
          return Response.json(
            { error: mode === "administrator" ? "invalid_page" : "mfa_required" },
            { status: mode === "administrator" ? 400 : 403 },
          );
      },
    });
    const { report } = await run(mock);
    assert.equal(report.status, "failed");
    assert.equal(report.createdUsers.length, 2);
    assert.equal(
      mock.requests.some(
        (request) => request.url.pathname === "/rest/v1/projects" && request.method === "POST",
      ),
      false,
    );
    assertRedacted([report]);
  }
});

test("a project failure preserves the successful own-row receipt without rollback or retry", async () => {
  const mock = productionApi({
    respond: ({ url, method, body }) => {
      if (url.pathname === "/rest/v1/projects" && method === "POST" && body.owner_id === ids.B)
        return Response.json({ error: canary }, { status: 403 });
    },
  });
  const { report, receipts } = await run(mock);
  assert.equal(report.failureCategory, "own_project_creation_failed");
  assert.deepEqual(report.createdProjects, [{ label: "A", id: projectIds.A }]);
  assert.equal(mock.requests.filter((request) => request.method === "POST").length, 8);
  assert.equal(mock.users.size, 2);
  assert.equal(mock.projects.size, 1);
  assertRedacted([...receipts, report]);
});

test("missing or failed receipt persistence blocks further mutation", async () => {
  for (const onReceipt of [
    undefined,
    async () => {
      throw new Error(canary);
    },
  ]) {
    const mock = productionApi();
    const { report } = await run(mock, { onReceipt });
    assert.equal(report.status, "failed");
    assert.equal(mock.requests.length, 0);
    assertRedacted([report]);
  }
  const blockedBeforeCreation = productionApi();
  const blocked = await run(blockedBeforeCreation, {
    onReceipt: async (receipt) => {
      if (receipt.phase === "create-user-A") throw new Error(canary);
    },
  });
  assert.equal(blocked.report.failureCategory, "receipt_write_failed");
  assert.equal(blocked.report.mutationRequests.createUsers, 0);
  assert.ok(blockedBeforeCreation.requests.every((request) => request.method === "GET"));
  const mock = productionApi();
  const { report } = await run(mock, {
    onReceipt: async (receipt) => {
      if (receipt.createdUsers.length === 1) throw new Error(canary);
    },
  });
  assert.equal(report.failureCategory, "receipt_write_failed");
  assert.deepEqual(report.createdUsers, [{ label: "A", id: ids.A }]);
  assert.equal(mock.requests.filter((request) => request.method === "POST").length, 1);
});

test("dry run has no credentials, network, or file effects; an existing receipt cannot be overwritten", async () => {
  assert.equal(productionIntegrationSetupPlan().status, "not-run");
  const directory = await mkdtemp(join(tmpdir(), "kova-integration-setup-"));
  const script = resolve("scripts/release/provision-production-integration-once.mjs");
  try {
    const dry = spawnSync(process.execPath, [script, "--dry-run"], {
      cwd: directory,
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    });
    assert.equal(dry.status, 0);
    assert.equal(JSON.parse(dry.stdout).networkRequests, 0);
    assert.deepEqual(await readdir(directory), []);
    await mkdir(join(directory, "artifacts/release"), { recursive: true });
    const receipt = join(directory, "artifacts/release/production-integration-setup.jsonl");
    await writeFile(receipt, "existing-receipt\n");
    const execute = spawnSync(process.execPath, [script, "--execute"], {
      cwd: directory,
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    });
    assert.equal(execute.status, 1);
    assert.match(execute.stderr, /exclusive writable receipt/u);
    assert.equal(await readFile(receipt, "utf8"), "existing-receipt\n");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
