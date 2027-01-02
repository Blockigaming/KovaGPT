import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

import { stagingCheckoutConfiguration } from "../../src/lib/staging-checkout.mjs";

const source = await readFile("src/utils/payments.functions.ts", "utf8");
const compiled = ts.transpileModule(
  source.replace(/^import[\s\S]*?;\n/gmu, "").replace(/^export /gmu, ""),
  {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  },
).outputText;
const owner = "11111111-1111-4111-8111-111111111111";

function fixture({ apple = true, error = false } = {}) {
  const calls = [];
  const builder = {
    middleware() {
      return this;
    },
    validator() {
      return this;
    },
    handler(fn) {
      return fn;
    },
  };
  const context = {
    stagingCheckoutConfiguration,
    process: { env: {} },
    URL,
    Date,
    AbortSignal,
    console: { error() {} },
    createServerFn: () => builder,
    requireSupabaseAuth: {},
    supabaseAdmin: {},
    BILLING_ENV: "live",
    BILLING_PLANS: {},
    monthlyIntroBillingEnabled: () => false,
    BillingPolicyError: class extends Error {},
    resolveBillingPlan: () => ({ livePriceId: "price_fixture", tier: "plus" }),
    appleStoreSubscriptionSummary: async (_admin, userId) => {
      calls.push(["apple", userId]);
      if (error) throw new Error("provider validation unavailable");
      return apple ? { managedByApple: true } : null;
    },
    createStripeClient: () => ({
      billingPortal: {
        sessions: {
          create: async () => {
            calls.push(["portal"]);
            return { url: "https://billing.stripe.com/p/session/fixture" };
          },
        },
      },
    }),
    parseAllowedBillingPortalUrl: (url) => url,
    billingReturnUrls: () => ({ portal: "https://kovagpt.com/settings/subscription" }),
  };
  vm.runInNewContext(
    compiled +
      "\nresolvePortalCustomer=async()=> 'cus_fixture';globalThis.subject={createCheckoutSession,createPortalSession};",
    context,
  );
  return { ...context.subject, calls };
}

test("web Checkout refuses an existing Apple subscription before scanning Stripe or creating charges", async () => {
  const f = fixture();
  const result = await f.createCheckoutSession({
    data: { priceId: "price_fixture" },
    context: {
      userId: owner,
      claims: { email: "fixture@example.com" },
      supabase: { from: () => assert.fail("an Apple subscriber reached Stripe creation") },
    },
  });
  assert.match(result.error, /billed by Apple/u);
  assert.deepEqual(f.calls, [["apple", owner]]);
});

test("an unverifiable Apple status blocks new payment attempts without disclosing the provider error", async () => {
  const f = fixture({ error: true });
  const result = await f.createCheckoutSession({
    data: { priceId: "price_fixture" },
    context: {
      userId: owner,
      claims: {},
      supabase: { from: () => assert.fail("unverified status reached Stripe") },
    },
  });
  assert.equal(result.error, "Checkout is unavailable right now. Try again.");
  assert(!JSON.stringify(result).includes("provider validation"));
});

test("Apple subscriber cannot initiate a Stripe plan change but retains access to past Stripe invoices", async () => {
  const f = fixture();
  const change = await f.createPortalSession({
    data: { priceId: "price_fixture" },
    context: { userId: owner },
  });
  assert.match(change.error, /billed by Apple/u);
  assert(!f.calls.some((entry) => entry[0] === "portal"));
  const history = await f.createPortalSession({ data: {}, context: { userId: owner } });
  assert.equal(history.url, "https://billing.stripe.com/p/session/fixture");
  assert(f.calls.some((entry) => entry[0] === "portal"));
});
