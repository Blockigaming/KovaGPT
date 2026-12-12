import { fetchWithTimeoutAuthenticated } from "./auth-fetch";

type Product = {
  id: string;
  name: string;
  description: string;
  displayPrice: string;
  periodUnit: string;
  periodValue: number;
};
type Catalog = {
  enabled: boolean;
  accountToken: string;
  products: { id: string; tier: "plus" | "pro" }[];
  purchaseAllowed: boolean;
  managedByApple: boolean;
  tier: "free" | "plus" | "pro";
};
type Transaction = { transactionId: string; productId: string; accountToken: string };
export type IOSBillingState = {
  ownerId: string | null;
  status: "unavailable" | "loading" | "ready" | "error";
  catalog: Catalog | null;
  products: Product[];
  busy: boolean;
  error: string | null;
  notice: string | null;
  revision: number;
};
type NativeResult = Partial<Transaction> & {
  status?: string;
  products?: Product[];
  transactions?: Transaction[];
};
type Bridge = { postMessage(message: Record<string, unknown>): Promise<unknown> };

const initial: IOSBillingState = {
  ownerId: null,
  status: "unavailable",
  catalog: null,
  products: [],
  busy: false,
  error: null,
  notice: null,
  revision: 0,
};
let state = initial;
let generation = 0;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();
const pending = new Map<string, Promise<void>>();
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

