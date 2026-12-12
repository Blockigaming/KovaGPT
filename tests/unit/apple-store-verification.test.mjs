import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, verify, X509Certificate } from "node:crypto";
import test from "node:test";
import {
  APPLE_STORE_BUNDLE_ID,
  APPLE_STORE_ROOT_G3,
  appleStoreConfig,
  createAppleStoreJWT,
  createAppleStoreVerifier,
  verifyAppleStoreStatusResponse,
  reconcileAppleStoreTransaction,
  verifyAppleStoreNotification,
} from "../../src/lib/apple-store-verification.server.mjs";

const now = Date.now();
const owner = "11111111-1111-4111-8111-111111111111";
const another = "22222222-2222-4222-8222-222222222222";
const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const env = {
  KOVA_APP_STORE_ENABLED: "true",
  KOVA_APP_STORE_ENVIRONMENT: "Production",
  KOVA_APP_STORE_APP_ID: "123456789",
  KOVA_APP_STORE_PLUS_PRODUCT_ID: "fixture.plus",
  KOVA_APP_STORE_PRO_PRODUCT_ID: "fixture.pro",
  KOVA_APP_STORE_SUBSCRIPTION_GROUP_ID: "1234",
  KOVA_APP_STORE_KEY_ID: "ABCDEFGHIJ",
  KOVA_APP_STORE_ISSUER_ID: owner,
  KOVA_APP_STORE_PRIVATE_KEY: key.privateKey.export({ type: "pkcs8", format: "pem" }),
};
const config = appleStoreConfig(env);
const token = "abc.def.ghi";
const renewalToken = "renewal.payload.signature";
function transaction(overrides = {}) {
  return {
    transactionId: "200",
    originalTransactionId: "100",
    appAccountToken: owner,
    bundleId: APPLE_STORE_BUNDLE_ID,
    environment: "Production",
    productId: "fixture.plus",
    subscriptionGroupIdentifier: "1234",
    type: "Auto-Renewable Subscription",
    inAppOwnershipType: "PURCHASED",
    expiresDate: now + 86400_000,
    signedDate: now,
    ...overrides,
  };
}
function response(overrides = {}) {
  return {
    appAppleId: config.appAppleId,
    bundleId: APPLE_STORE_BUNDLE_ID,
    environment: "Production",
    data: [
      {
        subscriptionGroupIdentifier: "1234",
        lastTransactions: [
          {
            originalTransactionId: "100",
            status: 1,
            signedTransactionInfo: token,
            signedRenewalInfo: renewalToken,
            ...overrides,
          },
        ],
      },
    ],
  };
}
function verifier(tx = transaction(), renewal = {}) {
  return {
    verifyAndDecodeTransaction: async (input) => {
      assert.equal(input, token);
      return tx;
    },
    verifyAndDecodeRenewalInfo: async (input) => {
      assert.equal(input, renewalToken);
      return renewal;
    },
  };
}
const options = (v = verifier()) => ({
  config,
  accountToken: owner,
  originalTransactionId: "100",
  verifier: v,
  now,
});

