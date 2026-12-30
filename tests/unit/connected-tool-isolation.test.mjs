import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { z } from "zod";
import * as flows from "../../src/integrations/connection-flows.mjs";
import * as mcpReads from "../../src/integrations/mcp-provider-read.server.mjs";
import * as salesforceCredentials from "../../src/integrations/salesforce-credential.server.mjs";
import * as tokenRequests from "../../src/integrations/oauth-token-request.server.mjs";
import { readProviderJsonObject } from "../../src/lib/provider-response.server.mjs";
import {
  chatConnectionIntent,
  scopeChatConnectionTools,
} from "../../src/lib/chat-connection-routing.mjs";

function fixture(extraProviders = {}) {
  const row = {
    id: "00000000-0000-4000-8000-000000000001",
    owner_id: "owner-a",
    provider_id: "microsoft",
    provider_account_id: "fixture-account",
    workspace_id: null,
    account_label: "test account",
    status: "connected",
    granted_scopes: ["Mail.Read"],
    token_expires_at: null,
    updated_at: "2026-10-30T00:00:00Z",
    deleted_at: null,
    access_token_ciphertext: "encrypted-test",
  };
  const calls = [];
  const state = {
    row,
    rows: [row],
    lockdown: false,
    allowRate: true,
    reads: 0,
    decrypts: 0,
    configured: true,
    env: {
      TEST_ID: "fake-client",
      TEST_SECRET: "fake-secret",
      STRIPE_APPS_OAUTH_API_KEY: "rk_test_Fixture",
    },
  };
  const db = {
    from(table) {
      const filters = [];
      let patch;
      let columns = "*";
      const project = (row) =>
        columns === "*"
          ? { ...row }
          : Object.fromEntries(columns.split(",").map((key) => [key, row[key]]));
      const chain = {
        select(value) {
          columns = value;
          calls.push([table, "select", value]);
          return chain;
        },
        update(value) {
          patch = value;
          return chain;
        },
        eq(key, value) {
          filters.push([key, value]);
          calls.push([table, "eq", key, value]);
          return chain;
        },
        is(key, value) {
          filters.push([key, value]);
          calls.push([table, "is", key, value]);
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        insert(value) {
          calls.push([table, "insert", value]);
          return Promise.resolve().then(async () => {
            if (table === "integration_audit_events") await state.onAudit?.();
            return { error: state.auditError ?? null };
          });
        },
        maybeSingle() {
          const matches = state.row && filters.every(([key, value]) => state.row[key] === value);
          if (matches && patch) state.row = { ...state.row, ...patch };
          return Promise.resolve({ data: matches ? project(state.row) : null, error: null });
        },
        then(resolve, reject) {
          return Promise.resolve({
            data: state.rows
              .filter((row) => filters.every(([key, value]) => row[key] === value))
              .map(project),
            error: null,
          }).then(resolve, reject);
        },
      };
      return chain;
    },
  };
  const modules = {
    "@/lib/github-chat-tools.server": {
      githubChatTools: {
        getContext: async () => {
          calls.push(["github_context"]);
          if (state.githubUnavailable) throw new Error("github_read_context_unavailable");
          return state.githubContext ?? { tools: [] };
        },
        run: async (...args) => {
          calls.push(["github_read", ...args]);
          return { service: "GitHub", content: "fixture source" };
        },
      },
    },
    "@/integrations/supabase/client.server": { supabaseAdmin: db },
    "@/lib/lockdown-policy.mjs": {
      assertLockdownAllows: async (_db, owner, capability) => {
        calls.push(["lockdown", owner, capability]);
        if (state.lockdown) throw new Error("lockdown_mode");
      },
    },
    "@/lib/distributed-rate-limit.server": {
      consumeApplicationRateLimit: async () => ({ allowed: state.allowRate, status: "limited" }),
    },
    "./connection-flows.mjs": flows,
    "./mcp-provider-read.server.mjs": mcpReads,
    "./oauth-providers.server": {
      oauthClientId: () => "fake-client",
      configuredKeyProviders: () => (state.configured ? [{ id: "granola" }] : []),
      configuredOAuthProviders: () => (state.configured ? [{ id: state.row.provider_id }] : []),
      OAUTH_PROVIDERS: {
        gamma: {
          id: "gamma",
          tokenEndpoint: "https://auth.gamma.app/oauth/token",
          clientIdEnv: "TEST_ID",
          clientSecretEnv: "TEST_SECRET",
          profileEndpoint: "https://public-api.gamma.app/v1.0/me",
          profileId: ({ userId, workspaceId }) => `${workspaceId}:${userId}`,
        },
        notion: {
          id: "notion",
          tokenEndpoint: "https://api.notion.com/v1/oauth/token",
          clientIdEnv: "TEST_ID",
          clientSecretEnv: "TEST_SECRET",
        },
        salesforce: {
          id: "salesforce",
          tokenEndpoint: "https://login.salesforce.com/services/oauth2/token",
          clientIdEnv: "TEST_ID",
          clientSecretEnv: "TEST_SECRET",
        },
        microsoft: {
          id: "microsoft",
          tokenEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
          clientIdEnv: "TEST_ID",
          clientSecretEnv: "TEST_SECRET",
        },
        linear: {
          id: "linear",
          tokenEndpoint: "https://api.linear.app/oauth/token",
          clientIdEnv: "TEST_ID",
          clientSecretEnv: "TEST_SECRET",
        },
        ...extraProviders,
      },
    },
    "./credential-vault.server": {
      decryptCredential: async (ciphertext) => {
        state.decrypts += 1;
        await state.onDecrypt?.();
        return ciphertext.startsWith("encrypted:") ? ciphertext.slice(10) : "fake-token";
      },
      encryptCredential: async (value) => `encrypted:${value}`,
    },
    "./connection-read.server.mjs": {
      readConnection: async (id, query, token, _fetch, options) => {
        state.reads += 1;
        calls.push(["read", id, query, token, options]);
        await state.onRead?.();
        return { results: [{ title: "test result" }] };
      },
    },
    "./salesforce-credential.server.mjs": salesforceCredentials,
    "./oauth-token-request.server.mjs": tokenRequests,
    "@/lib/provider-response.server.mjs": { readProviderJsonObject },
  };
  const source = ts.transpileModule(
    readFileSync("src/integrations/connected-tools.server.ts", "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const exported = {};
  new Function("exports", "require", "fetch", "process", source)(
    exported,
    (id) => {
      assert.ok(Object.hasOwn(modules, id), id);
      return modules[id];
    },
    async (url, init) => {
      calls.push(["fetch", url, init]);
      state.refreshCalls = (state.refreshCalls ?? 0) + 1;
      const response = await state.onFetch?.(url, init);
      if (response) return response;
      return (
        state.fetchResponse ??
        Response.json({
          access_token: "renewed",
          refresh_token: "rotated",
          expires_in: 3600,
          scope: "Mail.Read",
        })
      );
    },
    { env: state.env },
  );
  return { ...exported, state, calls };
}

test("a directory search only discovers and refreshes the chosen account", async () => {
  const f = fixture();
  const target = f.state.row;
  const other = {
    ...target,
    id: "00000000-0000-4000-8000-000000000002",
    token_expires_at: new Date(Date.now() + 1000).toISOString(),
    refresh_token_ciphertext: "encrypted:other",
  };
  f.state.rows.unshift(other);
  const createServerFn = () => ({
    middleware() {
      return this;
    },
    inputValidator(schema) {
      this.schema = schema;
      return this;
    },
    handler(handler) {
      return (data) => handler({ context: { userId: "owner-a" }, data: this.schema.parse(data) });
    },
  });
  const modules = {
    "@tanstack/react-start": { createServerFn },
    zod: { z },
    "@/integrations/supabase/auth-middleware": { requireSupabaseAuth: () => {} },
    "@/integrations/connected-tools.server": f,
    "@/integrations/connection-flows.mjs": flows,
    "@/lib/structured-log.server": { logOperationalEvent() {} },
  };
  const api = {};
  const source = ts.transpileModule(
    readFileSync("src/lib/connected-accounts.functions.ts", "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  new Function("exports", "require", source)(api, (id) => {
    assert.ok(Object.hasOwn(modules, id), id);
    return modules[id];
  });
  const params = { connectionId: "outlook", accountId: target.id, query: "fixture" };
  const retired = await api.searchConnectedAccount({
    ...params,
    connectionId: "salesforce",
    recordType: "contacts",
  });
  assert.equal(retired.error, "This connection is unavailable.");
  assert.equal(f.calls.length, 0);
  const result = await api.searchConnectedAccount(params);
  assert.equal(result.results[0].title, "test result");
  assert.equal(
    f.calls.some(([name]) => name === "github_context"),
    false,
  );
  const firstLookup = f.calls.slice(
    0,
    f.calls.findIndex(([name]) => name === "read"),
  );
  assert.ok(
    firstLookup.some(
      ([, method, key, value]) => method === "eq" && key === "id" && value === target.id,
    ),
  );
  assert.equal(
    firstLookup.some(
      ([, method, key, value]) => method === "eq" && key === "id" && value === other.id,
    ),
    false,
  );
  const wrongService = await api.searchConnectedAccount({ ...params, connectionId: "linear" });
  assert.ok(wrongService.error);
  assert.equal(f.state.reads, 1);
  assert.equal(f.state.refreshCalls ?? 0, 0);
});

test("automatic discovery limits schemas and credentials to the requested service", async () => {
  const f = fixture();
  f.state.row.granted_scopes = ["Mail.Read", "Calendars.Read"];
  const context = await f.getConnectedToolContext("owner-a", {
    connectorIds: ["outlook-calendar"],
  });
  assert.deepEqual(
    context.tools.map(({ function: fn }) => fn.name),
    ["outlook_calendar_search"],
  );
  assert.equal(
    f.calls.some(([kind]) => kind === "github_context"),
    false,
  );
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.reads, 0);
});

test("GitHub-only discovery never reads or refreshes another provider account", async () => {
  const f = fixture();
  f.state.row.token_expires_at = new Date(Date.now() + 1000).toISOString();
  const context = await f.getConnectedToolContext("owner-a", { connectorIds: ["github"] });
  assert.deepEqual(context.accounts, []);
  assert.equal(
    f.calls.some(([table]) => table === "integration_linked_accounts"),
    false,
  );
  assert.equal(f.calls.filter(([kind]) => kind === "github_context").length, 1);
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.refreshCalls ?? 0, 0);
});

test("unrelated expiring provider credentials are not refreshed during source discovery", async () => {
  const f = fixture();
  f.state.row.token_expires_at = new Date(Date.now() + 1000).toISOString();
  const context = await f.getConnectedToolContext("owner-a", { connectorIds: ["linear"] });
  assert.deepEqual(context.accounts, []);
  assert.deepEqual(context.tools, []);
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.refreshCalls ?? 0, 0);
});

