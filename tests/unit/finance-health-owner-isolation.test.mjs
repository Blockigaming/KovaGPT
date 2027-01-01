import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { opaqueFinanceId } from "../../src/finances/plaid-webhook.server.mjs";
import { readFinanceSnapshot } from "../../src/finances/finance-read.server.mjs";
import { readHealthSummary } from "../../src/health/health-read.server.mjs";
import { HEALTH_PROVIDERS } from "../../src/health/providers.mjs";

const owner = "00000000-0000-4000-8000-000000000001";
const stranger = "00000000-0000-4000-8000-000000000002";
function fixture() {
  const state = {
    lockdown: false,
    session: true,
    configured: true,
    decrypts: 0,
    network: [],
    calls: [],
    receipts: new Map(),
    dbError: false,
    auditError: false,
    writeTargets: new Set(),
  };
  const finance = {
    id: opaqueFinanceId("plaid-item", "fixture-item"),
    owner_id: owner,
    provider: "plaid",
    country: "US",
    status: "connected",
    deleted_at: null,
    item_reference_ciphertext: "finance-ciphertext",
  };
  const health = {
    id: "00000000-0000-4000-8000-000000000003",
    owner_id: owner,
    provider_id: "oura",
    workspace_id: null,
    status: "connected",
    deleted_at: null,
    updated_at: "version-1",
    token_expires_at: null,
    granted_scopes: ["daily"],
    access_token_ciphertext: "health-ciphertext",
  };
  state.finance = finance;
  state.health = health;
  const db = {
    from(table) {
      const filters = [];
      let operation, payload, columns;
      const finish = async () => {
        state.calls.push({ table, filters: [...filters], operation });
        if (state.dbError) return { data: null, error: { code: "backend_unavailable" } };
        if (["insert", "upsert"].includes(operation)) {
          await state.onAudit?.();
          if (state.auditError) return { data: null, error: { code: "backend_unavailable" } };
          if (payload.id && !state.receipts.has(payload.id))
            state.receipts.set(payload.id, payload);
          return { data: payload, error: null };
        }
        const row = table === "financial_connections" ? state.finance : state.health;
        const data = row && filters.every(([key, value]) => row[key] === value) ? { ...row } : null;
        if (operation === "delete" && data) state.finance = null;
        return { data: columns === "id" ? (data ? [{ id: data.id }] : []) : data, error: null };
      };
      const chain = {
        select(value) {
          columns = value;
          return chain;
        },
        eq(key, value) {
          filters.push([key, value]);
          return chain;
        },
        is(key, value) {
          filters.push([key, value]);
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        insert(value) {
          operation = "insert";
          payload = value;
          return chain;
        },
        upsert(value) {
          operation = "upsert";
          payload = value;
          return chain;
        },
        delete() {
          operation = "delete";
          return chain;
        },
        maybeSingle: finish,
        single: finish,
        then(resolve, reject) {
          return finish().then(resolve, reject);
        },
      };
      return chain;
    },
  };
  const requestPlaid = async (path, body) => {
    state.network.push([path, body]);
    await state.onNetwork?.();
    if (state.providerError) throw new Error("plaid_503");
    if (path === "/item/webhook/update")
      return { item: { item_id: "fixture-item", webhook: body.webhook } };
    if (path === "/accounts/get")
      return { accounts: [{ account_id: "a", name: "Checking", balances: { current: 100 } }] };
    if (path === "/transactions/get") return { transactions: [], total_transactions: 0 };
    return { request_id: "fixture-request" };
  };
  const modules = {
    "@/lib/lockdown-policy.mjs": {
      assertLockdownAllows: async () => {
        if (state.lockdown) throw new Error("lockdown");
      },
    },
    "@/lib/distributed-rate-limit.server": {
      consumeApplicationRateLimit: async () => ({ allowed: !state.rateLimited }),
    },
    "@/lib/connector-write-policy.server": {
      connectorWriteAllowed: async (userId, connector, id) => {
        assert.equal(connector, "plaid");
        return state.writeTargets.has(`${userId}:${id}`);
      },
      saveConnectorWritePreference: async (userId, connector, id, enabled) => {
        assert.equal(connector, "plaid");
        const key = `${userId}:${id}`;
        if (enabled) state.writeTargets.add(key);
        else state.writeTargets.delete(key);
      },
    },
    "@/integrations/credential-vault.server": {
      decryptCredential: async (ciphertext) => {
        state.decrypts++;
        return ciphertext === "health-ciphertext"
          ? "health-token"
          : JSON.stringify({ item_id: "fixture-item", access_token: "access-production-fixture" });
      },
      encryptCredential: async (value) => `encrypted:${value}`,
    },
    "./plaid-request.server.mjs": {
      requestPlaid,
      financeCountry: (country) => country,
      financeLinkRequest: () => ({ webhook: "https://kovagpt.com/api/finances/webhook" }),
      plaidConfiguration: () => ({ mode: "production" }),
    },
    "./plaid-webhook.server.mjs": { opaqueFinanceId },
    "./finance-read.server.mjs": { readFinanceSnapshot },
    "./providers.mjs": { HEALTH_PROVIDERS },
    "@/integrations/oauth-providers.server": {
      configuredOAuthProviders: () => (state.configured ? [{ id: "oura" }] : []),
    },
    "@/integrations/connected-tools.server": { refreshExpiringConnection: async () => null },
    "./oura-analytics.server.mjs": {
      readOuraAnalytics: async (_scopes, _token, ensure) => {
        state.network.push("https://api.ouraring.com/v2/usercollection/daily_activity");
        await state.onNetwork?.();
        await ensure();
        return { metrics: {} };
      },
    },
    "./health-read.server.mjs": {
      readHealthSummary: (provider, scopes, token, ensure) =>
        readHealthSummary(provider, scopes, token, ensure, async (url) => {
          state.network.push(url);
          await state.onNetwork?.();
          return Response.json({ data: [{ day: "2026-10-30", score: 80 }] });
        }),
    },
  };
  modules["./credential-vault.server"] = modules["@/integrations/credential-vault.server"];
  const env = {
    ...process.env,
    CONNECTOR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
  };
  function load(path) {
    const exported = {};
    const source = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    new Function("exports", "require", "process", source)(
      exported,
      (id) => {
        assert.ok(Object.hasOwn(modules, id), id);
        return modules[id];
      },
      { env },
    );
    return exported;
  }
  const caller = (userId = owner) => ({
    userId,
    supabaseAdmin: db,
    revalidateSession: async () => state.session,
  });
  const financeModule = load("src/finances/plaid.server.ts");
  const healthModule = load("src/health/health-accounts.server.ts");
  modules["./oauth-providers.server"] = modules["@/integrations/oauth-providers.server"];
  modules["@/finances/plaid.server"] = financeModule;
  modules["@/health/health-accounts.server"] = healthModule;
  return {
    state,
    caller,
    db,
    finance: financeModule,
    health: healthModule,
    env,
    chat: load("src/integrations/sensitive-chat-reads.server.ts"),
  };
}

test("foreign finance and health accounts cannot reach decryption or any provider", async () => {
  const f = fixture();
  await assert.rejects(
    () => f.finance.readFinanceConnection(f.caller(stranger), f.state.finance.id),
    /finance_connection_not_found/,
  );
  await assert.rejects(
    () => f.finance.disconnectFinanceConnection(f.caller(stranger), f.state.finance.id),
    /finance_connection_not_found/,
  );
  await assert.rejects(
    () => f.health.readHealthAccount(f.caller(stranger), f.state.health.id),
    /health_account_unavailable/,
  );
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.network.length, 0);
  for (const call of f.state.calls)
    assert.ok(call.filters.some(([key, value]) => key === "owner_id" && value === stranger));
});
test("Lockdown, rate protection, and an expired session stop both sensitive data domains", async () => {
  for (const field of ["lockdown", "rateLimited", "session"]) {
    const f = fixture();
    f.state[field] = field !== "session";
    await assert.rejects(() => f.finance.readFinanceConnection(f.caller(), f.state.finance.id));
    await assert.rejects(() => f.health.readHealthAccount(f.caller(), f.state.health.id));
    assert.equal(f.state.network.length, 0);
    assert.equal(f.state.decrypts, 0);
  }
});
test("provider reads are discarded if account access changes during the network call", async () => {
  for (const domain of ["finance", "health"]) {
    const f = fixture();
    f.state.onNetwork = () => {
      f.state[domain].status = "revoked";
    };
    if (domain === "finance")
      await assert.rejects(
        () => f.finance.readFinanceConnection(f.caller(), f.state.finance.id),
        /finance_connection_changed/,
      );
    else
      await assert.rejects(
        () => f.health.readHealthAccount(f.caller(), f.state.health.id),
        /health_binding_changed/,
      );
    assert.equal(f.state.network.length, 1);
  }
});
test("a failed audit cannot return finance or health results", async () => {
  const f = fixture();
  f.state.auditError = true;
  await assert.rejects(
    () => f.finance.readFinanceConnection(f.caller(), f.state.finance.id),
    /finance_audit_unavailable/,
  );
  await assert.rejects(
    () => f.health.readHealthAccount(f.caller(), f.state.health.id),
    /health_audit_unavailable/,
  );
});
test("Plaid webhook writes use the owned opted-in Item and fixed webhook target", async () => {
  const f = fixture();
  const { id } = f.state.finance;
  await assert.rejects(
    () => f.finance.restorePlaidWebhook(f.caller(), id),
    /finance_maintenance_required/u,
  );
  await assert.rejects(
    () => f.finance.setPlaidMaintenance(f.caller(stranger), id, false),
    /finance_connection_not_found/u,
  );
  f.state.writeTargets.add(`${stranger}:${id}`);
  await assert.rejects(
    () => f.finance.restorePlaidWebhook(f.caller(stranger), id),
    /finance_connection_not_found/u,
  );
  assert.equal(f.state.decrypts, 0);
  assert.deepEqual(f.state.network, []);
  f.state.writeTargets.add(`${owner}:${id}`);
  assert.deepEqual(await f.finance.restorePlaidWebhook(f.caller(), id), { restored: true });
  assert.deepEqual(f.state.network, [
    [
      "/item/webhook/update",
      {
        access_token: "access-production-fixture",
        webhook: "https://kovagpt.com/api/finances/webhook",
      },
    ],
  ]);
  await f.finance.setPlaidMaintenance(f.caller(), id, false);
  await assert.rejects(
    () => f.finance.restorePlaidWebhook(f.caller(), id),
    /finance_maintenance_required/u,
  );
  assert.equal(f.state.network.length, 1);
});

