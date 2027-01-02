import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as flows from "../../src/integrations/connection-flows.mjs";
import * as mcp from "../../src/integrations/approved-mcp-servers.server.mjs";
import * as tokenRequests from "../../src/integrations/oauth-token-request.server.mjs";
import { OURA_SCOPES } from "../../src/health/oura-metrics.mjs";
import { MASTER_CONNECTORS } from "../../src/lib/connector-master-list.mjs";
import { financeLinkRequest } from "../../src/finances/plaid-request.server.mjs";

function load(path, modules, env) {
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function("exports", "require", "process", outputText)(
    exports,
    (id) => {
      assert.ok(Object.hasOwn(modules, id), id);
      return modules[id];
    },
    { env },
  );
  return exports;
}

function deployment(env, origin = "https://kovagpt.com") {
  const approvedMcp = {
    approvedMcpServers: () => mcp.approvedMcpServers(env.KOVA_MCP_READ_SERVERS ?? ""),
  };
  const providers = load(
    "src/integrations/oauth-providers.server.ts",
    {
      "./approved-mcp-servers.server.mjs": approvedMcp,
      "./oauth-token-request.server.mjs": tokenRequests,
      "./connection-flows.mjs": flows,
      "@/health/oura-metrics.mjs": { OURA_SCOPES },
    },
    env,
  );
  const diagnostics = load(
    "src/integrations/connector-readiness.server.ts",
    {
      "@/lib/connector-master-list.mjs": { MASTER_CONNECTORS },
      "@/lib/google-oauth.server": {
        googleOAuthConfigured: () =>
          [
            "SUPABASE_URL",
            "SUPABASE_SERVICE_ROLE_KEY",
            "GOOGLE_OAUTH_CLIENT_ID",
            "GOOGLE_OAUTH_CLIENT_SECRET",
            "GOOGLE_REDIRECT_URI",
            "CONNECTOR_ENCRYPTION_KEY",
          ].every((name) => env[name]),
        googleRedirectUri: () => env.GOOGLE_REDIRECT_URI,
      },
      "@/finances/plaid.server": {
        financeConfigured: () => {
          try {
            financeLinkRequest("00000000-0000-4000-8000-000000000001", "US", env);
            return providers.credentialVaultConfigured();
          } catch {
            return false;
          }
        },
      },
      "./oauth-providers.server": providers,
      "./oauth-token-request.server.mjs": tokenRequests,
      "./connection-flows.mjs": flows,
      "./approved-mcp-servers.server.mjs": approvedMcp,
    },
    env,
  );
  return diagnostics.connectorDeploymentReadiness(new Request(origin + "/api/admin/diagnostics"));
}

test("connector diagnostics cover the 37 approved entries and identify native and local verification", () => {
  const checks = deployment({});
  assert.deepEqual(
    checks.map(({ id }) => id),
    MASTER_CONNECTORS.map(({ id }) => id),
  );
  assert.equal(checks.length, 37);
  assert.equal(new Set(checks.map(({ id }) => id)).size, 37);
  assert.ok(!checks.some(({ id }) => id === "salesforce"));
  assert.ok(checks.every(({ id }) => id !== "whoop" && id !== "hubspot"));
  assert.deepEqual(
    checks
      .filter(({ state }) => state === "native_device_verification_required")
      .map(({ id }) => id),
    ["apple-health", "android-health-connect"],
  );
  assert.equal(checks.find(({ id }) => id === "excalidraw").state, "ready_for_file_verification");
  assert.equal(checks.filter(({ state }) => state === "deployment_setup_required").length, 34);
});