test("empty automatic scope performs no account discovery or provider work", async () => {
  const f = fixture();
  const context = await f.getConnectedToolContext("owner-a", { connectorIds: [] });
  assert.deepEqual(context.accounts, []);
  assert.deepEqual(context.tools, []);
  assert.equal(
    f.calls.some(([table]) => table === "integration_linked_accounts"),
    false,
  );
  assert.equal(
    f.calls.some(([kind]) => kind === "github_context"),
    false,
  );
  assert.equal(f.state.reads, 0);
});

test("automatic account narrowing is enforced by the real executor before decryption", async () => {
  const f = fixture();
  const second = {
    ...f.state.row,
    id: "00000000-0000-4000-8000-000000000002",
    account_label: "Work",
  };
  f.state.rows.push(second);
  const context = await f.getConnectedToolContext("owner-a", { connectorIds: ["outlook"] });
  const scoped = scopeChatConnectionTools(
    chatConnectionIntent({ text: "Read my Outlook inbox using Work" }),
    null,
    context,
  );
  assert.equal(scoped.clarification, null);
  assert.deepEqual(
    scoped.connectedContext.accounts.map(({ id }) => id),
    [second.id],
  );
  await assert.rejects(
    f.runConnectedTool(
      "owner-a",
      "outlook_search",
      { account_id: f.state.row.id, query: "private" },
      scoped.connectedContext,
    ),
    /connection_account_not_allowed/,
  );
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.reads, 0);
});

test("calendar tools bind to the selected Microsoft account and discard results after scope removal", async () => {
  const f = fixture();
  f.state.row.granted_scopes = ["Calendars.Read"];
  const context = await f.getConnectedToolContext("owner-a");
  assert.deepEqual(
    context.tools.map((tool) => tool.function.name),
    ["outlook_calendar_search"],
  );
  const args = { account_id: f.state.row.id, query: "Meeting" };
  await assert.rejects(
    f.runConnectedTool("owner-b", "outlook_calendar_search", args, context),
    /connection_changed_or_expired/,
  );
  assert.equal(f.state.reads, 0);
  await f.runConnectedTool("owner-a", "outlook_calendar_search", args, context);
  assert.equal(f.state.reads, 1);
  f.state.onRead = () => {
    f.state.row.granted_scopes = ["Mail.Read"];
  };
  await assert.rejects(
    f.runConnectedTool("owner-a", "outlook_calendar_search", args, context),
    /connection_changed_or_expired/,
  );
  assert.equal(f.state.reads, 2);
});

test("Microsoft and Linear retry one rejected read through the same account and scoped grant", async () => {
  for (const [provider, scope, tool] of [
    ["microsoft", "Files.Read", "onedrive_search"],
    ["linear", "read", "linear_search"],
  ]) {
    const f = fixture();
    Object.assign(f.state.row, {
      provider_id: provider,
      granted_scopes: [scope],
      refresh_token_ciphertext: "encrypted:existing-refresh",
      token_expires_at: new Date(Date.now() + 600_000).toISOString(),
    });
    f.state.fetchResponse = Response.json({
      access_token: "renewed-token",
      refresh_token: "rotated-refresh",
      expires_in: 3600,
      scope,
    });
    f.state.onRead = () => {
      if (f.state.reads === 1)
        throw new Error("connection_reauthorization_required", { cause: 401 });
    };
    const context = await f.getConnectedToolContext("owner-a");
    const args = { account_id: f.state.row.id, query: "fixture" };
    await f.runConnectionAccountSearch("owner-a", tool, args, context);
    assert.equal(f.state.refreshCalls, 1);
    assert.equal(f.state.reads, 2);
    assert.equal(f.calls.filter(([call]) => call === "read")[1][3], "renewed-token");
    assert.deepEqual(f.state.row.granted_scopes, [scope]);
  }
});

