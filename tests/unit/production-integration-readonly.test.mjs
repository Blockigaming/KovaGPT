import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  PRODUCTION_INTEGRATION_TARGET as target,
  administratorDenialMode,
  productionIntegrationConfiguration,
  runProductionIntegration,
} from "../../scripts/release/production-integration-readonly.mjs";

const now = Date.parse("2026-12-15T04:00:00Z");
const sha = "a".repeat(40);
const ids = {
  A: "11111111-1111-4111-8111-111111111111",
  B: "22222222-2222-4222-8222-222222222222",
};
const projects = {
  A: "33333333-3333-4333-8333-333333333333",
  B: "44444444-4444-4444-8444-444444444444",
};
const canary = "private-content-must-not-appear-in-evidence";
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (label, changes = {}) =>
  `${encode({ alg: "ES256" })}.${encode({
    iss: `${target.supabaseOrigin}/auth/v1`,
    aud: "authenticated",
    role: "authenticated",
    sub: ids[label],
    session_id: projects[label],
    iat: now / 1000,
    exp: now / 1000 + 3600,
    ...changes,
  })}.test-signature`;
function environment() {
  return {
    KOVA_PRODUCTION_INTEGRATION_BASE_URL: target.appOrigin,
    SUPABASE_URL: target.supabaseOrigin,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_public_key_12345678",
    KOVA_EXPECTED_SHA: sha,
    ...Object.fromEntries(
      ["A", "B"].flatMap((label) => [
        [`KOVA_INTEGRATION_USER_${label}_ID`, ids[label]],
        [`KOVA_INTEGRATION_USER_${label}_PROJECT_ID`, projects[label]],
        [`KOVA_INTEGRATION_USER_${label}_ACCESS_TOKEN`, token(label)],
      ]),
    ),
  };
}

function mockProduction(overrides = {}) {
  const requests = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    requests.push({ url, init });
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.body, undefined);
    assert.ok([target.appOrigin, target.supabaseOrigin].includes(url.origin));
    assert.ok(init.signal instanceof AbortSignal);
    const authorization = init.headers.Authorization;
    const label = ["A", "B"].find((candidate) => authorization === `Bearer ${token(candidate)}`);
    const custom = await overrides.respond?.({ url, init, label });
    if (custom) return custom;
    if (url.origin === target.appOrigin) {
      assert.equal(init.headers.apikey, undefined);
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
        return Response.json({ accounts: [], configuredProviders: [], private: canary });
      }
    } else {
      assert.equal(init.headers.apikey, environment().SUPABASE_PUBLISHABLE_KEY);
      if (url.pathname === "/auth/v1/user") {
        assert.ok(label);
        return Response.json({
          id: ids[label],
          role: "authenticated",
          aud: "authenticated",
          email_confirmed_at: "2026-12-14T00:00:00Z",
          email: canary,
          app_metadata: { kova_integration_scope: target.accountScope },
        });
      }
      if (url.pathname === "/rest/v1/projects") {
        assert.equal(url.searchParams.get("select"), "id,owner_id,name");
        assert.equal(url.searchParams.get("limit"), "2");
        const owner = ["A", "B"].find(
          (candidate) => url.searchParams.get("id") === `eq.${projects[candidate]}`,
        );
        assert.ok(owner);
        return Response.json(
          label === owner
            ? [
                {
                  id: projects[owner],
                  owner_id: ids[owner],
                  name: `__kova_readonly_integration_${owner}__`,
                },
              ]
            : [],
        );
      }
    }
    throw new Error(`Unexpected mocked request: ${url.pathname}`);
  };
  return { requests, fetchImpl };
}

test("production integration proves only bounded reads using two dedicated non-admin identities", async () => {
  const { fetchImpl, requests } = mockProduction();
  const report = await runProductionIntegration({ environment: environment(), fetchImpl, now });
  assert.equal(report.status, "passed");
  assert.equal(report.checkedSha, sha);
  assert.equal(report.mutationRequests, 0);
  assert.equal(Object.keys(report.checks).length, 14);
  assert.equal(requests.length, 14);
  const serialized = JSON.stringify(report);
  for (const sensitive of [
    canary,
    ...Object.values(ids),
    ...Object.values(projects),
    token("A"),
    token("B"),
    environment().SUPABASE_PUBLISHABLE_KEY,
  ]) {
    assert.equal(serialized.includes(sensitive), false);
  }
  assert.ok(report.limitations.some((limitation) => limitation.includes("undeployed candidate")));
});

