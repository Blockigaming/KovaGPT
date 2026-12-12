import { useEffect } from "react";
import { useUser } from "@/components/auth/ClerkSafe";
import { nativeKovaPlatform } from "@/lib/kova-native";

/** Native state follows the validated account, including sign-out and switches. */
export function NativeIOSAccount() {
  const { isLoaded, user } = useUser();
  const ownerId = isLoaded ? (user?.id ?? null) : null;
  useEffect(() => {
    if (nativeKovaPlatform() !== "ios") return;
    const controller = new AbortController();
    let clearSubscriptions: (() => void) | undefined;
    let refreshPush: typeof import("@/lib/pwa/apple-device").refreshAppleTaskPush | undefined;
    let loading: Promise<void> | null = null;
    let refreshing = false;
    const load = () => {
      if (loading || controller.signal.aborted) return;
      loading = Promise.all([import("@/lib/ios-subscriptions"), import("@/lib/pwa/apple-device")])
        .then(([subscriptions, push]) => {
          // A delayed chunk must never bind or register an account whose effect
          // was replaced. The runtime retains its existing transaction fences.
          if (controller.signal.aborted) return;
          clearSubscriptions = subscriptions.bindIOSSubscriptions(ownerId);
          refreshPush = push.refreshAppleTaskPush;
          refresh();
        })
        .catch(() => undefined)
        .finally(() => {
          loading = null;
        });
    };
    const refresh = () => {
      if (controller.signal.aborted) return;
      if (!refreshPush) {
        load();
        return;
      }
      if (!isLoaded || refreshing || controller.signal.aborted) return;
      refreshing = true;
      void refreshPush(ownerId, controller.signal)
        .catch(() => undefined)
        .finally(() => {
          refreshing = false;
        });
    };
    refresh();
    window.addEventListener("kova-native-foreground", refresh);
    return () => {
      controller.abort();
      clearSubscriptions?.();
      window.removeEventListener("kova-native-foreground", refresh);
    };
  }, [isLoaded, ownerId]);
  return null;
}