test("a rejected OAuth credential with no refresh token needs reconnect and cannot be used again", async () => {
  for (const id of ["outlook", "linear", "notion", "slack"]) {
    const flow = flows.CONNECTION_FLOWS[id];
    const f = fixture({ slack: { id: "slack" } });
    Object.assign(f.state.row, {
      provider_id: flow.provider,
      granted_scopes: flow.scopes,
      refresh_token_ciphertext: null,
    });
    const context = await f.getConnectedToolContext("owner-a", { connectorIds: [id] });
    f.state.onRead = () => {
      throw new Error("connection_reauthorization_required", { cause: 401 });
    };
    const read = () =>
      f.runConnectedTool(
        "owner-a",
        flow.tool,
        { account_id: f.state.row.id, query: "red" },
        context,
      );
    await assert.rejects(read(), /connection_reauthorization_required/);
    assert.equal(f.state.row.status, "expired");
    await assert.rejects(read(), /connection_changed_or_expired/);
    assert.equal(f.state.reads, 1);
    assert.equal(f.state.refreshCalls ?? 0, 0);
  }
});

test("Slack renews an expired user token only for the original workspace and user", async () => {
  const slack = {
    id: "slack",
    tokenEndpoint: "https://slack.com/api/oauth.v2.access",
    profileEndpoint: "https://slack.com/api/auth.test",
    profileId: ({ team_id, user_id }) => team_id + ":" + user_id,
    clientIdEnv: "TEST_ID",
    clientSecretEnv: "TEST_SECRET",
  };
  for (const scenario of [
    "match",
    "different",
    "bad-profile",
    "revoked",
    "ambiguous",
    "permission",
  ]) {
    const f = fixture({ slack });
    Object.assign(f.state.row, {
      provider_id: "slack",
      provider_account_id: "T:U",
      granted_scopes: ["search:read"],
      refresh_token_ciphertext: "encrypted:old-user-refresh",
    });
    const context = await f.getConnectedToolContext("owner-a", { connectorIds: ["slack"] });
    f.state.onRead = () => {
      if (f.state.reads > 1) return;
      if (scenario === "revoked")
        throw new Error("connection_reauthorization_required", { cause: "token_revoked" });
      if (scenario === "ambiguous") throw new Error("slack_authentication_failed");
      if (scenario === "permission") throw new Error("connection_permission_required");
      throw new Error("connection_reauthorization_required");
    };
    f.state.onFetch = (url, init) => {
      if (url === slack.tokenEndpoint) {
        assert.equal(init.body.get("refresh_token"), "old-user-refresh");
        return Response.json({
          ok: true,
          token_type: "user",
          access_token: "renewed-user",
          refresh_token: "rotated-user-refresh",
          expires_in: 43200,
          scope: "search:read",
        });
      }
      assert.equal(url, slack.profileEndpoint);
      assert.equal(init.method, "POST");
      assert.equal(init.headers.Authorization, "Bearer renewed-user");
      return Response.json({
        ok: scenario !== "bad-profile",
        team_id: scenario === "different" ? "other" : "T",
        user_id: "U",
      });
    };
    const read = f.runConnectedTool(
      "owner-a",
      "slack_search",
      { account_id: f.state.row.id, query: "red" },
      context,
    );
    if (scenario === "match") {
      assert.equal((await read).results.length, 1);
      assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated-user-refresh");
      assert.equal(f.calls.filter(([action]) => action === "read")[1][3], "renewed-user");
    } else {
      const expected =
        scenario === "permission"
          ? "connection_permission_required"
          : scenario === "ambiguous"
            ? "slack_authentication_failed"
            : "connection_reauthorization_required";
      await assert.rejects(read, { message: expected });
      assert.equal(f.state.reads, 1);
      assert.equal(
        f.state.row.status,
        scenario === "permission" || scenario === "ambiguous" ? "connected" : "expired",
      );
    }
    assert.equal(
      f.state.refreshCalls ?? 0,
      ["revoked", "ambiguous", "permission"].includes(scenario) ? 0 : 2,
    );
  }
});

test("OAuth reads retry once only for the same provider identity after an early token rejection", async () => {
  for (const id of ["box", "canva", "figma", "google-bigquery", "gamma", "calendly", "stripe"]) {
    const flow = flows.CONNECTION_FLOWS[id];
    const owner =
      id === "calendly"
        ? "https://api.calendly.com/users/original"
        : id === "stripe"
          ? "test:acct_original"
          : "original";
    const hasProfile = id !== "calendly" && id !== "stripe";
    for (const scenario of ["match", "different", "permission", "rejected"]) {
      const provider = {
        id,
        tokenEndpoint: "https://example.test/token",
        clientIdEnv: "TEST_ID",
        clientSecretEnv: id === "stripe" ? "STRIPE_APPS_OAUTH_API_KEY" : "TEST_SECRET",
        profileEndpoint: "https://example.test/me",
        profileId: (profile) => profile.id,
      };
      const f = fixture({ [id]: provider });
      Object.assign(f.state.row, {
        provider_id: id,
        provider_account_id: owner,
        granted_scopes: flow.scopes,
        refresh_token_ciphertext: "encrypted:current-refresh",
        token_expires_at: new Date(Date.now() + 600_000).toISOString(),
      });
      const context = await f.getConnectedToolContext("owner-a", { connectorIds: [id] });
      const changed = scenario === "different";
      f.state.onFetch = (url, init) => {
        if (url === provider.profileEndpoint) {
          assert.equal(init.headers.Authorization, "Bearer rotated-access");
          assert.equal(init.redirect, "error");
          return Response.json({ id: changed ? "different" : owner });
        }
        assert.equal(url, provider.tokenEndpoint);
        assert.equal(init.body.get("refresh_token"), "current-refresh");
        return Response.json({
          access_token: "rotated-access",
          refresh_token: "rotated-refresh",
          expires_in: 3600,
          scope: flow.scopes.join(" "),
          ...(id === "calendly"
            ? { owner: changed ? "https://api.calendly.com/users/different" : owner }
            : {}),
          ...(id === "stripe"
            ? {
                stripe_user_id: changed ? "acct_different" : "acct_original",
                livemode: false,
                token_type: "bearer",
              }
            : {}),
        });
      };
      f.state.onRead = () => {
        if (scenario === "permission") throw new Error("connection_permission_required");
        if (f.state.reads === 1 || scenario === "rejected")
          throw new Error("connection_reauthorization_required");
      };
      const read = f.runConnectedTool(
        "owner-a",
        flow.tool,
        { account_id: f.state.row.id, query: "fixture" },
        context,
      );
      if (scenario === "match") {
        assert.equal((await read).results.length, 1);
        assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated-refresh");
        assert.doesNotMatch(JSON.stringify(context), /rotated-access|rotated-refresh/);
      } else {
        await assert.rejects(
          read,
          scenario === "permission"
            ? /connection_permission_required/
            : /connection_reauthorization_required/,
        );
        assert.equal(
          f.calls.some(
            ([table, method]) => table === "integration_audit_events" && method === "insert",
          ),
          false,
        );
      }
      assert.equal(f.state.reads, changed || scenario === "permission" ? 1 : 2);
      assert.equal(f.state.refreshCalls ?? 0, scenario === "permission" ? 0 : hasProfile ? 2 : 1);
      assert.equal(
        f.state.row.status,
        changed || scenario === "rejected" ? "expired" : "connected",
      );
      if (changed) assert.equal(f.state.row.access_token_ciphertext, "encrypted-test");
    }
  }
});

