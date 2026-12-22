import { fetchWithTimeoutAuthenticated } from "@/lib/auth-fetch";
import { readResponseBytesBounded } from "@/lib/endpoint-reliability.mjs";

const bindingKey = "kova.apple-push.binding";
export const APPLE_TASK_PUSH_CHANGED = "kova-native-push-changed";
type Binding = {
  id: string;
  deviceSecret: string;
  ownerId: string;
  enabled: boolean;
  tokenHash: string;
};
type NativeBridge = { postMessage(message: { action: string; id: string }): Promise<unknown> };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
let generation = 0;
let pending: { ownerId: string; controller: AbortController } | null = null;

function changed() {
  window.dispatchEvent(new Event(APPLE_TASK_PUSH_CHANGED));
}

function bridge(): NativeBridge | undefined {
  return typeof window === "undefined"
    ? undefined
    : (window as Window & { webkit?: { messageHandlers?: { kovaNotifications?: NativeBridge } } })
        .webkit?.messageHandlers?.kovaNotifications;
}

function binding(): Binding | null {
  try {
    const raw = localStorage.getItem(bindingKey);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return uuid.test(value?.id ?? "") &&
      uuid.test(value?.ownerId ?? "") &&
      /^[A-Za-z0-9_-]{43}$/u.test(value?.deviceSecret ?? "")
      ? value
      : null;
  } catch {
    return null;
  }
}

export function appleTaskPushEnabled(ownerId: string) {
  const current = binding();
  return current?.ownerId === ownerId && current.enabled === true;
}

export async function appleNotificationPermission(): Promise<string> {
  const value = await bridge()?.postMessage({ action: "status", id: crypto.randomUUID() });
  return typeof value === "string" ? value : "unavailable";
}

async function readJson(response: Response) {
  const bytes = await readResponseBytesBounded(response, 8192, { timeoutMs: 5000 });
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function disableNative() {
  await bridge()?.postMessage({ action: "disable", id: crypto.randomUUID() });
}

async function revoke(value: Binding) {
  const response = await fetch("/api/push/revoke-device", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: value.id, deviceSecret: value.deviceSecret }),
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Could not disable task notifications. Try again.");
  void response.body?.cancel().catch(() => {});
}

export async function clearAppleTaskPush(ownerId: string | null) {
  if (typeof window === "undefined") return;
  const current = binding();
  if (pending && pending.ownerId !== ownerId) return;
  if (current && current.ownerId !== ownerId) return;
  generation++;
  if (pending?.ownerId === ownerId) pending.controller.abort();
  // Stop OS delivery immediately even if the network is offline. Retain the
  // revocation receipt on failure so the next enable can retire it first.
  await disableNative();
  if (!current) return;
  localStorage.setItem(bindingKey, JSON.stringify({ ...current, enabled: false }));
  changed();
  await revoke(current);
  if (binding()?.id === current.id) localStorage.removeItem(bindingKey);
  changed();
}

export async function enableAppleTaskPush(ownerId: string, signal: AbortSignal) {
  return registerAppleTaskPush(ownerId, signal, true);
}

/** Refresh an existing account's consent without opening a permission prompt. */
export async function refreshAppleTaskPush(ownerId: string | null, signal: AbortSignal) {
  const previous = binding();
  if (!previous) return;
  if (previous.ownerId !== ownerId) {
    await clearAppleTaskPush(previous.ownerId);
    return;
  }
  if (!previous.enabled || pending || signal.aborted) return;
  const permission = await appleNotificationPermission();
  signal.throwIfAborted();
  if (permission === "denied" || permission === "not-determined") {
    await clearAppleTaskPush(ownerId);
    return;
  }
  if (permission !== "granted") return;
  return registerAppleTaskPush(ownerId!, signal, false);
}

async function registerAppleTaskPush(ownerId: string, signal: AbortSignal, prompt: boolean) {
  const native = bridge();
  if (!native || !uuid.test(ownerId)) throw new Error("Native notifications are unavailable.");
  if (pending) throw new Error("The previous notification request is still finishing. Try again.");
  const controller = new AbortController();
  const operation = { ownerId, controller };
  const epoch = ++generation;
  pending = operation;
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const previous = binding();
  let registered: Binding | null = null;
  let replaced = false;
  const current = () => {
    controller.signal.throwIfAborted();
    if (generation !== epoch || pending !== operation) throw new Error("Your account changed.");
  };
  const available = async () => {
    const status = await fetchWithTimeoutAuthenticated(
      `/api/push?expectedUserId=${encodeURIComponent(ownerId)}`,
      {
        headers: { "X-Kova-Owner": ownerId },
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "error",
        signal: controller.signal,
      },
    );
    const availability = await readJson(status);
    current();
    if (!status.ok || availability.appleReady !== true)
      throw new Error("Task notifications are not available for this app yet.");
    return availability;
  };
  try {
    current();
    if (prompt) await available();
    const token = await native.postMessage({
      action: prompt ? "request" : "refresh",
      id: crypto.randomUUID(),
    });
    current();
    if (typeof token !== "string" || !/^(?:[a-f0-9]{2}){16,256}$/u.test(token))
      throw new Error("Allow notifications for KovaGPT in iOS Settings and try again.");
    const tokenHash = [
      ...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
    ]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    current();
    if (!prompt) {
      const availability = await available();
      if (!Array.isArray(availability.devices)) throw new Error("Invalid notification status.");
      if (!availability.devices.some((device: { id?: unknown }) => device?.id === previous?.id)) {
        // A server-side revoke is authoritative; refreshing a device must not
        // silently undo it, even when the OS still grants notifications.
        await disableNative();
        if (binding()?.id === previous?.id) localStorage.removeItem(bindingKey);
        changed();
        return;
      }
      if (previous?.ownerId === ownerId && previous.enabled && previous.tokenHash === tokenHash)
        return;
    }
    if (previous) {
      await revoke(previous);
      replaced = true;
      if (binding()?.id === previous.id) localStorage.removeItem(bindingKey);
      current();
    }
    // Let this bounded write finish after cancellation so its receipt can be
    // revoked. No stale request may keep a subscription or mark the UI enabled.
    const response = await fetchWithTimeoutAuthenticated("/api/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Kova-Owner": ownerId },
      body: JSON.stringify({ action: "subscribe_apple", expectedUserId: ownerId, token }),
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
    });
    const data = await readJson(response);
    if (
      !response.ok ||
      !uuid.test(data?.id ?? "") ||
      !/^[A-Za-z0-9_-]{43}$/u.test(data?.deviceSecret ?? "")
    )
      throw new Error("Could not enable task notifications. Try again.");
    registered = {
      id: data.id,
      deviceSecret: data.deviceSecret,
      ownerId,
      enabled: true,
      tokenHash,
    };
    current();
    localStorage.setItem(bindingKey, JSON.stringify(registered));
    changed();
    current();
  } catch (error) {
    if (prompt || replaced || registered || controller.signal.aborted) {
      await disableNative().catch(() => {});
      const receipt = registered ?? binding();
      if (receipt) {
        try {
          localStorage.setItem(bindingKey, JSON.stringify({ ...receipt, enabled: false }));
          changed();
        } catch {
          /* Storage can be unavailable. */
        }
      }
    }
    if (registered) {
      try {
        await revoke(registered);
        if (binding()?.id === registered.id) localStorage.removeItem(bindingKey);
      } catch {
        // Retain the receipt for a later retry; OS delivery is already off.
      }
    }
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    if (pending === operation) pending = null;
  }
}
