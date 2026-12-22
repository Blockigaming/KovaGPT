import { createPrivateKey, sign } from "node:crypto";
import { readResponseBytesBounded } from "./endpoint-reliability.mjs";

export const APPLE_STORE_BUNDLE_ID = "com.kovagpt.chat";
const TRANSACTION_ID = /^[0-9]{1,64}$/u;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
const PRODUCT = /^[A-Za-z0-9._-]{1,200}$/u;
const ENVIRONMENTS = new Set(["Production", "Sandbox"]);

// Apple PKI root, downloaded from the official Apple PKI listing. SHA-256:
// 63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179
// https://www.apple.com/certificateauthority/AppleRootCA-G3.cer
export const APPLE_STORE_ROOT_G3 = Buffer.from(
  "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==",
  "base64",
);

function invalid() {
  return new Error("apple_store_verification_failed");
}

export function appleStoreConfig(env = process.env) {
  if (env.KOVA_APP_STORE_ENABLED !== "true") return null;
  const environment = env.KOVA_APP_STORE_ENVIRONMENT;
  const appAppleId = Number(env.KOVA_APP_STORE_APP_ID);
  const plus = env.KOVA_APP_STORE_PLUS_PRODUCT_ID;
  const pro = env.KOVA_APP_STORE_PRO_PRODUCT_ID;
  const subscriptionGroup = env.KOVA_APP_STORE_SUBSCRIPTION_GROUP_ID;
  const keyId = env.KOVA_APP_STORE_KEY_ID;
  const issuerId = env.KOVA_APP_STORE_ISSUER_ID;
  const privateKeyPem = env.KOVA_APP_STORE_PRIVATE_KEY;
  if (
    !ENVIRONMENTS.has(environment) ||
    !Number.isSafeInteger(appAppleId) ||
    appAppleId < 1 ||
    !PRODUCT.test(plus ?? "") ||
    !PRODUCT.test(pro ?? "") ||
    plus === pro ||
    !TRANSACTION_ID.test(subscriptionGroup ?? "") ||
    !/^[A-Z0-9]{10}$/u.test(keyId ?? "") ||
    !UUID.test(issuerId ?? "") ||
    typeof privateKeyPem !== "string" ||
    privateKeyPem.length > 8192
  )
    throw invalid();
  // A test purchase must never produce a paid production entitlement.
  if (environment === "Sandbox" && env.KOVA_APP_STORE_SANDBOX_ALLOWED !== "true") throw invalid();
  if (
    environment === "Sandbox" &&
    (env.AZURE_ENVIRONMENT === "production" ||
      env.CONTAINER_APP_NAME === "kovagpt-prod-web" ||
      [
        env.KOVA_AUTH_PUBLIC_ORIGIN,
        env.KOVA_APPLE_PUBLIC_ORIGIN,
        env.KOVA_PUBLIC_URL,
        env.APP_PUBLIC_URL,
        env.PUBLIC_APP_URL,
      ].some((origin) => {
        if (!origin) return false;
        try {
          return ["kovagpt.com", "www.kovagpt.com"].includes(new URL(origin).hostname);
        } catch {
          return false;
        }
      }))
  )
    throw invalid();
  const privateKey = createPrivateKey(privateKeyPem);
  if (
    privateKey.asymmetricKeyType !== "ec" ||
    privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  )
    throw invalid();
  return { environment, appAppleId, plus, pro, subscriptionGroup, keyId, issuerId, privateKeyPem };
}

export function createAppleStoreJWT(config, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input =
    encode({ alg: "ES256", kid: config.keyId, typ: "JWT" }) +
    "." +
    encode({
      iss: config.issuerId,
      iat,
      exp: iat + 300,
      aud: "appstoreconnect-v1",
      bid: APPLE_STORE_BUNDLE_ID,
    });
  const signature = sign("sha256", Buffer.from(input), {
    key: createPrivateKey(config.privateKeyPem),
    dsaEncoding: "ieee-p1363",
  });
  return input + "." + signature.toString("base64url");
}

export async function createAppleStoreVerifier(config) {
  // The library initializes cryptographic randomness while loading. Workers allow
  // that only inside a request, so importing this module must not load the SDK.
  const { SignedDataVerifier } = await import("@apple/app-store-server-library");
  // No Xcode / LocalTesting verifier mode is accepted by the server configuration.
  // Online checks include Apple's certificate revocation checks (library timeout: 30s).
  return new SignedDataVerifier(
    [APPLE_STORE_ROOT_G3],
    true,
    config.environment,
    APPLE_STORE_BUNDLE_ID,
    config.appAppleId,
  );
}