function stripeFixture(mode = "test") {
  const f = fixture({
    stripe: {
      id: "stripe",
      tokenEndpoint: "https://api.stripe.com/v1/oauth/token",
      clientIdEnv: "TEST_ID",
      clientSecretEnv: "STRIPE_APPS_OAUTH_API_KEY",
    },
  });
  f.state.env.STRIPE_APPS_OAUTH_API_KEY = `rk_${mode}_Fixture`;
  Object.assign(f.state.row, {
    provider_id: "stripe",
    provider_account_id: `${mode}:acct_original`,
    granted_scopes: flows.CONNECTION_FLOWS.stripe.scopes,
    refresh_token_ciphertext: "encrypted:original-refresh",
  });
  return f;
}

test("Stripe renews only in the configured mode and never rotates a different mode's grant", async () => {
  for (const mode of ["test", "live"]) {
    for (const scenario of ["match", "wrong-key", "wrong-response", "switched"]) {
      const f = stripeFixture(mode);
      const key = f.state.env.STRIPE_APPS_OAUTH_API_KEY;
      const other = mode === "test" ? "rk_live_Fixture" : "rk_test_Fixture";
      if (scenario === "wrong-key") f.state.env.STRIPE_APPS_OAUTH_API_KEY = other;
      const row = f.state.row;
      row.token_expires_at = new Date(Date.now() - 1000).toISOString();
      f.state.onFetch = () => {
        if (scenario === "switched") f.state.env.STRIPE_APPS_OAUTH_API_KEY = other;
        return Response.json({
          access_token: "rotated-access",
          refresh_token: "rotated-refresh",
          scope: "stripe_apps",
          token_type: "bearer",
          stripe_user_id: "acct_original",
          livemode: scenario === "wrong-response" ? mode === "test" : mode === "live",
        });
      };
      const result = await f.refreshExpiringConnection("owner-a", row.id, row.updated_at);
      if (scenario === "wrong-key") {
        assert.equal(f.state.decrypts, 0);
        assert.equal(f.state.refreshCalls ?? 0, 0);
        assert.equal(f.state.row.status, "connected");
      } else {
        assert.equal(f.state.refreshCalls, 1);
        const request = f.calls.find(([name]) => name === "fetch")[2];
        assert.equal(
          request.headers.Authorization,
          "Basic " + Buffer.from(key + ":").toString("base64"),
        );
        assert.equal(request.body.get("refresh_token"), "original-refresh");
        assert.equal(f.state.row.status, scenario === "match" ? "connected" : "expired");
      }
      if (scenario === "match") {
        assert.equal(result.status, "connected");
        assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated-refresh");
        assert.equal(f.state.row.access_token_ciphertext, "encrypted:rotated-access");
      } else {
        assert.equal(result, null);
        assert.equal(f.state.row.refresh_token_ciphertext, row.refresh_token_ciphertext);
        assert.equal(f.state.row.access_token_ciphertext, row.access_token_ciphertext);
      }
    }
  }
});

test("Stripe discovery and reads reject other modes, including a switch after planning", async () => {
  for (const stage of ["discovery", "planned", "in-flight"]) {
    const f = stripeFixture("live");
    const switchMode = () => {
      f.state.env.STRIPE_APPS_OAUTH_API_KEY = "rk_test_Fixture";
    };
    if (stage === "discovery") switchMode();
    const context = await f.getConnectedToolContext("owner-a", { connectorIds: ["stripe"] });
    if (stage === "discovery") {
      assert.deepEqual(context.accounts, []);
      assert.deepEqual(context.tools, []);
      continue;
    }
    assert.equal("provider_account_id" in context.accounts[0], false);
    if (stage === "planned") switchMode();
    else f.state.onRead = switchMode;
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        flows.CONNECTION_FLOWS.stripe.tool,
        { account_id: f.state.row.id, query: "recent" },
        context,
      ),
      /connection_changed_or_expired/,
    );
    assert.equal(f.state.reads, stage === "planned" ? 0 : 1);
    assert.equal(f.state.decrypts, stage === "planned" ? 0 : 1);
    assert.ok(!f.calls.some(([table]) => table === "integration_audit_events"));
  }
});

test("Calendly chat relies on the stored provider identity and discards output after the binding changes", async () => {
  const f = fixture();
  const user = "https://api.calendly.com/users/linked-user";
  Object.assign(f.state.row, {
    provider_id: "calendly",
    provider_account_id: user,
    granted_scopes: ["users:read"],
  });
  assert.deepEqual((await f.getConnectedToolContext("owner-a")).tools, []);
  f.state.row.granted_scopes.push("scheduled_events:read");
  const context = await f.getConnectedToolContext("owner-a");
  assert.equal(context.tools[0].function.name, "calendly_search_events");
  assert.equal(JSON.stringify(context).includes(user), false);
  const args = { account_id: f.state.row.id, query: "upcoming", calendlyUser: "attacker-supplied" };
  await f.runConnectedTool("owner-a", "calendly_search_events", args, context);
  assert.equal(f.calls.find(([operation]) => operation === "read").at(-1).calendlyUser, user);
  f.state.onRead = () => {
    f.state.row.provider_account_id = "https://api.calendly.com/users/different-user";
  };
  await assert.rejects(
    f.runConnectedTool("owner-a", "calendly_search_events", args, context),
    /connection_changed_or_expired/,
  );
});

test("chat merges GitHub repository tools and dispatches through its pinned context", async () => {
  const f = fixture();
  f.state.githubContext = {
    ownerId: "owner-a",
    repositories: [],
    tools: [
      {
        type: "function",
        function: { name: "github_read", parameters: {}, description: "fixture" },
      },
    ],
  };
  const context = await f.getConnectedToolContext("owner-a");
  assert.deepEqual(
    context.tools.map((tool) => tool.function.name),
    ["outlook_search", "github_read"],
  );
  const args = { repository: "owner/repo", operation: "readme" };
  const result = await f.runConnectedTool("owner-a", "github_read", args, context);
  assert.equal(result.content, "fixture source");
  assert.deepEqual(f.calls.find((call) => call[0] === "github_read").slice(1), [
    "owner-a",
    "github_read",
    args,
    f.state.githubContext,
  ]);
  assert.equal(f.state.decrypts, 0);
  f.state.lockdown = true;
  await assert.rejects(
    f.runConnectedTool("owner-a", "github_read", args, context),
    /lockdown_mode/,
  );
  assert.equal(f.calls.filter((call) => call[0] === "github_read").length, 1);
});

