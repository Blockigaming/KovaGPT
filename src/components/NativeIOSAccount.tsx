import { useEffect } from "react";
import { useUser } from "@/components/auth/ClerkSafe";
import { nativeKovaPlatform } from "@/lib/kova-native";
import { bindIOSSubscriptions } from "@/lib/ios-subscriptions";
import { refreshAppleTaskPush } from "@/lib/pwa/apple-device";

/** Native state follows the validated account, including sign-out and switches. */
export function NativeIOSAccount() {
  const { isLoaded, user } = useUser();
  const ownerId = isLoaded ? (user?.id ?? null) : null;
  useEffect(() => {
    if (nativeKovaPlatform() !== "ios") return;
    const clearSubscriptions = bindIOSSubscriptions(ownerId);
    const controller = new AbortController();
    let refreshing = false;
    const refresh = () => {
      if (!isLoaded || refreshing || controller.signal.aborted) return;
      refreshing = true;
      void refreshAppleTaskPush(ownerId, controller.signal)
        .catch(() => undefined)
        .finally(() => {
          refreshing = false;
        });
    };
    refresh();
    window.addEventListener("kova-native-foreground", refresh);
    return () => {
      controller.abort();
      clearSubscriptions();
      window.removeEventListener("kova-native-foreground", refresh);
    };
  }, [isLoaded, ownerId]);
  return null;
}
