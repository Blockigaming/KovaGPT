import assert from "node:assert/strict";
import test from "node:test";
import { createSyncModuleLoader } from "../../src/lib/sync-module-loader.mjs";
import { elements, loadUiModule } from "../helpers/ui-state-harness.mjs";

for (const [kind, module] of [
  ["history", { ChatHistorySyncRuntime: () => null, ChatHistorySyncStatus: () => null }],
  ["work", { WorkSyncRuntime: () => null, WorkSyncStatus: () => null }],
]) {
  const exports = Object.keys(module);

  test(`${kind}: runtime and status share one successful import regardless of arrival order`, async () => {
    for (const first of ["runtime", "status"]) {
      const imported = Promise.withResolvers();
      let calls = 0;
      const loader = createSyncModuleLoader(
        () => {
          calls += 1;
          return imported.promise;
        },
        exports,
        0,
      );
      const firstPhases = [];
      const secondPhases = [];
      const unsubscribeFirst = loader.subscribe(() => firstPhases.push(loader.getSnapshot().phase));
      const pending = loader.start();
      const unsubscribeSecond = loader.subscribe(() =>
        secondPhases.push(loader.getSnapshot().phase),
      );
      assert.equal(loader.start(), pending, `${first} shares its pending attempt`);
      imported.resolve(module);
      await pending;
      assert.equal(calls, 1);
      assert.equal(loader.getSnapshot().module, module);
      assert.deepEqual(firstPhases, ["loading", "ready"]);
      assert.deepEqual(secondPhases, ["ready"]);
      await loader.start();
      assert.equal(calls, 1, "mounting another control does not remount a loaded runtime");
      unsubscribeFirst();
      unsubscribeSecond();
    }
  });

  test(`${kind}: the second bounded import recovers a transient loading failure`, async () => {
    let calls = 0;
    const loader = createSyncModuleLoader(
      async () => {
        calls += 1;
        if (calls === 1) throw new TypeError("error loading dynamically imported module");
        return module;
      },
      exports,
      0,
    );
    await loader.start();
    assert.equal(calls, 2);
    assert.deepEqual(loader.getSnapshot(), { phase: "ready", module });
  });

  test(`${kind}: persistent failure waits for one shared manual retry and then recovers`, async () => {
    const imported = Promise.withResolvers();
    let recover = false;
    let calls = 0;
    const loader = createSyncModuleLoader(
      async () => {
        calls += 1;
        if (!recover) throw new TypeError("module file unavailable");
        return imported.promise;
      },
      exports,
      0,
    );
    await loader.start();
    assert.deepEqual(loader.getSnapshot(), { phase: "failed", module: null });
    await loader.start();
    assert.equal(calls, 2, "subsequent mounts do not create an unbounded retry loop");
    recover = true;
    const pending = loader.retry();
    assert.equal(loader.getSnapshot().phase, "retrying");
    assert.equal(loader.retry(), pending);
    assert.equal(loader.start(), pending);
    imported.resolve(module);
    await pending;
    assert.deepEqual(loader.getSnapshot(), { phase: "ready", module });
    await loader.retry();
    assert.equal(calls, 3, "a loaded runtime is not re-imported by a stale retry event");
  });

  test(`${kind}: every required component must be present before either can mount`, async () => {
    for (const missing of exports) {
      let complete = false;
      let calls = 0;
      const loader = createSyncModuleLoader(
        async () => {
          calls += 1;
          return complete
            ? module
            : Object.fromEntries(Object.entries(module).filter(([name]) => name !== missing));
        },
        exports,
        0,
      );
      await loader.start();
      assert.equal(calls, 2);
      assert.deepEqual(loader.getSnapshot(), { phase: "failed", module: null });
      complete = true;
      await loader.retry();
      assert.deepEqual(loader.getSnapshot(), { phase: "ready", module });
    }
  });

  test(`${kind}: another failed manual attempt remains recoverable with a stable server snapshot`, async () => {
    let calls = 0;
    const loader = createSyncModuleLoader(
      async () => {
        calls += 1;
        throw new TypeError("module file unavailable");
      },
      exports,
      0,
    );
    const initial = loader.getServerSnapshot();
    await loader.start();
    await loader.retry();
    assert.equal(calls, 4);
    assert.deepEqual(loader.getSnapshot(), { phase: "failed", module: null });
    assert.equal(loader.getServerSnapshot(), initial);
    assert.deepEqual(initial, { phase: "idle", module: null });
  });
}

test("failed sync notices require a resolved account and never mount failed runtimes", () => {
  let auth = { isLoaded: false, user: null };
  const failed = { phase: "failed", module: null };
  const loader = {
    getSnapshot: () => failed,
    getServerSnapshot: () => ({ phase: "idle", module: null }),
    subscribe: () => () => {},
    start: async () => {},
    retry: async () => {},
  };
  const module = loadUiModule("src/components/SyncRuntimeLoader.tsx", {
    react: {
      useEffect: () => {},
      useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    },
    "@/components/auth/ClerkSafe": { useUser: () => auth },
    "@/lib/sync-module-loader.mjs": { createSyncModuleLoader: () => loader },
    "@/lib/after-first-paint.mjs": { afterFirstPaint: () => () => {} },
  });
  const notice = (component) => {
    const node = component();
    return node.type(node.props);
  };
  for (const next of [
    { isLoaded: false, user: null },
    { isLoaded: false, user: { id: "previous-owner" } },
    { isLoaded: true, user: null },
  ]) {
    auth = next;
    assert.equal(notice(module.ChatHistoryStatus), null);
    assert.equal(notice(module.WorkSyncLoadNotice), null);
  }
  for (const id of ["first-owner", "second-owner"]) {
    auth = { isLoaded: true, user: { id } };
    for (const [component, href] of [
      [module.ChatHistoryStatus, "/"],
      [module.WorkSyncLoadNotice, "/work"],
    ]) {
      const tree = notice(component);
      assert.equal(elements(tree, (node) => node.props.role === "alert").length, 1);
      const [link] = elements(tree, (node) => node.type === "a");
      assert.equal(link.props.href, href);
      assert.equal(link.props.target, "_blank");
      assert.equal(link.props.rel, "noopener noreferrer");
    }
    assert.equal(module.ChatHistoryRuntime(), null);
    assert.equal(module.WorkSyncRuntime(), null);
    assert.equal(module.WorkSyncStatus(), null, "the shell owns the single Work loading notice");
  }
});