test("unavailable GitHub context preserves other provider tools and cannot be invoked", async () => {
  const f = fixture();
  f.state.githubUnavailable = true;
  const context = await f.getConnectedToolContext("owner-a");
  assert.deepEqual(
    context.tools.map((tool) => tool.function.name),
    ["outlook_search"],
  );
  await assert.rejects(
    f.runConnectedTool("owner-a", "github_read", {}, context),
    /github_read_not_allowed/,
  );
  assert.equal(f.state.decrypts, 0);
});

test("tool planning offers only actually granted service reads and pins account IDs", async () => {
  const f = fixture();
  const context = await f.getConnectedToolContext("owner-a");
  assert.deepEqual(
    context.tools.map((tool) => tool.function.name),
    ["outlook_search"],
  );
  assert.deepEqual(context.tools[0].function.parameters.properties.account_id.enum, [
    f.state.row.id,
  ]);
  const result = await f.runConnectedTool(
    "owner-a",
    "outlook_search",
    { account_id: f.state.row.id, query: "hello" },
    context,
  );
  assert.equal(result.results[0].title, "test result");
  assert.equal(f.state.reads, 1);
  const query = f.calls.filter((call) => call[0] === "integration_linked_accounts");
  assert.ok(
    query.some((call) => call[1] === "eq" && call[2] === "owner_id" && call[3] === "owner-a"),
  );
  assert.ok(
    query.some((call) => call[1] === "is" && call[2] === "workspace_id" && call[3] === null),
  );
  assert.ok(f.calls.some((call) => call[0] === "integration_audit_events" && call[1] === "insert"));
});

test("another owner or an arbitrary model-selected account never reaches credentials", async () => {
  for (const change of ["owner", "account", "tool"]) {
    const f = fixture(),
      context = await f.getConnectedToolContext("owner-a");
    await assert.rejects(
      f.runConnectedTool(
        change === "owner" ? "owner-b" : "owner-a",
        change === "tool" ? "onedrive_search" : "outlook_search",
        { account_id: change === "account" ? "another-account" : f.state.row.id, query: "hello" },
        context,
      ),
      /connection_/,
    );
    assert.equal(f.state.decrypts, 0);
    assert.equal(f.state.reads, 0);
  }
});

test("revocation, expiry, changed scopes or reconnect after planning stop execution", async () => {
  for (const patch of [
    { status: "revoked" },
    { deleted_at: "2026-10-30T01:00:00Z" },
    { token_expires_at: "2000-01-01T00:00:00Z" },
    { granted_scopes: [] },
    { updated_at: "2026-10-30T02:00:00Z" },
  ]) {
    const f = fixture(),
      context = await f.getConnectedToolContext("owner-a");
    f.state.row = { ...f.state.row, ...patch };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "outlook_search",
        { account_id: context.accounts[0].id, query: "hello" },
        context,
      ),
      /connection_changed_or_expired/,
    );
    assert.equal(f.state.decrypts, 0);
  }
});

test("Lockdown and unavailable request protection prevent outbound reads", async () => {
  for (const control of ["lockdown", "rate"]) {
    const f = fixture(),
      context = await f.getConnectedToolContext("owner-a");
    if (control === "lockdown") f.state.lockdown = true;
    else f.state.allowRate = false;
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "outlook_search",
        { account_id: f.state.row.id, query: "hello" },
        context,
      ),
    );
    assert.equal(f.state.decrypts, 0);
    assert.equal(f.state.reads, 0);
  }
});

for (const [name, patch] of [
  ["revoked status", { status: "revoked" }],
  ["deleted account", { deleted_at: "2026-10-30T01:00:00Z" }],
  ["expired token", { token_expires_at: "2000-01-01T00:00:00Z" }],
  ["removed scopes", { granted_scopes: [] }],
  ["reconnected version", { updated_at: "new-reconnect" }],
  ["rotated credential without version", { access_token_ciphertext: "other-token" }],
  ["changed owner", { owner_id: "owner-b" }],
  ["moved workspace", { workspace_id: "workspace-one" }],
]) {
  test(`in-flight ${name} discards provider data and cannot report a successful read`, async () => {
    const f = fixture(),
      context = await f.getConnectedToolContext("owner-a");
    f.state.onRead = () => {
      f.state.row = { ...f.state.row, ...patch };
    };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "outlook_search",
        { account_id: f.state.row.id, query: "hello" },
        context,
      ),
      /connection_changed_or_expired/,
    );
    assert.equal(f.state.reads, 1);
    assert.equal(
      f.calls.filter((call) => call[0] === "integration_audit_events" && call[1] === "insert")
        .length,
      0,
    );
  });
}

test("Lockdown and provider disablement during decryption, the request or audit withhold data", async () => {
  for (const stage of ["onDecrypt", "onRead", "onAudit"]) {
    for (const control of ["lockdown", "configured"]) {
      const f = fixture(),
        context = await f.getConnectedToolContext("owner-a");
      f.state[stage] = () => {
        f.state[control] = control === "lockdown";
      };
      await assert.rejects(
        f.runConnectedTool(
          "owner-a",
          "outlook_search",
          { account_id: f.state.row.id, query: "hello" },
          context,
        ),
        /lockdown_mode|connection_changed_or_expired/,
      );
      assert.equal(f.state.reads, stage === "onDecrypt" ? 0 : 1);
    }
  }
});

test("a changed credential while decryption is pending cannot reach the provider", async () => {
  const f = fixture(),
    context = await f.getConnectedToolContext("owner-a");
  f.state.onDecrypt = () => {
    f.state.row.access_token_ciphertext = "replaced";
  };
  await assert.rejects(
    f.runConnectedTool(
      "owner-a",
      "outlook_search",
      { account_id: f.state.row.id, query: "hello" },
      context,
    ),
    /connection_changed_or_expired/,
  );
  assert.equal(f.state.reads, 0);
});

test("a revocation during audit and an unavailable audit both withhold provider results", async () => {
  for (const failure of ["revocation", "audit"]) {
    const f = fixture(),
      context = await f.getConnectedToolContext("owner-a");
    if (failure === "revocation")
      f.state.onAudit = () => {
        f.state.row.status = "revoked";
      };
    else f.state.auditError = { message: "private database diagnostic" };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "outlook_search",
        { account_id: f.state.row.id, query: "hello" },
        context,
      ),
      /connection_changed_or_expired|connection_audit_unavailable/,
    );
    assert.equal(f.state.reads, 1);
  }
});

test("workspace accounts and unconfigured providers are never offered as personal reads", async () => {
  const f = fixture();
  f.state.configured = false;
  assert.equal((await f.getConnectedToolContext("owner-a")).tools.length, 0);
  f.state.configured = true;
  f.state.row.workspace_id = "workspace-one";
  assert.equal((await f.getConnectedToolContext("owner-a")).tools.length, 0);
});