async function appleJSON(config, path, fetchImpl, signal) {
  const origin =
    config.environment === "Production"
      ? "https://api.storekit.apple.com"
      : "https://api.storekit-sandbox.apple.com";
  const timeout = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    : AbortSignal.timeout(10_000);
  const response = await fetchImpl(origin + path, {
    method: "GET",
    redirect: "error",
    signal: timeout,
    headers: { Accept: "application/json", Authorization: "Bearer " + createAppleStoreJWT(config) },
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw invalid();
  }
  const bytes = await readResponseBytesBounded(response, 256 * 1024, {
    signal: timeout,
    timeoutMs: 5000,
  });
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function validateTransaction(transaction, config, accountToken) {
  if (
    !transaction ||
    transaction.bundleId !== APPLE_STORE_BUNDLE_ID ||
    transaction.environment !== config.environment ||
    transaction.type !== "Auto-Renewable Subscription" ||
    transaction.inAppOwnershipType !== "PURCHASED" ||
    !TRANSACTION_ID.test(transaction.transactionId ?? "") ||
    !TRANSACTION_ID.test(transaction.originalTransactionId ?? "") ||
    transaction.subscriptionGroupIdentifier !== config.subscriptionGroup ||
    ![config.plus, config.pro].includes(transaction.productId) ||
    !UUID.test(transaction.appAccountToken ?? "") ||
    transaction.appAccountToken.toLowerCase() !== accountToken.toLowerCase() ||
    !Number.isSafeInteger(transaction.signedDate) ||
    transaction.signedDate > Date.now() + 60_000 ||
    !Number.isSafeInteger(transaction.expiresDate) ||
    transaction.expiresDate < 0 ||
    (transaction.revocationDate !== undefined && !Number.isSafeInteger(transaction.revocationDate))
  )
    throw invalid();
  return transaction;
}

function signed(value) {
  if (
    typeof value !== "string" ||
    value.length > 24_576 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(value)
  )
    throw invalid();
  return value;
}

export async function verifyAppleStoreStatusResponse(
  response,
  { config, accountToken, originalTransactionId, verifier, now = Date.now() },
) {
  if (
    !UUID.test(accountToken ?? "") ||
    !TRANSACTION_ID.test(originalTransactionId ?? "") ||
    response?.bundleId !== APPLE_STORE_BUNDLE_ID ||
    response.environment !== config.environment ||
    (response.appAppleId !== config.appAppleId &&
      !(config.environment === "Sandbox" && response.appAppleId === undefined)) ||
    !Array.isArray(response.data) ||
    response.data.length > 8
  )
    throw invalid();
  const items = response.data.flatMap((group) => {
    if (!Array.isArray(group.lastTransactions) || group.lastTransactions.length > 8)
      throw invalid();
    return group.lastTransactions.filter(
      (item) => item.originalTransactionId === originalTransactionId,
    );
  });
  if (items.length !== 1) throw invalid();
  const item = items[0];
  if (![1, 2, 3, 4, 5].includes(item.status)) throw invalid();
  const transaction = validateTransaction(
    await verifier.verifyAndDecodeTransaction(signed(item.signedTransactionInfo)),
    config,
    accountToken,
  );
  if (transaction.originalTransactionId !== originalTransactionId) throw invalid();
  let expires = transaction.expiresDate;
  if (item.status === 4) {
    const renewal = await verifier.verifyAndDecodeRenewalInfo(signed(item.signedRenewalInfo));
    if (
      renewal.originalTransactionId !== originalTransactionId ||
      renewal.environment !== config.environment ||
      renewal.productId !== transaction.productId ||
      !Number.isSafeInteger(renewal.gracePeriodExpiresDate) ||
      renewal.gracePeriodExpiresDate < expires ||
      renewal.gracePeriodExpiresDate > now + 32 * 86400_000
    )
      throw invalid();
    expires = renewal.gracePeriodExpiresDate;
  }
  const revoked =
    item.status === 5 ||
    transaction.revocationDate !== undefined ||
    transaction.isUpgraded === true;
  return {
    originalTransactionId,
    transactionId: transaction.transactionId,
    accountToken: accountToken.toLowerCase(),
    environment: config.environment,
    productId: transaction.productId,
    tier: transaction.productId === config.plus ? "plus" : "pro",
    status: item.status,
    expiresAt: new Date(expires).toISOString(),
    revoked,
    signedAt: new Date(transaction.signedDate).toISOString(),
  };
}

export async function reconcileAppleStoreTransaction({
  transactionId,
  originalTransactionId,
  accountToken,
  config,
  fetchImpl = fetch,
  verifier,
  signal,
}) {
  if (!UUID.test(accountToken ?? "")) throw invalid();
  verifier ??= await createAppleStoreVerifier(config);
  let original = originalTransactionId;
  if (!original) {
    if (!TRANSACTION_ID.test(transactionId ?? "")) throw invalid();
    const response = await appleJSON(
      config,
      "/inApps/v1/transactions/" + transactionId,
      fetchImpl,
      signal,
    );
    const transaction = validateTransaction(
      await verifier.verifyAndDecodeTransaction(signed(response.signedTransactionInfo)),
      config,
      accountToken,
    );
    if (transaction.transactionId !== transactionId) throw invalid();
    original = transaction.originalTransactionId;
  }
  if (!TRANSACTION_ID.test(original ?? "")) throw invalid();
  const response = await appleJSON(
    config,
    "/inApps/v1/subscriptions/" + original,
    fetchImpl,
    signal,
  );
  return verifyAppleStoreStatusResponse(response, {
    config,
    accountToken,
    originalTransactionId: original,
    verifier,
  });
}

export async function verifyAppleStoreNotification(payload, config, verifier) {
  verifier ??= await createAppleStoreVerifier(config);
  const event = await verifier.verifyAndDecodeNotification(signed(payload));
  if (
    !UUID.test(event.notificationUUID ?? "") ||
    !Number.isSafeInteger(event.signedDate) ||
    event.signedDate > Date.now() + 60_000 ||
    event.data?.environment !== config.environment ||
    event.data?.bundleId !== APPLE_STORE_BUNDLE_ID ||
    (event.data?.appAppleId !== config.appAppleId &&
      !(config.environment === "Sandbox" && event.data?.appAppleId === undefined))
  )
    throw invalid();
  if (event.notificationType === "TEST") return null;
  const transaction = await verifier.verifyAndDecodeTransaction(
    signed(event.data?.signedTransactionInfo),
  );
  if (!UUID.test(transaction.appAccountToken ?? "")) throw invalid();
  validateTransaction(transaction, config, transaction.appAccountToken);
  return {
    accountToken: transaction.appAccountToken.toLowerCase(),
    originalTransactionId: transaction.originalTransactionId,
  };
}
