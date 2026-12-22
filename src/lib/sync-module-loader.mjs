/** One bounded import attempt shared by a sync runtime and its recovery controls. */
export function createSyncModuleLoader(load, requiredExports, retryDelayMs = 1500) {
  const initial = { phase: "idle", module: null };
  let snapshot = initial;
  let pending;
  const listeners = new Set();
  const publish = (phase, module = null) => {
    snapshot = { phase, module };
    for (const listener of listeners) listener();
  };
  const run = (retrying) => {
    if (pending) return pending;
    publish(retrying ? "retrying" : "loading");
    pending = (async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const module = await load();
          if (requiredExports.some((name) => typeof module?.[name] !== "function"))
            throw new Error("Sync components are unavailable");
          publish("ready", module);
          return;
        } catch {
          if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        }
      }
      publish("failed");
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  };
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initial,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => (snapshot.phase === "idle" ? run(false) : (pending ?? Promise.resolve())),
    retry: () => (snapshot.phase === "failed" ? run(true) : (pending ?? Promise.resolve())),
  };
}