test("App Store stays disabled without configuration; local test verifier modes are never accepted", () => {
  assert.equal(appleStoreConfig({}), null);
  for (const change of [
    { KOVA_APP_STORE_APP_ID: "" },
    { KOVA_APP_STORE_ENVIRONMENT: "Xcode" },
    { KOVA_APP_STORE_ENVIRONMENT: "LocalTesting" },
    { KOVA_APP_STORE_ENVIRONMENT: "Sandbox" },
    { KOVA_APP_STORE_PLUS_PRODUCT_ID: "fixture.pro" },
    { KOVA_APP_STORE_SUBSCRIPTION_GROUP_ID: "bad" },
    { KOVA_APP_STORE_KEY_ID: "malformed" },
    { KOVA_APP_STORE_ISSUER_ID: "bad" },
    { KOVA_APP_STORE_PRIVATE_KEY: "not a key" },
  ])
    assert.throws(() => appleStoreConfig({ ...env, ...change }));
  assert.equal(
    appleStoreConfig({
      ...env,
      KOVA_APP_STORE_ENVIRONMENT: "Sandbox",
      KOVA_APP_STORE_SANDBOX_ALLOWED: "true",
    }).environment,
    "Sandbox",
  );
  for (const production of [
    { KOVA_AUTH_PUBLIC_ORIGIN: "https://kovagpt.com" },
    { KOVA_APPLE_PUBLIC_ORIGIN: "https://kovagpt.com" },
    { KOVA_PUBLIC_URL: "https://www.kovagpt.com" },
    { APP_PUBLIC_URL: "https://kovagpt.com:443/" },
    { PUBLIC_APP_URL: "https://kovagpt.com" },
    { AZURE_ENVIRONMENT: "production" },
    { CONTAINER_APP_NAME: "kovagpt-prod-web" },
  ])
    assert.throws(() =>
      appleStoreConfig({
        ...env,
        KOVA_APP_STORE_ENVIRONMENT: "Sandbox",
        KOVA_APP_STORE_SANDBOX_ALLOWED: "true",
        ...production,
      }),
    );
});