test("concurrent token refreshes claim a credential only once and persist the rotated pair", async () => {
  const f = fixture();
  f.state.row.token_expires_at = new Date(Date.now() + 1000).toISOString();
  f.state.row.refresh_token_ciphertext = "old-refresh";
  const { id, updated_at } = f.state.row;
  const results = await Promise.all([
    f.refreshExpiringConnection("owner-a", id, updated_at),
    f.refreshExpiringConnection("owner-a", id, updated_at),
  ]);
  assert.equal(f.state.refreshCalls, 1);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(f.state.row.status, "connected");
  assert.equal(f.state.row.access_token_ciphertext, "encrypted:renewed");
  assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated");
});

test("the Connections list renews an expiring grant and returns safe current status", async () => {
  const f = fixture();
  f.state.row.token_expires_at = new Date(Date.now() - 1000).toISOString();
  f.state.row.refresh_token_ciphertext = "old-refresh";
  const { id, provider_id, account_label, status, granted_scopes, token_expires_at, updated_at } =
    f.state.row;
  const account = {
    id,
    provider_id,
    account_label,
    status,
    granted_scopes,
    token_expires_at,
    updated_at,
  };
  const configured = new Set(["microsoft"]);
  const renew = (currentSession) =>
    f.renewListedOAuthAccounts("owner-a", [account], configured, async () => currentSession);

  assert.deepEqual(await renew(false), [account]);
  assert.equal(f.state.refreshCalls ?? 0, 0);
  assert.deepEqual(await f.renewListedOAuthAccounts("owner-a", [account], new Set()), [account]);
  f.state.allowRate = false;
  assert.deepEqual(await renew(true), [account]);
  assert.equal(f.state.refreshCalls ?? 0, 0);

  f.state.allowRate = true;
  const [fresh] = await renew(true);
  assert.equal(f.state.refreshCalls, 1);
  assert.equal(fresh.id, account.id);
  assert.equal(fresh.status, "connected");
  assert.ok(Date.parse(fresh.token_expires_at) > Date.now());
  assert.equal(flows.canReadConnection(fresh, "outlook"), true);
  assert.deepEqual(Object.keys(fresh), Object.keys(account));
  assert.doesNotMatch(JSON.stringify(fresh), /encrypted|rotated|renewed|old-refresh/u);
});

test("uncertain token rotation is not replayed and cannot replace a newer reconnect", async () => {
  for (const failure of ["response", "disconnect", "reconnect"]) {
    const f = fixture();
    f.state.row.token_expires_at = new Date(Date.now() + 1000).toISOString();
    f.state.row.refresh_token_ciphertext = "old-refresh";
    const { id, updated_at } = f.state.row;
    if (failure === "response")
      f.state.fetchResponse = new Response("private error", { status: 500 });
    if (failure === "disconnect")
      f.state.onFetch = () => {
        f.state.row = { ...f.state.row, deleted_at: new Date().toISOString(), status: "revoked" };
      };
    if (failure === "reconnect")
      f.state.onFetch = () => {
        f.state.row = {
          ...f.state.row,
          updated_at: "new-reconnect",
          status: "connected",
          access_token_ciphertext: "new-connection-token",
        };
      };
    assert.equal(await f.refreshExpiringConnection("owner-a", id, updated_at), null);
    assert.equal(await f.refreshExpiringConnection("owner-a", id, updated_at), null);
    assert.equal(f.state.refreshCalls, 1);
    if (failure === "reconnect")
      assert.equal(f.state.row.access_token_ciphertext, "new-connection-token");
    if (failure === "response") assert.equal(f.state.row.status, "expired");
  }
});

function salesforceFixture() {
  const f = fixture();
  const profile = {
    active: true,
    organization_id: "00D000000000001",
    user_id: "005000000000001",
    urls: { query: "https://fixture.my.salesforce.com/services/data/v67.0/query" },
  };
  Object.assign(f.state.row, {
    provider_id: "salesforce",
    granted_scopes: ["api", "refresh_token", "openid"],
    access_token_ciphertext: `encrypted:${salesforceCredentials.packSalesforceCredential("old-token", profile)}`,
    refresh_token_ciphertext: "encrypted:old-refresh",
    token_expires_at: null,
  });
  f.state.onFetch = (url) =>
    url === salesforceCredentials.SALESFORCE_PROFILE_ENDPOINT
      ? Response.json(profile)
      : Response.json({ access_token: "renewed-token", scope: "api refresh_token openid" });
  return f;
}

test("retired Salesforce accounts cannot be discovered, refreshed or read through a stale binding", async () => {
  const f = salesforceFixture();
  const stale = await f.getConnectedToolContext("owner-a");
  f.state.configured = false;
  const context = await f.getConnectedToolContext("owner-a");
  assert.deepEqual(context.accounts, []);
  assert.deepEqual(context.tools, []);
  assert.deepEqual(
    (await f.getConnectedToolContext("owner-a", { connectorIds: ["salesforce"] })).accounts,
    [],
  );
  await assert.rejects(
    f.runConnectedTool(
      "owner-a",
      "salesforce_search",
      { account_id: f.state.row.id, query: "name", record_type: "contacts" },
      stale,
    ),
    /connection_changed_or_expired/,
  );
  assert.equal(
    await f.refreshExpiringConnection("owner-a", f.state.row.id, f.state.row.updated_at, true),
    null,
  );
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.reads, 0);
  assert.equal(f.state.refreshCalls ?? 0, 0);
});

test("Salesforce chat requires an explicit record type before reading or decrypting", async () => {
  const f = salesforceFixture();
  const context = await f.getConnectedToolContext("owner-a");
  assert.deepEqual(context.tools[0].function.parameters.required, [
    "account_id",
    "query",
    "record_type",
  ]);
  for (const record_type of [undefined, "User", "__proto__"])
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "salesforce_search",
        { account_id: f.state.row.id, query: "name", record_type },
        context,
      ),
      /invalid_salesforce_record_type/,
    );
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.reads, 0);
});

test("Salesforce refreshes only after a rejected read and pins the renewed identity for a single retry", async () => {
  const f = salesforceFixture();
  const context = await f.getConnectedToolContext("owner-a");
  assert.equal(f.state.refreshCalls ?? 0, 0);
  f.state.onRead = () => {
    if (f.state.reads === 1) throw new Error("connection_reauthorization_required");
  };
  const result = await f.runConnectedTool(
    "owner-a",
    "salesforce_search",
    { account_id: f.state.row.id, query: "name", record_type: "opportunities" },
    context,
  );
  assert.equal(result.results.length, 1);
  assert.equal(f.state.reads, 2);
  assert.equal(f.state.refreshCalls, 2, "one token exchange and one identity verification");
  const requests = f.calls.filter((call) => call[0] === "fetch");
  assert.equal(requests[0][1], "https://fixture.my.salesforce.com/services/oauth2/token");
  assert.equal(requests[0][2].body.get("refresh_token"), "old-refresh");
  assert.equal(f.state.row.token_expires_at, null);
  assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:old-refresh");
  const reads = f.calls.filter((call) => call[0] === "read");
  assert.equal(
    salesforceCredentials.unpackSalesforceCredential(reads[1][3]).access_token,
    "renewed-token",
  );
  assert.equal(reads[1][4].recordType, "opportunities");
  assert.equal(context.accounts[0].updated_at, f.state.row.updated_at);
  assert.equal("access_token_ciphertext" in context.accounts[0], false);
});

