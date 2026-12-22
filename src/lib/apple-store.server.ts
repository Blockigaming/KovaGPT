import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { loose } from "./supabase-loose";
import {
  appleStoreConfig,
  reconcileAppleStoreTransaction,
  verifyAppleStoreNotification,
  type AppleStoreConfig,
  type AppleStoreObservation,
} from "./apple-store-verification.server.mjs";

type Admin = SupabaseClient<Database>;
type AppleContext = {
  userId: string;
  accountToken: string | null;
  subscriptions: Array<{
    originalTransactionId: string;
    environment: string;
    status: number;
    expiresAt: string;
    checkedAt: string;
    tier: string;
    revoked: boolean;
  }>;
};

async function rpc(admin: Admin, name: string, args: Record<string, unknown> = {}) {
  const result = await loose(admin).rpc(name, args).abortSignal(AbortSignal.timeout(10_000));
  if (result.error || result.data === undefined) throw new Error("apple_store_unavailable");
  return result.data;
}

function context(value: unknown): AppleContext {
  const result = value as AppleContext;
  if (
    !result ||
    typeof result.userId !== "string" ||
    !Array.isArray(result.subscriptions) ||
    result.subscriptions.length > 8 ||
    (result.accountToken !== null && typeof result.accountToken !== "string")
  ) {
    throw new Error("apple_store_unavailable");
  }
  return result;
}

async function apply(
  admin: Admin,
  userId: string,
  observation: AppleStoreObservation,
  sequence: number,
) {
  return rpc(admin, "apple_store_apply_subscription", {
    p_user_id: userId,
    p_account_token: observation.accountToken,
    p_environment: observation.environment,
    p_original_transaction_id: observation.originalTransactionId,
    p_transaction_id: observation.transactionId,
    p_product_id: observation.productId,
    p_tier: observation.tier,
    p_status: observation.status,
    p_expires_at: observation.expiresAt,
    p_revoked: observation.revoked,
    p_signed_at: observation.signedAt,
    p_observation: sequence,
  });
}

async function reconcile(
  admin: Admin,
  userId: string,
  accountToken: string,
  config: AppleStoreConfig,
  identity: { transactionId?: string; originalTransactionId?: string },
  signal?: AbortSignal,
) {
  // Allocate order before making the remote call. A delayed response cannot undo a
  // later refund, expiration, upgrade or restoration already observed by the server.
  const sequence = await rpc(admin, "apple_store_next_observation");
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error("apple_store_unavailable");
  const result = await reconcileAppleStoreTransaction({
    ...identity,
    accountToken,
    config,
    signal,
  });
  signal?.throwIfAborted();
  await apply(admin, userId, result, sequence);
}

/** Called before server entitlement resolution. Does nothing before activation. */
export async function refreshAppleEntitlements(admin: Admin, userId: string) {
  const config = appleStoreConfig();
  if (!config) return;
  const records = await rpc(admin, "apple_store_refresh_context", { p_user_id: userId });
  if (!Array.isArray(records) || records.length > 2) throw new Error("apple_store_unavailable");
  for (const value of records) {
    const owner = context(value);
    if (!owner.accountToken) continue;
    const due = owner.subscriptions.filter(
      (item) =>
        item.environment === config.environment &&
        (!Number.isFinite(Date.parse(item.checkedAt)) ||
          Date.parse(item.checkedAt) <= Date.now() - 10 * 60_000),
    );
    for (const item of due) {
      await reconcile(admin, owner.userId, owner.accountToken, config, {
        originalTransactionId: item.originalTransactionId,
      });
    }
  }
}