function bridge(): Bridge | undefined {
  if (typeof window === "undefined") return;
  return (window as Window & { webkit?: { messageHandlers?: { kovaStoreKit?: Bridge } } }).webkit
    ?.messageHandlers?.kovaStoreKit;
}
function update(value: Partial<IOSBillingState>) {
  state = { ...state, ...value };
  for (const listener of listeners) listener();
}
export function subscribeIOSBilling(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const getIOSBillingState = () => state;
export const getIOSBillingServerState = () => initial;

function assertContext(epoch: number) {
  if (epoch !== generation || !state.ownerId || !controller || controller.signal.aborted) {
    throw new Error("Your account changed. Open Subscriptions again.");
  }
}
async function native(action: string, args: Record<string, unknown> = {}) {
  const handler = bridge();
  if (!handler) throw new Error("App Store subscriptions are unavailable.");
  const result = await handler.postMessage({ id: crypto.randomUUID(), action, ...args });
  return (
    result && typeof result === "object" && !Array.isArray(result) ? result : {}
  ) as NativeResult;
}
async function catalog(epoch: number): Promise<Catalog | null> {
  assertContext(epoch);
  const owner = state.ownerId!;
  const response = await fetchWithTimeoutAuthenticated(
    `/api/billing/apple?expectedUserId=${encodeURIComponent(owner)}`,
    {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json", "X-Kova-Owner": owner },
      signal: controller!.signal,
    },
  );
  assertContext(epoch);
  if (!response.ok) throw new Error("Your App Store subscription status could not be checked.");
  const value = await response.json();
  assertContext(epoch);
  if (value.enabled === false) return null;
  if (
    value.enabled !== true ||
    !uuid.test(value.accountToken) ||
    !Array.isArray(value.products) ||
    value.products.length < 1 ||
    value.products.length > 4 ||
    new Set(value.products.map((p: Catalog["products"][number]) => p?.id)).size !==
      value.products.length ||
    value.products.some(
      (p: Catalog["products"][number]) =>
        !p ||
        typeof p.id !== "string" ||
        !/^[A-Za-z0-9._-]{1,200}$/u.test(p.id) ||
        !["plus", "pro"].includes(p.tier),
    ) ||
    typeof value.purchaseAllowed !== "boolean" ||
    typeof value.managedByApple !== "boolean" ||
    !["free", "plus", "pro"].includes(value.tier)
  )
    throw new Error("App Store subscriptions are temporarily unavailable.");
  return value as Catalog;
}

async function reconcile(transaction: Transaction, epoch: number) {
  assertContext(epoch);
  const current = state.catalog;
  if (
    !current ||
    !transaction ||
    !/^[0-9]{1,30}$/u.test(transaction.transactionId) ||
    transaction.accountToken?.toLowerCase() !== current.accountToken.toLowerCase() ||
    !current.products.some((p) => p.id === transaction.productId)
  ) {
    throw new Error("This App Store transaction is not linked to the current Kova account.");
  }
  const key = `${epoch}:${transaction.transactionId}`;
  if (pending.has(key)) return pending.get(key);
  const promise = (async () => {
    const owner = state.ownerId!;
    const response = await fetchWithTimeoutAuthenticated(
      "/api/billing/apple",
      {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        headers: { "Content-Type": "application/json", "X-Kova-Owner": owner },
        body: JSON.stringify({ expectedUserId: owner, transactionId: transaction.transactionId }),
        signal: controller!.signal,
      },
      60_000,
    );
    assertContext(epoch);
    const result = await response.json().catch(() => ({}));
    assertContext(epoch);
    if (!response.ok || result.ok !== true || !["free", "plus", "pro"].includes(result.tier)) {
      throw new Error(
        "Your purchase is saved by the App Store, but Kova could not verify it yet. Try Restore purchases.",
      );
    }
    await native("acknowledge", {
      accountToken: current.accountToken,
      transactionId: transaction.transactionId,
    });
    assertContext(epoch);
    const refreshed = await catalog(epoch);
    if (!refreshed || refreshed.accountToken !== current.accountToken) {
      throw new Error(
        "Your subscription was verified, but its latest status could not be read. Refresh subscription status.",
      );
    }
    update({ catalog: refreshed, revision: state.revision + 1 });
    window.dispatchEvent(new Event("kova-subscription-updated"));
  })();
  pending.set(key, promise);
  try {
    await promise;
  } finally {
    if (pending.get(key) === promise) pending.delete(key);
  }
}

async function syncCurrent(current: Catalog, epoch: number, restore = false) {
  const result = await native(restore ? "restore" : "current", {
    accountToken: current.accountToken,
    productIds: current.products.map((p) => p.id),
  });
  assertContext(epoch);
  if (!Array.isArray(result?.transactions) || result.transactions.length > 64) {
    throw new Error("App Store purchases could not be read. Please try again.");
  }
  for (const transaction of result.transactions) await reconcile(transaction, epoch);
  return result.transactions.length;
}

export async function refreshIOSSubscriptions() {
  if (state.busy || !state.ownerId || !bridge()) return;
  const epoch = generation;
  update({ busy: true, error: null });
  try {
    let current = await catalog(epoch);
    if (!current) {
      update({ status: "unavailable", catalog: null, products: [] });
      return;
    }
    update({ catalog: current });
    await syncCurrent(current, epoch);
    current = await catalog(epoch);
    if (!current) throw new Error("App Store subscriptions are unavailable.");
    update({ catalog: current });
    const result = await native("products", { productIds: current.products.map((p) => p.id) });
    assertContext(epoch);
    if (
      !Array.isArray(result?.products) ||
      result.products.length !== current.products.length ||
      result.products.some(
        (p) =>
          !current.products.some((c) => c.id === p.id) ||
          typeof p.displayPrice !== "string" ||
          p.displayPrice.length > 80 ||
          !["day", "week", "month", "year"].includes(p.periodUnit) ||
          !Number.isInteger(p.periodValue) ||
          p.periodValue < 1,
      )
    ) {
      throw new Error("App Store prices could not be loaded. Please try again.");
    }
    update({ status: "ready", products: result.products });
  } catch {
    if (epoch === generation)
      update({
        status: "error",
        error: "App Store subscriptions could not be checked. Try again or restore your purchases.",
      });
  } finally {
    if (epoch === generation) update({ busy: false });
  }
}

/** Called once per resolved account; cleanup invalidates all in-flight results. */
export function bindIOSSubscriptions(ownerId: string | null) {
  controller?.abort();
  controller = new AbortController();
  const epoch = ++generation;
  pending.clear();
  update({ ...initial, ownerId, status: ownerId && bridge() ? "loading" : "unavailable" });
  const transaction = (event: Event) => {
    if (epoch !== generation) return;
    void reconcile((event as CustomEvent).detail, epoch).catch(() => {
      if (epoch === generation)
        update({
          error:
            "A purchase is waiting for verification. Open Subscriptions and try Restore purchases.",
        });
    });
  };
  const foreground = () => {
    if (epoch === generation) void refreshIOSSubscriptions();
  };
  window.addEventListener("kova-native-transaction", transaction);
  window.addEventListener("kova-native-foreground", foreground);
  void native("reset")
    .then(() => {
      if (epoch === generation && ownerId) return refreshIOSSubscriptions();
    })
    .catch(() => undefined);
  return () => {
    window.removeEventListener("kova-native-transaction", transaction);
    window.removeEventListener("kova-native-foreground", foreground);
    if (epoch !== generation) return;
    ++generation;
    controller?.abort();
    controller = null;
    pending.clear();
    update(initial);
    void native("reset").catch(() => undefined);
  };
}

export async function changeIOSSubscription(
  action: "purchase" | "restore" | "manage",
  productId?: string,
) {
  if (state.busy || !state.ownerId || !state.catalog) return;
  const epoch = generation;
  update({ busy: true, error: null, notice: null });
  try {
    const current = await catalog(epoch);
    if (!current) throw new Error("App Store subscriptions are unavailable.");
    update({ catalog: current });
    if (action === "manage") {
      await native("manage", { accountToken: current.accountToken });
      assertContext(epoch);
      const refreshed = await catalog(epoch);
      if (refreshed) update({ catalog: refreshed });
    } else if (action === "restore") {
      const count = await syncCurrent(current, epoch, true);
      assertContext(epoch);
      update({
        notice: count
          ? "Your App Store purchases have been checked."
          : "No App Store purchases linked to this Kova account were found.",
      });
    } else {
      if (!current.purchaseAllowed || !current.products.some((p) => p.id === productId)) {
        throw new Error(
          "This account already has a subscription or shared plan. Manage that plan before starting another subscription.",
        );
      }
      // Bind the currently displayed account before presenting Apple's sheet.
      await syncCurrent(current, epoch);
      const latest = await catalog(epoch);
      if (
        !latest?.purchaseAllowed ||
        latest.accountToken !== current.accountToken ||
        !latest.products.some((p) => p.id === productId)
      ) {
        throw new Error(
          "This account already has a subscription or shared plan. Manage that plan before starting another subscription.",
        );
      }
      update({ catalog: latest });
      const result = await native("purchase", { productId, accountToken: latest.accountToken });
      assertContext(epoch);
      if (result?.status === "pending")
        update({
          notice:
            "Your purchase is waiting for App Store approval. Your plan changes after it is approved and verified.",
        });
      else if (result?.status === "purchased") {
        await reconcile(result as Transaction, epoch);
        assertContext(epoch);
        update({ notice: "Your App Store purchase has been verified." });
      } else if (result?.status !== "cancelled")
        throw new Error("The purchase could not be completed.");
    }
  } catch (error) {
    if (epoch === generation)
      update({
        error:
          error instanceof Error && !error.message.startsWith("storekit_")
            ? error.message
            : "The App Store action could not finish. Please try again.",
      });
  } finally {
    if (epoch === generation) update({ busy: false });
  }
}