test("disconnect retains the finance credential until Plaid confirms removal", async () => {
  const f = fixture();
  f.state.providerError = true;
  await assert.rejects(
    () => f.finance.disconnectFinanceConnection(f.caller(), f.state.finance.id),
    /plaid_503/,
  );
  assert.equal(f.state.finance.status, "connected");
  assert.equal(
    f.state.calls.some((call) => call.operation === "delete"),
    false,
  );
  f.state.providerError = false;
  assert.deepEqual(await f.finance.disconnectFinanceConnection(f.caller(), f.state.finance.id), {
    disconnected: true,
  });
  assert.equal(f.state.finance, null);
});
test("verified finance notification receipts are durable, deduplicated, and exclude raw Item IDs and tokens", async () => {
  const f = fixture();
  const event = {
    itemId: "fixture-item",
    type: "TRANSACTIONS",
    code: "SYNC_UPDATES_AVAILABLE",
    bodyHash: "a".repeat(64),
  };
  f.state.auditError = true;
  await assert.rejects(
    () => f.finance.persistFinanceWebhook(f.db, event),
    /finance_webhook_store_unavailable/,
  );
  assert.equal(f.state.receipts.size, 0);
  f.state.auditError = false;
  assert.deepEqual(await f.finance.persistFinanceWebhook(f.db, event), { received: true });
  await f.finance.persistFinanceWebhook(f.db, event);
  assert.equal(f.state.receipts.size, 1);
  const receipt = [...f.state.receipts.values()][0];
  assert.equal(receipt.owner_id, owner);
  assert.doesNotMatch(
    JSON.stringify(receipt),
    /fixture-item|access-production-fixture|finance-ciphertext/,
  );
});
test("unknown or removed Plaid Items never fetch financial data", async () => {
  const f = fixture();
  assert.deepEqual(
    await f.finance.persistFinanceWebhook(f.db, {
      itemId: "unknown",
      type: "ITEM",
      code: "ERROR",
      bodyHash: "b".repeat(64),
    }),
    { received: true, ignored: true },
  );
  assert.equal(f.state.decrypts, 0);
  assert.equal(f.state.network.length, 0);
  f.state.dbError = true;
  await assert.rejects(
    () => f.finance.persistFinanceWebhook(f.db, { itemId: "unknown" }),
    /finance_webhook_store_unavailable/,
  );
});