test("the live-a50 administrator and invalid-page route fail closed for an empty or populated allowlist", async () => {
  const source = stripTypeScriptTypes(
    await readFile("src/routes/api/admin/developer-billing.ts", "utf8"),
  )
    .replace(/^import[^;]+;\s*/gmu, "")
    .replace("export const Route", "const Route");
  const load = new Function(
    "createFileRoute",
    "requireAdministrator",
    "fetch",
    `${source}\nreturn Route;`,
  );
  const authorizationSource = stripTypeScriptTypes(
    await readFile("src/lib/administrator.server.ts", "utf8"),
  )
    .replace(/^import[^;]+;\s*/gmu, "")
    .replace(/^export /gmu, "");
  const loadAuthorization = new Function(
    "requireUser",
    "process",
    `${authorizationSource}\nreturn requireAdministrator;`,
  );
  for (const [allowlist, expectedStatus, expectedError, expectedMode] of [
    [undefined, 503, "diagnostics_unavailable", "administration_disabled"],
    ["", 503, "diagnostics_unavailable", "administration_disabled"],
    [ids.B, 403, "forbidden", "not_allowlisted"],
    [ids.A, 400, "invalid_page", null],
  ]) {
    let authorizations = 0;
    const unexpectedAccess = () => {
      throw new Error("Probe reached business data or network work");
    };
    const authorize = loadAuthorization(
      async () => {
        authorizations++;
        return new Proxy(
          { userId: ids.A },
          {
            get(caller, property) {
              if (property === "then") return undefined;
              return property === "userId" ? caller.userId : unexpectedAccess();
            },
          },
        );
      },
      { env: allowlist === undefined ? {} : { KOVA_ADMIN_USER_IDS: allowlist } },
    );
    const route = load(() => (configuration) => configuration, authorize, unexpectedAccess);
    const response = await route.server.handlers.GET({
      request: new Request(`${target.appOrigin}/api/admin/developer-billing?page=-1`),
    });
    assert.equal(authorizations, 1);
    assert.equal(response.status, expectedStatus);
    const body = await response.json();
    assert.equal(body.error, expectedError);
    assert.equal(administratorDenialMode(response.status, body), expectedMode);
  }
});

test("only the exact empty-allowlist503 is reported as administration disabled", async () => {
  const mock = mockProduction({
    respond: ({ url }) =>
      url.pathname === "/api/admin/developer-billing"
        ? Response.json({ error: "diagnostics_unavailable" }, { status: 503 })
        : undefined,
  });
  const report = await runProductionIntegration({
    environment: environment(),
    fetchImpl: mock.fetchImpl,
    now,
  });
  assert.equal(report.status, "passed");
  assert.deepEqual(report.administratorRestrictions, {
    A: "administration_disabled",
    B: "administration_disabled",
  });
  for (const [status, error] of [
    [503, "Authentication is temporarily unavailable."],
    [503, "billing_diagnostics_unavailable"],
    [503, "forbidden"],
    [403, "diagnostics_unavailable"],
    [400, "diagnostics_unavailable"],
  ])
    assert.equal(administratorDenialMode(status, { error }), null);
});