test("a repeated Salesforce rejection is not retried or reported as a successful read", async () => {
  const f = salesforceFixture();
  const context = await f.getConnectedToolContext("owner-a");
  f.state.onRead = () => {
    throw new Error("connection_reauthorization_required");
  };
  await assert.rejects(
    f.runConnectedTool(
      "owner-a",
      "salesforce_search",
      { account_id: f.state.row.id, query: "name", record_type: "accounts" },
      context,
    ),
    /connection_reauthorization_required/,
  );
  assert.equal(f.state.reads, 2);
  assert.equal(f.state.refreshCalls, 2);
  assert.equal(
    f.calls.filter((call) => call[0] === "integration_audit_events" && call[1] === "insert").length,
    0,
  );
});

for (const stage of ["onDecrypt", "onFetch"]) {
  test(`Salesforce ${stage} disconnect prevents token replacement or retried data`, async () => {
    const f = salesforceFixture();
    const context = await f.getConnectedToolContext("owner-a");
    f.state.onRead = () => {
      throw new Error("connection_reauthorization_required");
    };
    if (stage === "onDecrypt")
      f.state.onDecrypt = () => {
        if (f.state.row.status === "expired") f.state.row.deleted_at = "now";
      };
    else
      f.state.onFetch = () => {
        f.state.row = {
          ...f.state.row,
          status: "connected",
          updated_at: "reconnected",
          access_token_ciphertext: "new-owner-bound-credential",
        };
        return Response.json({ access_token: "must-not-store", scope: "api" });
      };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "salesforce_search",
        { account_id: f.state.row.id, query: "name", record_type: "contacts" },
        context,
      ),
      /connection_reauthorization_required/,
    );
    assert.equal(f.state.reads, 1);
    assert.equal(f.state.refreshCalls ?? 0, stage === "onDecrypt" ? 0 : 1);
    assert.doesNotMatch(f.state.row.access_token_ciphertext, /must-not-store/);
  });
}

test("forced Salesforce renewal cannot read another owner or a workspace credential", async () => {
  for (const patch of [
    { owner_id: "owner-b" },
    { workspace_id: "workspace-a" },
    { deleted_at: "now" },
  ]) {
    const f = salesforceFixture();
    Object.assign(f.state.row, patch);
    assert.equal(
      await f.refreshExpiringConnection("owner-a", f.state.row.id, f.state.row.updated_at, true),
      null,
    );
    assert.equal(f.state.decrypts, 0);
    assert.equal(f.state.refreshCalls ?? 0, 0);
  }
});

function notionFixture() {
  const f = fixture();
  Object.assign(f.state.row, {
    provider_id: "notion",
    granted_scopes: [],
    access_token_ciphertext: "encrypted:old-notion-access",
    refresh_token_ciphertext: "encrypted:old-notion-refresh",
    token_expires_at: null,
  });
  f.state.onFetch = () =>
    Response.json({
      access_token: "renewed-notion-access",
      refresh_token: "rotated-notion-refresh",
    });
  return f;
}

test("Notion renews a rejected read once with Basic JSON and retains the rotated pair", async () => {
  const f = notionFixture();
  const context = await f.getConnectedToolContext("owner-a");
  assert.equal(f.state.refreshCalls ?? 0, 0);
  f.state.onRead = () => {
    if (f.state.reads === 1) throw new Error("connection_reauthorization_required");
  };
  const result = await f.runConnectedTool(
    "owner-a",
    "notion_search",
    { account_id: f.state.row.id, query: "example" },
    context,
  );
  assert.equal(result.results.length, 1);
  assert.equal(f.state.reads, 2);
  assert.equal(f.state.refreshCalls, 1);
  const request = f.calls.find((call) => call[0] === "fetch");
  assert.equal(request[1], "https://api.notion.com/v1/oauth/token");
  assert.equal(request[2].headers["Content-Type"], "application/json");
  assert.equal(
    request[2].headers.Authorization,
    "Basic " + Buffer.from("fake-client:fake-secret").toString("base64"),
  );
  assert.deepEqual(JSON.parse(request[2].body), {
    grant_type: "refresh_token",
    refresh_token: "old-notion-refresh",
  });
  assert.equal(f.state.row.token_expires_at, null);
  assert.equal(f.state.row.access_token_ciphertext, "encrypted:renewed-notion-access");
  assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated-notion-refresh");
  assert.deepEqual(f.state.row.granted_scopes, []);
  const reads = f.calls.filter((call) => call[0] === "read");
  assert.equal(reads[0][3], "old-notion-access");
  assert.equal(reads[1][3], "renewed-notion-access");
  assert.equal(context.accounts[0].updated_at, f.state.row.updated_at);
  assert.doesNotMatch(JSON.stringify(context), /renewed-notion-access|rotated-notion-refresh/);
});

test("a second Notion rejection stops without another refresh or success audit", async () => {
  const f = notionFixture();
  const context = await f.getConnectedToolContext("owner-a");
  f.state.onRead = () => {
    throw new Error("connection_reauthorization_required");
  };
  await assert.rejects(
    f.runConnectedTool(
      "owner-a",
      "notion_search",
      { account_id: f.state.row.id, query: "example" },
      context,
    ),
    /connection_reauthorization_required/,
  );
  assert.equal(f.state.reads, 2);
  assert.equal(f.state.row.status, "expired");
  assert.equal(
    await f.refreshExpiringConnection("owner-a", f.state.row.id, f.state.row.updated_at, true),
    null,
  );
  assert.equal(f.state.refreshCalls, 1);
  assert.equal(
    f.calls.filter((call) => call[0] === "integration_audit_events" && call[1] === "insert").length,
    0,
  );
});

test("a revoked or disabled binding during renewed token decryption blocks the retry", async () => {
  for (const change of ["revoked", "lockdown", "disabled"]) {
    const f = notionFixture();
    const context = await f.getConnectedToolContext("owner-a");
    f.state.onRead = () => {
      if (f.state.reads === 1) throw new Error("connection_reauthorization_required");
    };
    f.state.onDecrypt = () => {
      if (f.state.row.access_token_ciphertext !== "encrypted:renewed-notion-access") return;
      if (change === "revoked") f.state.row.status = "revoked";
      if (change === "lockdown") f.state.lockdown = true;
      if (change === "disabled") f.state.configured = false;
    };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "notion_search",
        { account_id: f.state.row.id, query: "example" },
        context,
      ),
      change === "lockdown" ? /lockdown_mode/ : /connection_changed_or_expired/,
    );
    assert.equal(f.state.refreshCalls, 1);
    assert.equal(f.state.reads, 1);
  }
});

