import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { publishKovaNotice } from "@/components/KovaNotificationSurface";
import {
  pushApi,
  setPwaOwner,
  pwaMessage,
  enableDevicePush,
  disableDevicePush,
  type PushDeviceBinding,
} from "@/lib/pwa/client";
import {
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
} from "@/lib/principal-browser-storage.mjs";
import {
  canPromptInstall,
  noServerPrompt,
  subscribeInstallPrompt,
  promptPwaInstall,
} from "@/lib/pwa/install";
import {
  androidTaskPushEnabled,
  clearAndroidTaskPush,
  enableAndroidTaskPush,
} from "@/lib/pwa/android-device";
import {
  APPLE_TASK_PUSH_CHANGED,
  appleTaskPushEnabled,
  appleNotificationPermission,
  clearAppleTaskPush,
  enableAppleTaskPush,
} from "@/lib/pwa/apple-device";
import { nativeKovaPlatform, sendNativeKovaMessage } from "@/lib/kova-native";
type Status = {
  ready: boolean;
  publicKey: string | null;
  preferenceRevision: number;
  quietHours: { start: string; end: string; timeZone: string } | null;
  devices: { id: string; revision: number; createdAt: string }[];
};
export function PwaSettings({ ownerId }: { ownerId: string | null }) {
  const platform = useSyncExternalStore(noNativeSubscription, nativeKovaPlatform, noNativePlatform);
  if (platform) {
    return (
      <section
        className="space-y-3 rounded-lg border border-border p-4"
        aria-label="Native app settings"
      >
        <h4 className="text-sm font-medium">Native app settings</h4>
        <p className="text-xs text-muted-foreground">
          Use your device’s authentication to lock KovaGPT when you leave the app.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => sendNativeKovaMessage({ action: "device-lock" })}
          >
            Change device lock
          </Button>
          {platform === "android" && (
            <Button
              variant="outline"
              onClick={() => sendNativeKovaMessage({ action: "notifications" })}
            >
              Notification settings
            </Button>
          )}
        </div>
        {platform === "android" && ownerId && (
          <AndroidTaskNotificationSettings key={ownerId} ownerId={ownerId} />
        )}
        {platform === "ios" && ownerId && (
          <AppleTaskNotificationSettings key={ownerId} ownerId={ownerId} />
        )}
      </section>
    );
  }
  return <DeviceSettings key={ownerId ?? "signed-out"} ownerId={ownerId} />;
}
function AppleTaskNotificationSettings({ ownerId }: { ownerId: string }) {
  const [enabled, setEnabled] = useState(() => appleTaskPushEnabled(ownerId));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const refresh = () => {
      void appleNotificationPermission()
        .then((permission) => {
          if (mounted.current)
            setEnabled(appleTaskPushEnabled(ownerId) && permission === "granted");
        })
        .catch(() => {});
    };
    const reset = (event: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(event, ownerId)) return;
      pending.current?.abort();
      setEnabled(false);
    };
    refresh();
    window.addEventListener(APPLE_TASK_PUSH_CHANGED, refresh);
    window.addEventListener("kova-native-foreground", refresh);
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    return () => {
      mounted.current = false;
      pending.current?.abort();
      window.removeEventListener(APPLE_TASK_PUSH_CHANGED, refresh);
      window.removeEventListener("kova-native-foreground", refresh);
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    };
  }, [ownerId]);
  async function change() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      if (enabled) await clearAppleTaskPush(ownerId);
      else await enableAppleTaskPush(ownerId, controller.signal);
      if (mounted.current && !controller.signal.aborted) setEnabled(appleTaskPushEnabled(ownerId));
    } catch (error) {
      if (mounted.current && !controller.signal.aborted)
        setError(error instanceof Error ? error.message : "Could not change task notifications.");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <Button variant="outline" disabled={busy} onClick={() => void change()}>
        {enabled ? "Disable task notifications" : "Enable task notifications"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Get notified when a scheduled task has an update. Notification previews keep your task
        content private.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
function AndroidTaskNotificationSettings({ ownerId }: { ownerId: string }) {
  const [enabled, setEnabled] = useState(() => androidTaskPushEnabled(ownerId));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const reset = (event: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(event, ownerId)) return;
      pending.current?.abort();
      setEnabled(false);
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    return () => {
      pending.current?.abort();
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    };
  }, [ownerId]);
  async function change() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      if (enabled) await clearAndroidTaskPush(ownerId);
      else await enableAndroidTaskPush(ownerId, controller.signal);
      if (!controller.signal.aborted) setEnabled(!enabled);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "Could not change task notifications.");
      }
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <Button variant="outline" disabled={busy} onClick={() => void change()}>
        {enabled ? "Disable task notifications" : "Enable task notifications"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
function noNativeSubscription() {
  return () => {};
}
function noNativePlatform() {
  return null;
}

function DeviceSettings({ ownerId }: { ownerId: string | null }) {
  const canInstall = useSyncExternalStore(subscribeInstallPrompt, canPromptInstall, noServerPrompt);
  const [status, setStatus] = useState<Status | null>(null),
    [binding, setBinding] = useState<PushDeviceBinding | null>(null),
    [deviceReady, setDeviceReady] = useState(false),
    [permission, setPermission] = useState<NotificationPermission | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [quiet, setQuiet] = useState(false),
    [start, setStart] = useState("22:00"),
    [end, setEnd] = useState("07:00");
  const generation = useRef(0),
    controller = useRef<AbortController | null>(null),
    busyRef = useRef(false);
  const supported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const refreshPermission = useCallback(() => {
    setPermission(supported ? Notification.permission : null);
  }, [supported]);
  useEffect(() => {
    // Returning from browser site settings only reads permission. It must not
    // request permission, subscribe the device, or change account preferences.
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshPermission();
    };
    refreshPermission();
    window.addEventListener("focus", refreshPermission);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", refreshPermission);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshPermission]);
  const load = useCallback(async () => {
    refreshPermission();
    if (!ownerId || !supported) return;
    const current = ++generation.current;
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const localBinding = setPwaOwner(ownerId)
        .then(() => pwaMessage({ type: "BINDING", ownerId }, next.signal))
        .catch(() => null);
      const [value, local] = await Promise.all([pushApi(ownerId, next.signal), localBinding]);
      const state = value as unknown as Status;
      if (
        typeof state.ready !== "boolean" ||
        !Array.isArray(state.devices) ||
        state.devices.length > 5 ||
        !Number.isSafeInteger(state.preferenceRevision)
      )
        throw Error("invalid state");
      if (current !== generation.current) return;
      setStatus(state);
      setDeviceReady(local !== null);
      setBinding((local?.binding as PushDeviceBinding | null) ?? null);
      setQuiet(Boolean(state.quietHours));
      setStart(state.quietHours?.start ?? "22:00");
      setEnd(state.quietHours?.end ?? "07:00");
    } catch {
      if (current === generation.current) {
        setStatus(null);
        setDeviceReady(false);
        setBinding(null);
        setError("Notification settings could not be loaded.");
      }
    } finally {
      if (current === generation.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }, [ownerId, supported, refreshPermission]);
  const invalidate = useCallback(() => {
    generation.current++;
    controller.current?.abort();
  }, []);
  useEffect(() => {
    void load();
    const reset = (event: Event) => {
      if (ownerId && isPrincipalBrowserStorageClearedEvent(event, ownerId)) {
        invalidate();
        busyRef.current = false;
        setBusy(false);
        setDeviceReady(false);
        setBinding(null);
        setStatus(null);
      }
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    return () => {
      invalidate();
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    };
  }, [load, invalidate, ownerId]);
  const act = async (
    action: "enable" | "disable" | "preferences" | "revoke",
    device?: { id: string; revision: number },
  ) => {
    if (!ownerId || busyRef.current || !status) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const current = ++generation.current;
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    try {
      if (action === "enable") {
        if (!deviceReady || !status.ready || !status.publicKey) throw Error("Push is not enabled.");
        if (Notification.permission === "default") {
          publishKovaNotice({
            id: "notifications_permission",
            title: "Browser notification permission requested",
          });
        }
        await enableDevicePush(ownerId, status.publicKey, next.signal);
        if (current === generation.current && Notification.permission === "granted") {
          publishKovaNotice({
            id: "notification_preferences_updated",
            title: "Browser notifications enabled",
            confirmed: true,
          });
        }
      } else if (action === "disable") await disableDevicePush(ownerId, next.signal);
      else if (action === "preferences") {
        await pushApi(ownerId, next.signal, {
          action: "preferences",
          expectedRevision: status.preferenceRevision,
          quietHours: quiet
            ? { start, end, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
            : null,
        });
        if (current === generation.current) {
          publishKovaNotice({
            id: "notification_preferences_updated",
            title: "Notification quiet hours saved",
            confirmed: true,
          });
        }
      } else if (device)
        await pushApi(ownerId, next.signal, {
          action: "revoke",
          id: device.id,
          expectedRevision: device.revision,
        });
      if (current === generation.current) await load();
    } catch (cause) {
      if (
        current === generation.current &&
        action === "enable" &&
        Notification.permission === "denied"
      ) {
        publishKovaNotice({
          id: "notifications_blocked",
          title: "Browser notifications are blocked",
          message: "Allow notifications in your browser's site settings before enabling them.",
        });
      }
      if (current === generation.current)
        setError(
          cause instanceof Error ? cause.message : "The notification change did not complete.",
        );
    } finally {
      if (current === generation.current) {
        refreshPermission();
        busyRef.current = false;
        setBusy(false);
      }
    }
  };
  return (
    <section
      className="space-y-3 rounded-lg border border-border p-4"
      aria-labelledby="pwa-settings-title"
    >
      <h3 id="pwa-settings-title" className="text-sm font-medium">
        Installed app and browser notifications
      </h3>
      <p className="text-xs text-muted-foreground">
        Use your browser’s Install app or Add to Home Screen command. Installation does not cache
        your private chats or documents.
      </p>
      {canInstall && (
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void promptPwaInstall().catch(() =>
              setError("The install prompt did not open. Use your browser’s install command."),
            )
          }
        >
          Install KovaGPT
        </Button>
      )}
      {!ownerId ? (
        <p className="text-sm">Sign in to manage browser notifications.</p>
      ) : !supported ? (
        <p className="text-sm">
          This browser does not offer Web Push here. On supported mobile browsers, install KovaGPT
          first.
        </p>
      ) : (
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {busy && !status && (
            <p role="status" className="text-sm">
              Loading notification settings…
            </p>
          )}
          {status && !deviceReady && (
            <p role="status" className="text-sm">
              This browser’s subscription could not be checked. Select Refresh to try again.
            </p>
          )}
          {status && !status.ready && (
            <p className="text-sm">Browser notification delivery is not currently enabled.</p>
          )}
          {permission === "denied" ? (
            <p className="text-sm" role="status">
              Browser notifications are blocked. To allow them, open your browser’s site settings
              for KovaGPT and change Notifications to Allow, if available. Then return here or
              choose Refresh. KovaGPT cannot change this permission for you.
            </p>
          ) : status?.ready && deviceReady && permission === "default" ? (
            <p className="text-xs text-muted-foreground">
              Choose Enable browser notifications to ask this browser for permission.
            </p>
          ) : status?.ready && deviceReady && permission === "granted" && !binding ? (
            <p className="text-xs text-muted-foreground">
              Your browser allows notifications. Choose Enable browser notifications to subscribe
              this browser.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Notifications show only that an update is ready. Open KovaGPT to read private content.
            Turning them off affects this browser; other devices have their own subscriptions.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={
                busy ||
                !status?.ready ||
                !deviceReady ||
                permission === null ||
                permission === "denied" ||
                (Boolean(binding) && permission === "granted")
              }
              onClick={() => void act("enable")}
            >
              Enable browser notifications
            </Button>
            {binding && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void act("disable")}
              >
                Turn off on this browser
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void load()}>
              Refresh
            </Button>
          </div>
          {binding && (
            <p className="text-sm" role="status">
              {permission === "granted"
                ? "This browser is subscribed."
                : "This browser has a saved subscription, but browser notification permission is not granted."}
            </p>
          )}
          {status && (
            <div className="space-y-2 border-t pt-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={quiet}
                  disabled={busy}
                  onChange={(event) => setQuiet(event.target.checked)}
                />
                Quiet hours
              </label>
              {quiet && (
                <div className="flex flex-wrap gap-3 text-sm">
                  <label>
                    From{" "}
                    <input
                      aria-label="Quiet hours start"
                      type="time"
                      value={start}
                      disabled={busy}
                      onChange={(event) => setStart(event.target.value)}
                    />
                  </label>
                  <label>
                    Until{" "}
                    <input
                      aria-label="Quiet hours end"
                      type="time"
                      value={end}
                      disabled={busy}
                      onChange={(event) => setEnd(event.target.value)}
                    />
                  </label>
                  <span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
                </div>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void act("preferences")}
              >
                Save quiet hours
              </Button>
            </div>
          )}
          {status?.devices
            .filter((device) => device.id !== binding?.id)
            .map((device) => (
              <div key={device.id} className="flex items-center justify-between gap-2 text-sm">
                <span>Another browser · {new Date(device.createdAt).toLocaleDateString()}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void act("revoke", device)}
                >
                  Turn off
                </Button>
              </div>
            ))}
        </>
      )}
    </section>
  );
}
