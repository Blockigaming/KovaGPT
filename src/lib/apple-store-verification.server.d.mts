export type AppleStoreConfig = {
  environment: "Production" | "Sandbox";
  appAppleId: number;
  plus: string;
  pro: string;
  subscriptionGroup: string;
  keyId: string;
  issuerId: string;
  privateKeyPem: string;
};
export type AppleStoreObservation = {
  originalTransactionId: string;
  transactionId: string;
  accountToken: string;
  environment: "Production" | "Sandbox";
  productId: string;
  tier: "plus" | "pro";
  status: number;
  expiresAt: string;
  revoked: boolean;
  signedAt: string;
};
export const APPLE_STORE_BUNDLE_ID: string;
export const APPLE_STORE_ROOT_G3: Buffer;
export function appleStoreConfig(env?: Record<string, string | undefined>): AppleStoreConfig | null;
export function createAppleStoreJWT(config: AppleStoreConfig, now?: number): string;
export function createAppleStoreVerifier(
  config: AppleStoreConfig,
): Promise<import("@apple/app-store-server-library").SignedDataVerifier>;
export function reconcileAppleStoreTransaction(options: {
  transactionId?: string;
  originalTransactionId?: string;
  accountToken: string;
  config: AppleStoreConfig;
  fetchImpl?: typeof fetch;
  verifier?: import("@apple/app-store-server-library").SignedDataVerifier;
  signal?: AbortSignal;
}): Promise<AppleStoreObservation>;
export function verifyAppleStoreNotification(
  payload: string,
  config: AppleStoreConfig,
): Promise<{
  accountToken: string;
  originalTransactionId: string;
} | null>;