export async function appleStoreCatalog(admin: Admin, userId: string) {
  const config = appleStoreConfig();
  if (!config) return { enabled: false as const };
  await refreshAppleEntitlements(admin, userId);
  const account = context(
    await rpc(admin, "apple_store_account_context", { p_user_id: userId, p_create: true }),
  );
  if (!account.accountToken) throw new Error("apple_store_unavailable");
  if (account.userId !== userId) throw new Error("apple_store_account_mismatch");
  const summary = await rpc(admin, "user_subscription_summary", { _user_id: userId });
  const tier = await rpc(admin, "effective_user_plan_tier", { _user_id: userId });
  if (
    !summary ||
    typeof summary !== "object" ||
    !["free", "plus", "pro"].includes(tier) ||
    !Number.isSafeInteger(summary.activeSubscriptionCount) ||
    typeof summary.billingConflict !== "boolean"
  ) {
    throw new Error("apple_store_unavailable");
  }
  const activeApple = account.subscriptions.some(
    (item) =>
      item.environment === config.environment &&
      [1, 4].includes(item.status) &&
      !item.revoked &&
      Date.parse(item.expiresAt) > Date.now(),
  );
  return {
    enabled: true as const,
    accountToken: account.accountToken,
    products: [
      { id: config.plus, tier: "plus" },
      { id: config.pro, tier: "pro" },
    ],
    purchaseAllowed:
      tier === "free" &&
      summary.activeSubscriptionCount === 0 &&
      !summary.billingConflict &&
      !activeApple,
    managedByApple: activeApple,
    tier,
  };
}

/** Cross-platform billing uses this to prevent a second Stripe subscription. */
export async function appleStoreSubscriptionSummary(admin: Admin, userId: string) {
  const config = appleStoreConfig();
  if (!config) return null;
  await refreshAppleEntitlements(admin, userId);
  const owner = context(
    await rpc(admin, "apple_store_account_context", {
      p_user_id: userId,
      p_create: false,
    }),
  );
  if (owner.userId !== userId) throw new Error("apple_store_account_mismatch");
  const active = owner.subscriptions.filter(
    (item) =>
      item.environment === config.environment &&
      [1, 4].includes(item.status) &&
      !item.revoked &&
      Date.parse(item.expiresAt) > Date.now() &&
      Date.parse(item.checkedAt) > Date.now() - 15 * 60_000,
  );
  if (!active.length) return null;
  const mostRecent = active.sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))[0];
  return {
    managedByApple: true as const,
    status: mostRecent.status === 4 ? "past_due" : "active",
    currentPeriodEnd: mostRecent.expiresAt,
  };
}

export async function syncAppleStorePurchase(
  admin: Admin,
  userId: string,
  transactionId: string,
  signal?: AbortSignal,
) {
  const config = appleStoreConfig();
  if (!config) throw new Error("apple_store_unavailable");
  const account = context(
    await rpc(admin, "apple_store_account_context", { p_user_id: userId, p_create: false }),
  );
  if (!account.accountToken) throw new Error("apple_store_account_mismatch");
  if (account.userId !== userId) throw new Error("apple_store_account_mismatch");
  await reconcile(admin, userId, account.accountToken, config, { transactionId }, signal);
  const tier = await rpc(admin, "effective_user_plan_tier", { _user_id: userId });
  if (!["free", "plus", "pro"].includes(tier)) throw new Error("apple_store_unavailable");
  return { ok: true, tier };
}

export async function processAppleStoreNotification(
  admin: Admin,
  payload: string,
  signal?: AbortSignal,
) {
  const config = appleStoreConfig();
  if (!config) throw new Error("apple_store_unavailable");
  const identity = await verifyAppleStoreNotification(payload, config);
  if (!identity) return;
  const userId = await rpc(admin, "apple_store_owner", { p_account_token: identity.accountToken });
  // Deleted accounts and purchases not initiated by this service are not linked.
  if (userId === null) return;
  if (typeof userId !== "string") throw new Error("apple_store_unavailable");
  await reconcile(
    admin,
    userId,
    identity.accountToken,
    config,
    { originalTransactionId: identity.originalTransactionId },
    signal,
  );
}
