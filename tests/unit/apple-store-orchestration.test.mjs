import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = await readFile("src/lib/apple-store.server.ts", "utf8");
const compiled = ts.transpileModule(
  source.replace(/^import[\s\S]*?;\n/gmu, "").replace(/^export /gmu, ""),
  {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  },
).outputText;
const user = "11111111-1111-4111-8111-111111111111";
const token = "22222222-2222-4222-8222-222222222222";
const config = { environment: "Production", plus: "fixture.plus", pro: "fixture.pro" };
const subscription = {
  originalTransactionId: "100",
  environment: "Production",
  status: 1,
  expiresAt: new Date(Date.now() + 86400_000).toISOString(),
  checkedAt: new Date().toISOString(),
  tier: "plus",
  revoked: false,
};

function fixture(overrides = {}) {
  const calls = [];
  const owner = { userId: user, accountToken: token, subscriptions: [subscription] };
  const observation = {
    originalTransactionId: "100",
    transactionId: "200",
    accountToken: token,
    environment: "Production",
    productId: "fixture.plus",
    tier: "plus",
    status: 1,
    expiresAt: subscription.expiresAt,
    revoked: false,
    signedAt: new Date().toISOString(),
  };
  const values = {
    apple_store_account_context: owner,
    apple_store_refresh_context: [owner],
    apple_store_next_observation: 17,
    apple_store_apply_subscription: true,
    apple_store_owner: user,
    user_subscription_summary: { activeSubscriptionCount: 0, billingConflict: false },
    effective_user_plan_tier: "plus",
    ...overrides.values,
  };
  const client = {
    rpc: (name, args) => ({
      abortSignal: async (signal) => {
        assert(signal instanceof AbortSignal);
        calls.push({ name, args });
        if (overrides.fail === name)
          return { error: new Error("private database error"), data: null };
        return { data: values[name], error: null };
      },
    }),
  };
  const context = {
    AbortSignal,
    Date,
    loose: (c) => c,
    appleStoreConfig: () => (overrides.disabled ? null : config),
    reconcileAppleStoreTransaction: async (input) => {
      calls.push({ name: "verify", args: input });
      if (overrides.reject) throw new Error("fixture verification failed");
      return observation;
    },
    verifyAppleStoreNotification: async () =>
      overrides.unknownNotification ? null : { accountToken: token, originalTransactionId: "100" },
  };
  vm.runInNewContext(
    compiled +
      "\nglobalThis.subject={appleStoreCatalog,refreshAppleEntitlements,syncAppleStorePurchase,processAppleStoreNotification,appleStoreSubscriptionSummary};",
    context,
  );
  return { ...context.subject, client, calls, values, owner };
}

test("disabled StoreKit leaves existing Stripe entitlement and summary calls independent", async () => {
  const f = fixture({ disabled: true });
  await f.refreshAppleEntitlements(f.client, user);
  assert.equal(await f.appleStoreSubscriptionSummary(f.client, user), null);
  assert.equal((await f.appleStoreCatalog(f.client, user)).enabled, false);
  assert.deepEqual(f.calls, []);
});

test("fresh subscriptions need no provider request; stale subscriptions refresh with account-bound sequence first", async () => {
  const f = fixture();
  await f.refreshAppleEntitlements(f.client, user);
  assert.deepEqual(
    f.calls.map((c) => c.name),
    ["apple_store_refresh_context"],
  );
  f.owner.subscriptions = [
    { ...subscription, checkedAt: new Date(Date.now() - 11 * 60_000).toISOString() },
  ];
  f.calls.length = 0;
  await f.refreshAppleEntitlements(f.client, user);
  assert.deepEqual(
    f.calls.map((c) => c.name),
    [
      "apple_store_refresh_context",
      "apple_store_next_observation",
      "verify",
      "apple_store_apply_subscription",
    ],
  );
  assert.equal(f.calls[2].args.accountToken, token);
  assert.equal(f.calls[2].args.originalTransactionId, "100");
  assert.equal(f.calls[3].args.p_user_id, user);
  assert.equal(f.calls[3].args.p_observation, 17);
});

test("provider failures cannot write or acknowledge an entitlement", async () => {
  const f = fixture({ reject: true });
  await assert.rejects(
    f.syncAppleStorePurchase(f.client, user, "200"),
    /fixture verification failed/u,
  );
  assert(!f.calls.some((c) => c.name === "apple_store_apply_subscription"));
  for (const fail of [
    "apple_store_account_context",
    "apple_store_next_observation",
    "apple_store_apply_subscription",
  ]) {
    const broken = fixture({ fail });
    await assert.rejects(
      broken.syncAppleStorePurchase(broken.client, user, "200"),
      /apple_store_unavailable/u,
    );
  }
});

test("transaction reconciliation uses persisted account token and exact authenticated owner", async () => {
  const f = fixture();
  assert.equal((await f.syncAppleStorePurchase(f.client, user, "200")).ok, true);
  assert.deepEqual(
    f.calls.map((c) => c.name),
    [
      "apple_store_account_context",
      "apple_store_next_observation",
      "verify",
      "apple_store_apply_subscription",
      "effective_user_plan_tier",
    ],
  );
  f.owner.userId = token;
  await assert.rejects(
    f.syncAppleStorePurchase(f.client, user, "200"),
    /apple_store_account_mismatch/u,
  );
});

test("catalog prevents Apple, Stripe, and inherited-plan double purchases", async () => {
  for (const kind of ["apple", "stripe", "inherited", "conflict", "free"]) {
    const f = fixture();
    if (kind !== "apple") f.owner.subscriptions = [];
    f.values.effective_user_plan_tier = ["apple", "inherited"].includes(kind) ? "pro" : "free";
    f.values.user_subscription_summary = {
      activeSubscriptionCount: kind === "stripe" ? 1 : 0,
      billingConflict: kind === "conflict",
    };
    const catalog = await f.appleStoreCatalog(f.client, user);
    assert.equal(catalog.purchaseAllowed, kind === "free", kind);
    assert.equal(catalog.managedByApple, kind === "apple", kind);
  }
});

test("Apple notification replays cause a fresh authoritative status check and never consume event claims directly", async () => {
  const f = fixture();
  await f.processAppleStoreNotification(f.client, "fixture-signed-payload");
  assert.deepEqual(
    f.calls.map((c) => c.name),
    [
      "apple_store_owner",
      "apple_store_next_observation",
      "verify",
      "apple_store_apply_subscription",
    ],
  );
  assert.equal(f.calls[2].args.originalTransactionId, "100");
  assert.equal(f.calls[3].args.p_observation, 17);
  f.values.apple_store_owner = null;
  f.calls.length = 0;
  await f.processAppleStoreNotification(f.client, "fixture-signed-payload");
  assert.deepEqual(
    f.calls.map((c) => c.name),
    ["apple_store_owner"],
  );
});

test("an aborted purchase cannot commit after remote verification completes", async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(f.syncAppleStorePurchase(f.client, user, "200", controller.signal));
  assert(!f.calls.some((c) => c.name === "apple_store_apply_subscription"));
});