test("unsafe target, privileged key, mismatched identity and stale tokens fail before any network", async () => {
  const cases = [
    { KOVA_PRODUCTION_INTEGRATION_BASE_URL: "https://kovagpt.com.attacker.invalid" },
    { KOVA_PRODUCTION_INTEGRATION_BASE_URL: "https://kovagpt.com/?redirect=elsewhere" },
    { KOVA_PRODUCTION_INTEGRATION_BASE_URL: "https://user:password@kovagpt.com" },
    { SUPABASE_URL: "http://mfbycmbjygcfkrsuepxf.supabase.co" },
    { SUPABASE_URL: "https://lstehqnzfcjqtigwjjac.supabase.co" },
    { SUPABASE_URL: `${target.supabaseOrigin}/rest/v1` },
    { SUPABASE_SERVICE_ROLE_KEY: canary },
    { SUPABASE_ACCESS_TOKEN: canary },
    { SUPABASE_DB_PASSWORD: canary },
    { SUPABASE_PUBLISHABLE_KEY: "sb_secret_not_publishable" },
    { KOVA_EXPECTED_SHA: "main" },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { role: "service_role" }) },
    {
      KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", {
        iss: "https://other.supabase.co/auth/v1",
      }),
    },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { sub: ids.B }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { exp: now / 1000 - 1 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { exp: now / 1000 + 86400 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { iat: now / 1000 + 61 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { iat: now / 1000 - 7200 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { iat: now / 1000 - 61 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { iat: undefined }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { iat: now / 1000 + 0.5 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { exp: now / 1000 + 3599.5 }) },
    { KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", { kova_auth: true }) },
    { KOVA_INTEGRATION_USER_A_PROJECT_ID: "" },
    { KOVA_INTEGRATION_USER_B_PROJECT_ID: projects.A },
  ];
  for (const changes of cases) {
    let requests = 0;
    const report = await runProductionIntegration({
      environment: { ...environment(), ...changes },
      now,
      fetchImpl: async () => {
        requests++;
        throw new Error(canary);
      },
    });
    assert.equal(report.status, "failed", JSON.stringify(changes));
    assert.equal(requests, 0, JSON.stringify(changes));
    assert.equal(JSON.stringify(report).includes(canary), false);
  }
});

test("test accounts require an authoritative Auth response and server-owned metadata", async () => {
  for (const response of [
    Response.json({ error: canary }, { status: 401 }),
    Response.json({
      id: ids.A,
      role: "authenticated",
      aud: "authenticated",
      email_confirmed_at: "2026-12-14",
      user_metadata: { kova_integration_scope: target.accountScope },
    }),
    Response.json({
      id: ids.B,
      role: "authenticated",
      aud: "authenticated",
      email_confirmed_at: "2026-12-14",
      app_metadata: { kova_integration_scope: target.accountScope },
    }),
  ]) {
    const mock = mockProduction({
      respond: ({ url }) => (url.pathname === "/auth/v1/user" ? response : null),
    });
    const report = await runProductionIntegration({
      environment: environment(),
      fetchImpl: mock.fetchImpl,
      now,
    });
    assert.equal(report.status, "failed");
    assert.equal(
      mock.requests.some(({ url }) => url.pathname.startsWith("/rest/")),
      false,
    );
    assert.equal(JSON.stringify(report).includes(canary), false);
  }
});

test("ordinary one-hour sessions and a bounded 60-second clock skew are accepted", () => {
  for (const changes of [
    { iat: now / 1000, exp: now / 1000 + 3600 },
    { iat: now / 1000 - 120, exp: now / 1000 + 3480 },
    { iat: now / 1000 + 60, exp: now / 1000 + 3660 },
  ]) {
    const config = { ...environment(), KOVA_INTEGRATION_USER_A_ACCESS_TOKEN: token("A", changes) };
    assert.doesNotThrow(() => productionIntegrationConfiguration(config, now));
  }
});

test("missing fixtures, unexpected administrator access and cross-user leakage block the run", async () => {
  const cases = [
    {
      path: "/api/version",
      response: () => Response.json({ sha: "b".repeat(40) }),
      failure: "deployed_sha_mismatch",
    },
    {
      path: "/api/readyz",
      response: () => Response.json({ status: "degraded" }),
      failure: "production_not_ready",
    },
    {
      path: "/api/admin/developer-billing",
      response: () => Response.json({ private: canary }),
      failure: "non_administrator_denial_required",
    },
    {
      path: "/api/admin/developer-billing",
      response: () => Response.json({}, { status: 503 }),
      failure: "non_administrator_denial_required",
    },
    {
      path: "/api/admin/developer-billing",
      response: () => Response.json({ error: "invalid_page" }, { status: 400 }),
      failure: "non_administrator_denial_required",
    },
    {
      path: "/api/admin/developer-billing",
      response: () => Response.json({ error: "mfa_required" }, { status: 403 }),
      failure: "non_administrator_denial_required",
    },
    {
      path: "/api/integrations/accounts",
      response: () => Response.json({ accounts: [{ private: canary }] }),
      failure: "test_account_must_have_no_connectors",
    },
    {
      path: "/rest/v1/projects",
      response: () => Response.json([]),
      failure: "dedicated_test_fixture_required",
    },
    {
      path: "/rest/v1/projects",
      when: ({ label }) => label === "B",
      response: () => Response.json([{ private: canary }]),
      failure: "cross_user_read_allowed",
    },
    {
      path: "/rest/v1/projects",
      when: ({ label }) => !label,
      response: () => Response.json([{ private: canary }]),
      failure: "anonymous_read_allowed",
    },
  ];
  for (const scenario of cases) {
    const mock = mockProduction({
      respond: (request) =>
        request.url.pathname === scenario.path && (!scenario.when || scenario.when(request))
          ? scenario.response()
          : null,
    });
    const report = await runProductionIntegration({
      environment: environment(),
      fetchImpl: mock.fetchImpl,
      now,
    });
    assert.equal(report.status, "failed");
    assert.equal(report.failureCategory, scenario.failure);
    assert.equal(JSON.stringify(report).includes(canary), false);
  }
});

test("transport failures and oversized responses cannot leak into evidence or become passing skips", async () => {
  for (const fetchImpl of [
    async () => {
      throw new Error(`redirect or transport failure ${canary}`);
    },
    async () => Response.json({ private: canary.repeat(3000) }),
  ]) {
    const report = await runProductionIntegration({ environment: environment(), fetchImpl, now });
    assert.equal(report.status, "failed");
    assert.ok(["request_failed", "response_too_large"].includes(report.failureCategory));
    assert.equal(JSON.stringify(report).includes(canary), false);
  }
});

test("the two expected identities must be distinct even when token claims match", () => {
  const config = environment();
  config.KOVA_INTEGRATION_USER_B_ID = ids.A;
  config.KOVA_INTEGRATION_USER_B_ACCESS_TOKEN = token("B", { sub: ids.A });
  assert.throws(
    () => productionIntegrationConfiguration(config, now),
    /distinct_test_identities_required/u,
  );
});

test("dry run needs no credentials and creates no evidence or network side effects", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kova-readonly-dry-"));
  try {
    const execution = spawnSync(
      process.execPath,
      [resolve("scripts/release/production-integration-readonly.mjs"), "--dry-run"],
      { cwd: directory, encoding: "utf8" },
    );
    assert.equal(execution.status, 0, execution.stderr);
    const report = JSON.parse(execution.stdout);
    assert.equal(report.status, "not-run");
    assert.equal(report.networkRequests, 0);
    assert.deepEqual(await readdir(directory), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