test("pinned Apple G3 root and short-lived request JWT have independently verified identities", () => {
  assert.equal(
    createHash("sha256").update(APPLE_STORE_ROOT_G3).digest("hex"),
    "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179",
  );
  const root = new X509Certificate(APPLE_STORE_ROOT_G3);
  assert(root.ca);
  assert(root.verify(root.publicKey));
  assert.match(root.subject, /Apple Root CA - G3/u);
  const [header, payload, signature] = createAppleStoreJWT(config, now).split(".");
  assert(
    verify(
      "sha256",
      Buffer.from(header + "." + payload),
      { key: key.publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    ),
  );
  const decoded = JSON.parse(Buffer.from(payload, "base64url"));
  assert.equal(decoded.aud, "appstoreconnect-v1");
  assert.equal(decoded.bid, APPLE_STORE_BUNDLE_ID);
  assert.equal(decoded.iss, owner);
  assert.equal(decoded.exp - decoded.iat, 300);
});

test("official verifier rejects a decoded but unsigned or forged App Store transaction", async () => {
  const official = await createAppleStoreVerifier(config);
  for (const header of [
    { alg: "none" },
    { alg: "HS256", x5c: [] },
    { alg: "ES256", x5c: ["bad", "bad", "bad"] },
  ]) {
    const forged =
      Buffer.from(JSON.stringify(header)).toString("base64url") +
      "." +
      Buffer.from(JSON.stringify(transaction())).toString("base64url") +
      ".YQ";
    await assert.rejects(official.verifyAndDecodeTransaction(forged));
  }
});

test("default reconciliation and notification paths await the official verifier and reject forgery", async () => {
  const { VerificationException } = await import("@apple/app-store-server-library");
  const forged =
    Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url") +
    "." +
    Buffer.from(JSON.stringify(transaction())).toString("base64url") +
    ".YQ";
  let requests = 0;
  await assert.rejects(
    reconcileAppleStoreTransaction({
      transactionId: "200",
      accountToken: owner,
      config,
      fetchImpl: async () => {
        requests += 1;
        return Response.json({ signedTransactionInfo: forged });
      },
    }),
    (error) => error instanceof VerificationException,
  );
  assert.equal(requests, 1);
  await assert.rejects(
    verifyAppleStoreNotification(forged, config),
    (error) => error instanceof VerificationException,
  );
});

test("a verified current transaction normalizes only the configured product and bound owner", async () => {
  const result = await verifyAppleStoreStatusResponse(response(), options());
  assert.equal(result.tier, "plus");
  assert.equal(result.accountToken, owner);
  assert.equal(result.originalTransactionId, "100");
  assert.equal(result.revoked, false);
  assert.equal(
    (
      await verifyAppleStoreStatusResponse(
        response(),
        options(verifier(transaction({ productId: "fixture.pro" }))),
      )
    ).tier,
    "pro",
  );
});

test("wrong provider, environment, product, group, owner, shared ownership and malformed claims fail closed", async () => {
  for (const change of [
    { bundleId: "com.evil" },
    { environment: "Sandbox" },
    { productId: "unmapped" },
    { subscriptionGroupIdentifier: "9999" },
    { appAccountToken: another },
    { appAccountToken: undefined },
    { originalTransactionId: "999" },
    { transactionId: "x/../../" },
    { inAppOwnershipType: "FAMILY_SHARED" },
    { type: "Consumable" },
    { expiresDate: undefined },
    { signedDate: now + 120_000 },
    { revocationDate: "now" },
  ])
    await assert.rejects(
      verifyAppleStoreStatusResponse(response(), options(verifier(transaction(change)))),
    );
  for (const change of [
    { bundleId: "com.evil" },
    { appAppleId: 999 },
    { environment: "Sandbox" },
    { data: [] },
  ]) {
    await assert.rejects(verifyAppleStoreStatusResponse({ ...response(), ...change }, options()));
  }
  await assert.rejects(verifyAppleStoreStatusResponse(response({ status: 42 }), options()));
  const duplicate = response();
  duplicate.data[0].lastTransactions.push(duplicate.data[0].lastTransactions[0]);
  await assert.rejects(verifyAppleStoreStatusResponse(duplicate, options()));
});

test("signature verification failures are propagated before any normalized entitlement exists", async () => {
  await assert.rejects(
    verifyAppleStoreStatusResponse(
      response(),
      options({
        verifyAndDecodeTransaction: async () => {
          throw new Error("fixture-invalid-signature");
        },
      }),
    ),
    /fixture-invalid-signature/u,
  );
});

test("refunds, revocation and upgraded transactions remain revocations even with future expiry", async () => {
  for (const [status, change] of [
    [5, {}],
    [1, { revocationDate: now }],
    [1, { isUpgraded: true }],
  ]) {
    const result = await verifyAppleStoreStatusResponse(
      response({ status }),
      options(verifier(transaction(change))),
    );
    assert.equal(result.revoked, true);
  }
  const expired = await verifyAppleStoreStatusResponse(
    response({ status: 2 }),
    options(verifier(transaction({ expiresDate: now - 1000 }))),
  );
  assert.equal(expired.status, 2);
  assert(Date.parse(expired.expiresAt) < now);
});

test("grace access requires separately verified matching renewal information and a bounded expiry", async () => {
  const good = {
    originalTransactionId: "100",
    productId: "fixture.plus",
    environment: "Production",
    gracePeriodExpiresDate: now + 2 * 86400_000,
  };
  const granted = await verifyAppleStoreStatusResponse(
    response({ status: 4 }),
    options(verifier(transaction(), good)),
  );
  assert.equal(Date.parse(granted.expiresAt), good.gracePeriodExpiresDate);
  for (const change of [
    { originalTransactionId: "999" },
    { environment: "Sandbox" },
    { productId: "fixture.pro" },
    { gracePeriodExpiresDate: now },
    { gracePeriodExpiresDate: now + 60 * 86400_000 },
    { gracePeriodExpiresDate: undefined },
  ]) {
    await assert.rejects(
      verifyAppleStoreStatusResponse(
        response({ status: 4 }),
        options(verifier(transaction(), { ...good, ...change })),
      ),
    );
  }
});

test("client transaction IDs trigger fresh bounded fixed-host verification then current status", async () => {
  const calls = [];
  const result = await reconcileAppleStoreTransaction({
    config,
    accountToken: owner,
    transactionId: "200",
    verifier: verifier(),
    fetchImpl: async (url, init) => {
      calls.push(url);
      assert.equal(init.redirect, "error");
      assert(init.signal instanceof AbortSignal);
      assert.match(init.headers.Authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/u);
      return Response.json(
        url.includes("/transactions/") ? { signedTransactionInfo: token } : response(),
      );
    },
  });
  assert.equal(result.transactionId, "200");
  assert.deepEqual(calls, [
    "https://api.storekit.apple.com/inApps/v1/transactions/200",
    "https://api.storekit.apple.com/inApps/v1/subscriptions/100",
  ]);
  for (const id of ["http://evil", "200?x=y", "../1", ""]) {
    await assert.rejects(
      reconcileAppleStoreTransaction({
        config,
        accountToken: owner,
        transactionId: id,
        verifier: verifier(),
        fetchImpl: async () => assert.fail("invalid identifier reached network"),
      }),
    );
  }
});

test("provider errors, oversized bodies and mismatched transaction responses never reach status fetch", async () => {
  for (const provider of [
    async () => new Response("{}", { status: 502 }),
    async () => new Response("{}", { headers: { "content-length": String(257 * 1024) } }),
    async () => new Response("{"),
  ])
    await assert.rejects(
      reconcileAppleStoreTransaction({
        config,
        accountToken: owner,
        transactionId: "200",
        verifier: verifier(),
        fetchImpl: provider,
      }),
    );
  let calls = 0;
  await assert.rejects(
    reconcileAppleStoreTransaction({
      config,
      accountToken: owner,
      transactionId: "200",
      verifier: verifier(transaction({ transactionId: "201" })),
      fetchImpl: async () => {
        calls++;
        return Response.json({ signedTransactionInfo: token });
      },
    }),
  );
  assert.equal(calls, 1);
});

test("notifications require Apple verification and yield only an owner-bound reconciliation key", async () => {
  const event = {
    notificationUUID: another,
    notificationType: "DID_RENEW",
    signedDate: now,
    data: {
      bundleId: APPLE_STORE_BUNDLE_ID,
      appAppleId: config.appAppleId,
      environment: "Production",
      signedTransactionInfo: token,
    },
  };
  const v = { ...verifier(), verifyAndDecodeNotification: async () => event };
  assert.deepEqual(await verifyAppleStoreNotification(token, config, v), {
    accountToken: owner,
    originalTransactionId: "100",
  });
  await assert.rejects(
    verifyAppleStoreNotification(token, config, {
      ...v,
      verifyAndDecodeNotification: async () => {
        throw new Error("fixture invalid notification");
      },
    }),
  );
  event.data.environment = "Sandbox";
  await assert.rejects(verifyAppleStoreNotification(token, config, v));
});

test("missing numeric app IDs are accepted only in the explicitly configured sandbox", async () => {
  const sandboxConfig = { ...config, environment: "Sandbox" };
  const sandboxResponse = { ...response(), environment: "Sandbox", appAppleId: undefined };
  const sandboxVerifier = verifier(transaction({ environment: "Sandbox" }));
  assert.equal(
    (
      await verifyAppleStoreStatusResponse(sandboxResponse, {
        ...options(sandboxVerifier),
        config: sandboxConfig,
      })
    ).environment,
    "Sandbox",
  );
  await assert.rejects(
    verifyAppleStoreStatusResponse({ ...response(), appAppleId: undefined }, options()),
  );
  const sandboxEvent = {
    notificationUUID: another,
    notificationType: "DID_RENEW",
    signedDate: now,
    data: { bundleId: APPLE_STORE_BUNDLE_ID, environment: "Sandbox", signedTransactionInfo: token },
  };
  assert.equal(
    (
      await verifyAppleStoreNotification(token, sandboxConfig, {
        ...sandboxVerifier,
        verifyAndDecodeNotification: async () => sandboxEvent,
      })
    ).accountToken,
    owner,
  );
  await assert.rejects(
    verifyAppleStoreStatusResponse(
      { ...sandboxResponse, appAppleId: 999 },
      {
        ...options(sandboxVerifier),
        config: sandboxConfig,
      },
    ),
  );
});
