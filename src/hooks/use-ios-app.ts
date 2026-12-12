import { useSyncExternalStore } from "react";
import { nativeKovaPlatform } from "@/lib/kova-native";

const subscribe = () => () => {};
const getSnapshot = () => nativeKovaPlatform() === "ios";
const getServerSnapshot = () => false;

/** Native bridge is installed before the page loads and stays fixed for its lifetime. */
export function useIOSApp(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
