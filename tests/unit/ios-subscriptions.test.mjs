import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = ts.transpileModule(readFileSync("src/lib/ios-subscriptions.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const owner = "f1111111-1111-4111-8111-111111111111";
const other = "f2222222-2222-4222-8222-222222222222";
const token = "f3333333-3333-4333-8333-333333333333";
const product = "fixture.kova.plus";
const tx = { transactionId: "12345", productId: product, accountToken: token };
const price = {
  id: product,
  name: "Plus",
  description: "Fixture",
  displayPrice: "$0.01",
  periodUnit: "month",
  periodValue: 1,
};
const configured = {
  enabled: true,
  accountToken: token,
  products: [{ id: product, tier: "plus" }],
  purchaseAllowed: true,
  managedByApple: false,
  tier: "free",
};
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture(options = {}) {
  const calls = [];
  const exports = {};
  const window = new EventTarget();
  let catalog = { ...configured, ...(options.catalog ?? {}) };
  let postStatus = options.postStatus ?? 200;
  const bridge = {
    postMessage: async (body) => {
      calls.push(["native", JSON.parse(JSON.stringify(body))]);
      if (body.action === "products") return { products: [price] };
      if (body.action === "current") return { transactions: [] };
      if (body.action === "restore") return { transactions: options.restore ?? [tx] };
      if (body.action === "purchase")
        return options.purchase ? options.purchase() : { status: "purchased", ...tx };
      return { ok: true };
    },
  };
  window.webkit = { messageHandlers: { kovaStoreKit: bridge } };
  vm.runInNewContext(source, {
    exports,
    window,
    Error,
    AbortController,
    crypto: webcrypto,
    Event,
    require(name) {
      assert.equal(name, "./auth-fetch");
      return {
        fetchWithTimeoutAuthenticated: async (url, init) => {
          calls.push([
            "http",
            url,
            {
              ...init,
              signal: undefined,
              headers: { ...init.headers },
              body: init.body ? JSON.parse(init.body) : undefined,
            },
          ]);
          if (init.method === "POST") {
            if (postStatus === 200)
              catalog = { ...catalog, purchaseAllowed: false, managedByApple: true, tier: "plus" };
            return Response.json({ ok: postStatus === 200, tier: "plus" }, { status: postStatus });
          }
          return Response.json(catalog);
        },
      };
    },
  });
  return {
    ...exports,
    calls,
    window,
    setCatalog(value) {
      catalog = { ...catalog, ...value };
    },
    setPostStatus(value) {
      postStatus = value;
    },
  };
}
async function ready(f) {
  for (let n = 0; n < 50; n++) {
    await tick();
    if (!f.getIOSBillingState().busy && f.getIOSBillingState().status !== "loading") return;
  }
  assert.fail("subscription state did not settle");
}
const nativeCalls = (f, action) =>
  f.calls.filter(([kind, body]) => kind === "native" && body.action === action);
const posts = (f) => f.calls.filter(([kind, , init]) => kind === "http" && init.method === "POST");

test("subscription startup reads current entitlements without purchase or restore prompts", async () => {
  const f = fixture();
  const cleanup = f.bindIOSSubscriptions(owner);
  await ready(f);
  assert.equal(f.getIOSBillingState().status, "ready");
  assert.equal(nativeCalls(f, "current").length, 1);
  assert.equal(nativeCalls(f, "restore").length, 0);
  assert.equal(nativeCalls(f, "purchase").length, 0);
  assert.equal(f.getIOSBillingState().products[0].displayPrice, "$0.01");
  cleanup();
});
test("purchases are acknowledged only after current-account server verification", async () => {
  const f = fixture();
  const cleanup = f.bindIOSSubscriptions(owner);
  await ready(f);
  await f.changeIOSSubscription("purchase", product);
  const post = posts(f)[0];
  assert.deepEqual(post[2].body, { expectedUserId: owner, transactionId: tx.transactionId });
  assert.equal(post[2].headers["X-Kova-Owner"], owner);
  const ack = nativeCalls(f, "acknowledge")[0];
  assert.ok(f.calls.indexOf(post) < f.calls.indexOf(ack));
  assert.equal(ack[1].accountToken, token);
  assert.equal(f.getIOSBillingState().catalog.tier, "plus");
  assert.equal(f.getIOSBillingState().catalog.purchaseAllowed, false);
  assert.equal(f.getIOSBillingState().catalog.managedByApple, true);
  cleanup();
});
test("failed server verification leaves purchases unfinished and cannot claim success", async () => {
  const f = fixture({ postStatus: 503 });
  const cleanup = f.bindIOSSubscriptions(owner);
  await ready(f);
  await f.changeIOSSubscription("restore");
  assert.equal(nativeCalls(f, "acknowledge").length, 0);
  assert.equal(f.getIOSBillingState().catalog.tier, "free");
  assert.match(f.getIOSBillingState().error, /could not verify/);
  assert.equal(f.getIOSBillingState().notice, null);
  f.setPostStatus(200);
  await f.changeIOSSubscription("restore");
  assert.equal(nativeCalls(f, "acknowledge").length, 1);
  cleanup();
});
test("pending and cancelled purchases never grant access", async () => {
  for (const status of ["pending", "cancelled"]) {
    const f = fixture({ purchase: async () => ({ status }) });
    const cleanup = f.bindIOSSubscriptions(owner);
    await ready(f);
    await f.changeIOSSubscription("purchase", product);
    assert.equal(posts(f).length, 0);
    assert.equal(nativeCalls(f, "acknowledge").length, 0);
    assert.equal(f.getIOSBillingState().catalog.tier, "free");
    cleanup();
  }
});
test("an existing plan discovered at checkout prevents a second purchase", async () => {
  const f = fixture();
  const cleanup = f.bindIOSSubscriptions(owner);
  await ready(f);
  f.setCatalog({ purchaseAllowed: false });
  await f.changeIOSSubscription("purchase", product);
  assert.equal(nativeCalls(f, "purchase").length, 0);
  assert.match(f.getIOSBillingState().error, /already has a subscription/);
  cleanup();
});
test("account switching discards a delayed purchase response without acknowledging it", async () => {
  let resolve;
  const deferred = new Promise((done) => {
    resolve = done;
  });
  const f = fixture({ purchase: () => deferred });
  const first = f.bindIOSSubscriptions(owner);
  await ready(f);
  const purchase = f.changeIOSSubscription("purchase", product);
  while (nativeCalls(f, "purchase").length === 0) await tick();
  first();
  const second = f.bindIOSSubscriptions(other);
  await ready(f);
  resolve({ status: "purchased", ...tx });
  await purchase;
  assert.equal(f.getIOSBillingState().ownerId, other);
  assert.equal(f.getIOSBillingState().notice, null);
  assert.equal(posts(f).length, 0);
  assert.equal(nativeCalls(f, "acknowledge").length, 0);
  second();
});
test("malformed or cross-account purchase proofs never reach the server or success UI", async () => {
  for (const value of [
    { status: "purchased" },
    { status: "purchased", ...tx, accountToken: other },
  ]) {
    const f = fixture({ purchase: async () => value });
    const cleanup = f.bindIOSSubscriptions(owner);
    await ready(f);
    await f.changeIOSSubscription("purchase", product);
    assert.equal(posts(f).length, 0);
    assert.equal(nativeCalls(f, "acknowledge").length, 0);
    assert.equal(f.getIOSBillingState().notice, null);
    assert.match(f.getIOSBillingState().error, /not linked/);
    cleanup();
  }
});
test("disabled server catalog does not contact StoreKit for products or transactions", async () => {
  const f = fixture({ catalog: { enabled: false } });
  const cleanup = f.bindIOSSubscriptions(owner);
  await ready(f);
  assert.equal(f.getIOSBillingState().status, "unavailable");
  assert.equal(nativeCalls(f, "products").length, 0);
  assert.equal(nativeCalls(f, "current").length, 0);
  cleanup();
});