test("provider setup distinguishes a shared Microsoft grant, hosted Tana, API keys and review gates", () => {
  const value = Buffer.alloc(32, 9).toString("base64");
  const env = {
    CONNECTOR_TOKEN_ENCRYPTION_KEY: value,
    MICROSOFT_OAUTH_CLIENT_ID: "microsoft-private-fixture",
    MICROSOFT_OAUTH_CLIENT_SECRET: "microsoft-secret-fixture",
    PLAID_CLIENT_ID: "plaid-private-fixture",
    PLAID_SECRET: "plaid-secret-fixture",
    PLAID_ENV: "sandbox",
    PLAID_WEBHOOK_URL: "https://kovagpt.com/api/finances/webhook",
    AZURE_ENVIRONMENT: "production",
  };
  const checks = deployment(env);
  const get = (id) => checks.find((entry) => entry.id === id);
  for (const id of [
    "outlook",
    "outlook-calendar",
    "ms-teams",
    "onedrive",
    "sharepoint",
    "tana",
    "webull",
    "granola",
    "notion",
  ])
    assert.equal(get(id).state, "ready_for_account_verification");
  assert.deepEqual(get("sp-global").requiredSettings, ["KOVA_SP_GLOBAL_ENABLED"]);
  assert.deepEqual(get("custom-mcp").requiredSettings, ["KOVA_MCP_READ_SERVERS"]);
  assert.ok(get("plaid").requiredSettings.includes("PLAID_ENV"));
  assert.doesNotMatch(JSON.stringify(checks), /private-fixture|secret-fixture|https:\/\//u);
  assert.ok(!JSON.stringify(checks).includes(value));

  const otherOrigin = deployment(env, "https://stage.example.test");
  assert.deepEqual(otherOrigin.find(({ id }) => id === "tana").requiredSettings, [
    "TANA_MCP_CLIENT_ID",
  ]);
});

test("configured Google callbacks must return to the same application origin", () => {
  const env = {
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "server-role-fixture",
    GOOGLE_OAUTH_CLIENT_ID: "google-client-fixture",
    GOOGLE_OAUTH_CLIENT_SECRET: "google-secret-fixture",
    CONNECTOR_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    GOOGLE_REDIRECT_URI: "https://wrong.example.test/api/google/callback",
  };
  const google = (checks) => checks.find(({ id }) => id === "gmail");
  assert.deepEqual(google(deployment(env)).requiredSettings, ["GOOGLE_REDIRECT_URI"]);
  env.GOOGLE_REDIRECT_URI = "https://kovagpt.com/api/google/callback";
  assert.equal(google(deployment(env)).state, "ready_for_account_verification");
  const docs = (checks) => checks.find(({ id }) => id === "google-docs");
  assert.equal(docs(deployment(env)).state, "ready_for_account_verification");
  assert.deepEqual(docs(deployment(env, "https://stage.example.test")).requiredSettings, [
    "GOOGLE_REDIRECT_URI",
  ]);
  env.SUPABASE_SERVICE_ROLE_KEY = "   ";
  assert.deepEqual(google(deployment(env)).requiredSettings, ["SUPABASE_SERVICE_ROLE_KEY"]);
  env.SUPABASE_SERVICE_ROLE_KEY = "server-role-fixture";
  env.GOOGLE_OAUTH_CLIENT_ID = "   ";
  assert.deepEqual(google(deployment(env)).requiredSettings, ["GOOGLE_OAUTH_CLIENT_ID"]);
});

test("each OAuth provider stays gated until its own registration is complete", () => {
  const env = { CONNECTOR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") };
  const registrations = {
    figma: "FIGMA",
    canva: "CANVA",
    box: "BOX",
    calendly: "CALENDLY",
    gamma: "GAMMA",
    "google-bigquery": "BIGQUERY",
    stripe: "STRIPE_APPS",
    notion: "NOTION",
  };
  const find = (checks, id) => checks.find((entry) => entry.id === id);
  const before = deployment(env);
  for (const [id, prefix] of Object.entries(registrations)) {
    const client = prefix + "_OAUTH_CLIENT_ID";
    const secret = prefix + (id === "stripe" ? "_OAUTH_API_KEY" : "_OAUTH_CLIENT_SECRET");
    const check = find(before, id);
    if (id === "notion") {
      assert.equal(check.linkedPageOnly, true);
      assert.deepEqual(check.searchRequiredSettings, [client, secret]);
    } else {
      assert.equal(check.state, "deployment_setup_required");
      assert.deepEqual(check.requiredSettings, [client, secret]);
    }
    env[client] = "client-fixture";
    env[secret] = id === "stripe" ? "sk_test_" + "fixture" : "secret-fixture";
  }
  const after = deployment(env);
  for (const id of Object.keys(registrations)) {
    assert.deepEqual(find(after, id), {
      id,
      state: "ready_for_account_verification",
      requiredSettings: [],
    });
  }
  assert.doesNotMatch(JSON.stringify(after), /fixture/u);
  env.STRIPE_APPS_OAUTH_API_KEY = "invalid";
  assert.deepEqual(find(deployment(env), "stripe").requiredSettings, ["STRIPE_APPS_OAUTH_API_KEY"]);
});

test("Stripe readiness accepts only test or live restricted and secret developer keys", () => {
  const check = (key) =>
    deployment({
      CONNECTOR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
      STRIPE_APPS_OAUTH_CLIENT_ID: "ca_Fixture",
      STRIPE_APPS_OAUTH_API_KEY: key,
    }).find(({ id }) => id === "stripe");
  for (const prefix of ["sk_test_", "sk_live_", "rk_test_", "rk_live_"]) {
    assert.deepEqual(check(prefix + "Fixture123"), {
      id: "stripe",
      state: "ready_for_account_verification",
      requiredSettings: [],
    });
  }
  for (const key of [
    "pk_live_Fixture",
    "rk_live_",
    "rk_dev_Fixture",
    " rk_live_Fixture",
    "rk_test_Fixture!",
  ]) {
    assert.deepEqual(check(key), {
      id: "stripe",
      state: "deployment_setup_required",
      requiredSettings: ["STRIPE_APPS_OAUTH_API_KEY"],
    });
  }
});