test("a failed retry preserves concurrent changes and grants rejected for other reasons", async () => {
  for (const [change, message] of [
    [{ updated_at: "reconnected" }, "connection_reauthorization_required"],
    [{ access_token_ciphertext: "replaced" }, "connection_reauthorization_required"],
    [{ deleted_at: "now" }, "connection_reauthorization_required"],
    [{ status: "revoked" }, "connection_reauthorization_required"],
    [{}, "connection_permission_required"],
    [{}, "connection_rate_limited"],
    [{}, "connection_read_failed"],
  ]) {
    const f = notionFixture();
    const context = await f.getConnectedToolContext("owner-a");
    let beforeFailure;
    f.state.onRead = () => {
      if (f.state.reads === 1) throw new Error("connection_reauthorization_required");
      Object.assign(f.state.row, change);
      beforeFailure = { ...f.state.row };
      throw new Error(message);
    };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "notion_search",
        { account_id: f.state.row.id, query: "example" },
        context,
      ),
      (error) =>
        error.message === (Object.keys(change).length ? "connection_changed_or_expired" : message),
    );
    assert.equal(f.state.reads, 2);
    assert.equal(f.state.refreshCalls, 1);
    assert.deepEqual(f.state.row, beforeFailure);
  }
});

test("Notion permission, rate-limit and ordinary provider errors never rotate tokens", async () => {
  for (const message of [
    "connection_permission_required",
    "connection_rate_limited",
    "connection_read_failed",
  ]) {
    const f = notionFixture();
    const context = await f.getConnectedToolContext("owner-a");
    f.state.onRead = () => {
      throw new Error(message);
    };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "notion_search",
        { account_id: f.state.row.id, query: "example" },
        context,
      ),
      (error) => error.message === message,
    );
    assert.equal(f.state.reads, 1);
    assert.equal(f.state.refreshCalls ?? 0, 0);
    assert.equal(f.state.row.access_token_ciphertext, "encrypted:old-notion-access");
  }
});

test("concurrent rejected Notion reads claim only one token rotation", async () => {
  const f = notionFixture();
  const contexts = [
    await f.getConnectedToolContext("owner-a"),
    await f.getConnectedToolContext("owner-a"),
  ];
  f.state.onRead = () => {
    const read = f.calls.filter((call) => call[0] === "read").at(-1);
    if (read[3] === "old-notion-access") throw new Error("connection_reauthorization_required");
  };
  const results = await Promise.allSettled(
    contexts.map((context) =>
      f.runConnectedTool(
        "owner-a",
        "notion_search",
        { account_id: f.state.row.id, query: "example" },
        context,
      ),
    ),
  );
  assert.equal(f.state.refreshCalls, 1);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated-notion-refresh");
});

test("a missing Notion rotation token fails closed and is not exchanged twice", async () => {
  const f = notionFixture();
  const context = await f.getConnectedToolContext("owner-a");
  f.state.onRead = () => {
    throw new Error("connection_reauthorization_required");
  };
  f.state.onFetch = () => Response.json({ access_token: "must-not-store" });
  await assert.rejects(
    f.runConnectedTool(
      "owner-a",
      "notion_search",
      { account_id: f.state.row.id, query: "example" },
      context,
    ),
    /connection_reauthorization_required/,
  );
  assert.equal(f.state.reads, 1);
  assert.equal(f.state.refreshCalls, 1);
  assert.equal(f.state.row.status, "expired");
  assert.equal(f.state.row.access_token_ciphertext, "encrypted:old-notion-access");
  assert.equal(
    await f.refreshExpiringConnection("owner-a", f.state.row.id, f.state.row.updated_at, true),
    null,
  );
  assert.equal(f.state.refreshCalls, 1);
});

test("Notion disconnect, reconnect and Lockdown changes during rotation withhold results", async () => {
  for (const change of ["disconnect", "reconnect", "lockdown", "disabled"]) {
    const f = notionFixture();
    const context = await f.getConnectedToolContext("owner-a");
    f.state.onRead = () => {
      throw new Error("connection_reauthorization_required");
    };
    f.state.onFetch = () => {
      if (change === "disconnect") f.state.row.deleted_at = "now";
      if (change === "reconnect")
        Object.assign(f.state.row, {
          status: "connected",
          updated_at: "new-reconnect",
          access_token_ciphertext: "new-owner-bound-credential",
        });
      if (change === "lockdown") f.state.lockdown = true;
      if (change === "disabled") f.state.configured = false;
      return Response.json({
        access_token: "must-not-store",
        refresh_token: "must-not-store-refresh",
      });
    };
    await assert.rejects(
      f.runConnectedTool(
        "owner-a",
        "notion_search",
        { account_id: f.state.row.id, query: "example" },
        context,
      ),
      /connection_reauthorization_required/,
    );
    assert.equal(f.state.reads, 1);
    assert.equal(f.state.refreshCalls, 1);
    assert.doesNotMatch(f.state.row.access_token_ciphertext, /must-not-store/);
    assert.doesNotMatch(f.state.row.refresh_token_ciphertext, /must-not-store/);
  }
});

test("forced Notion renewal cannot access another owner, workspace or deleted account", async () => {
  for (const patch of [
    { owner_id: "owner-b" },
    { workspace_id: "workspace-a" },
    { deleted_at: "now" },
  ]) {
    const f = notionFixture();
    Object.assign(f.state.row, patch);
    assert.equal(
      await f.refreshExpiringConnection("owner-a", f.state.row.id, f.state.row.updated_at, true),
      null,
    );
    assert.equal(f.state.decrypts, 0);
    assert.equal(f.state.refreshCalls ?? 0, 0);
  }
});

test("Gamma rotates a credential only for the same scope, user, and workspace", async () => {
  for (const [oldScope, scope, workspaceId] of [
    ["gamma:read", "gamma:read", "workspace_2"],
    ["generate", "generate", "workspace_2"],
    ["gamma:read", "generate", "workspace_2"],
    ["generate", "gamma:read", "workspace_2"],
    ["gamma:read", "gamma:read", "unexpected_workspace"],
  ]) {
    const f = fixture();
    Object.assign(f.state.row, {
      provider_id: "gamma",
      provider_account_id: "workspace_2:user_1",
      granted_scopes: [oldScope],
      refresh_token_ciphertext: "encrypted:old-refresh",
      token_expires_at: new Date(Date.now() + 1000).toISOString(),
    });
    f.state.onFetch = (url, init) => {
      if (url === "https://auth.gamma.app/oauth/token") {
        assert.equal(init.body.get("refresh_token"), "old-refresh");
        return Response.json({
          access_token: "renewed",
          refresh_token: "rotated",
          scope,
          expires_in: 3600,
        });
      }
      assert.equal(url, "https://public-api.gamma.app/v1.0/me");
      assert.equal(init.headers.Authorization, "Bearer renewed");
      return Response.json({ userId: "user_1", workspaceId });
    };
    const { id, updated_at } = f.state.row;
    const refreshed = await f.refreshExpiringConnection("owner-a", id, updated_at);
    if (workspaceId === "workspace_2" && oldScope === scope) {
      assert.ok(refreshed);
      assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:rotated");
      assert.equal(f.state.row.access_token_ciphertext, "encrypted:renewed");
    } else {
      assert.equal(refreshed, null);
      assert.equal(f.state.row.status, "expired");
      assert.equal(f.state.row.refresh_token_ciphertext, "encrypted:old-refresh");
    }
  }
});