test("temporary chat snapshots use an explicit provider command and refuse disabled or unrelated accounts", async () => {
  const { caller, chat, env, state } = fixture();
  assert.equal(chat.sensitiveChatProvider("Could you mention /oura sleep?"), undefined);
  assert.equal(chat.sensitiveChatProvider("/oura Compare my sleep"), "oura");
  assert.equal(chat.sensitiveChatProvider("/finances How much did I spend?"), "finances");
  env.KOVA_OURA_CHAT_READ_ENABLED = "false";
  await assert.rejects(
    chat.readSensitiveChatSnapshot(caller(), "oura"),
    /connector_chat_unavailable/,
  );
  env.KOVA_OURA_CHAT_READ_ENABLED = "true";
  env.KOVA_PLAID_CHAT_READ_ENABLED = "true";
  for (const provider of ["oura", "finances"]) {
    const result = await chat.readSensitiveChatSnapshot(caller(stranger), provider);
    assert.equal(result.error, "connector_not_linked");
  }
  assert.equal(state.network.length, 0);

  const health = await chat.readSensitiveChatSnapshot(caller(), "oura");
  assert.equal(health.provider, "oura");
  assert.ok(health.summaries.length > 0);

  const finance = await chat.readSensitiveChatSnapshot(caller(), "finances");
  assert.equal(finance.accounts[0].current, 100);
  assert.ok(!JSON.stringify(finance).includes("Checking"));
  assert.ok(!Object.hasOwn(finance.accounts[0], "id"));
  state.session = false;
  await assert.rejects(
    chat.readSensitiveChatSnapshot(caller(), "finances"),
    /finance_session_expired/,
  );
});
