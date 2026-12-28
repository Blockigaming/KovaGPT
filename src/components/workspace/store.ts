import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { empty, type Desk } from "./model.ts";
const prefix = "kova.workspace.1:";
const initial = empty();
const cache = new Map<string, { raw: string | null; value: Desk }>();
export function readDesk(owner?: string | null): Desk {
  if (!owner || typeof window === "undefined") return initial;
  const key = prefix + owner;
  try {
    const raw = localStorage.getItem(key);
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.value;
    const value = raw ? { ...empty(), ...JSON.parse(raw) } : empty();
    // Older previews stored an array per chat. Retain the most recently applied label.
    for (const [id, entry] of Object.entries(value.tags ?? {})) {
      if (!Array.isArray(entry)) continue;
      if (entry.length) value.tags[id] = entry.at(-1);
      else delete value.tags[id];
    }
    cache.set(key, { raw, value });
    return value;
  } catch {
    return initial;
  }
}
function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("kova-desk", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("kova-desk", refresh);
  };
}
export function useDesk(owner?: string | null) {
  const desk = useSyncExternalStore(
    subscribe,
    () => readDesk(owner),
    () => initial,
  );
  function save(change: Partial<Desk>) {
    if (!owner) return false;
    try {
      localStorage.setItem(prefix + owner, JSON.stringify({ ...readDesk(owner), ...change }));
      window.dispatchEvent(new Event("kova-desk"));
      return true;
    } catch {
      toast.error("Could not save workspace changes on this device.");
      return false;
    }
  }
  return [desk, save] as const;
}
