import assert from "node:assert/strict";
import test from "node:test";
import { reactFixture } from "../helpers/kova-react-fixture.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture({ platform = "ios", defer = false, failFirst = false, loaded = true } = {}) {
  const calls = [];
  const loads = [];
  const signals = [];
  const window = new EventTarget();
  let auth = { isLoaded: loaded, user: { id: owner } };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  if (!defer) release();
  const subscriptions = {
    bindIOSSubscriptions: (ownerId) => {
      calls.push(["bind", ownerId]);
      return () => calls.push(["clear", ownerId]);
    },
  };
  const push = {
    refreshAppleTaskPush: async (ownerId, signal) => {
      calls.push(["push", ownerId]);
      signals.push(signal);
    },
  };
  let subscriptionAttempts = 0;
  const modules = {
    "@/components/auth/ClerkSafe": { useUser: () => auth },
    "@/lib/kova-native": { nativeKovaPlatform: () => platform },
  };
  // Missing runtime mocks on web/Android make an eager require fail immediately.
  if (platform === "ios") {
    modules["@/lib/ios-subscriptions"] = {
      then(resolve, reject) {
        loads.push("subscriptions");
        if (failFirst && ++subscriptionAttempts === 1)
          return Promise.reject(new Error("chunk unavailable")).then(resolve, reject);
        return gate.then(() => subscriptions).then(resolve, reject);
      },
    };
    modules["@/lib/pwa/apple-device"] = {
      then(resolve, reject) {
        loads.push("push");
        return gate.then(() => push).then(resolve, reject);
      },
    };
  }
  const rendered = reactFixture(
    "src/components/NativeIOSAccount.tsx",
    (exports) => exports.NativeIOSAccount,
    { modules, globals: { window, AbortController } },
  );
  return {
    ...rendered,
    calls,
    loads,
    signals,
    release,
    foreground: () => window.dispatchEvent(new Event("kova-native-foreground")),
    setOwner(ownerId, isLoaded = true) {
      auth = { isLoaded, user: ownerId ? { id: ownerId } : null };
    },
  };
}

test("web and Android never load native iOS purchase or push runtimes", async () => {
  for (const platform of [null, "android"]) {
    const f = fixture({ platform });
    await f.flush();
    f.foreground();
    await tick();
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.loads, []);
    f.unmount();
  }
});

test("a delayed runtime load binds only the latest resolved account", async () => {
  const f = fixture({ defer: true });
  await f.flush();
  assert.deepEqual(f.calls, []);
  f.setOwner(other);
  await f.flush();
  f.release();
  await f.flush();
  assert.deepEqual(f.calls, [
    ["bind", other],
    ["push", other],
  ]);
  assert.equal(f.signals[0].aborted, false);
  f.unmount();
  assert.equal(f.signals[0].aborted, true);
  assert.deepEqual(f.calls.at(-1), ["clear", other]);
});

test("unmount before runtime loading finishes cannot bind or refresh an account", async () => {
  const f = fixture({ defer: true });
  await f.flush();
  f.unmount();
  f.release();
  await tick();
  f.foreground();
  await tick();
  assert.deepEqual(f.calls, []);
  assert.equal(f.loads.length, 2);
});

test("loaded runtime keeps foreground refresh, owner cleanup and sign-out behavior", async () => {
  const f = fixture();
  await f.flush();
  f.foreground();
  await f.flush();
  assert.deepEqual(f.calls, [
    ["bind", owner],
    ["push", owner],
    ["push", owner],
  ]);
  f.setOwner(null);
  await f.flush();
  assert.deepEqual(f.calls.slice(-3), [
    ["clear", owner],
    ["bind", null],
    ["push", null],
  ]);
  assert.equal(f.signals[0].aborted, true);
  assert.equal(f.signals[1].aborted, true);
  assert.equal(f.signals[2].aborted, false);
  f.unmount();
  f.foreground();
  await tick();
  assert.equal(f.signals[2].aborted, true);
  assert.deepEqual(f.calls.at(-1), ["clear", null]);
});

test("unresolved auth can reset subscriptions without refreshing notification registration", async () => {
  const f = fixture({ loaded: false });
  await f.flush();
  assert.deepEqual(f.calls, [["bind", null]]);
  f.unmount();
});

test("a failed runtime load can retry on foreground without a duplicate account binding", async () => {
  const f = fixture({ failFirst: true });
  await f.flush();
  assert.deepEqual(f.calls, []);
  f.foreground();
  await f.flush();
  assert.deepEqual(f.calls, [
    ["bind", owner],
    ["push", owner],
  ]);
  f.foreground();
  await f.flush();
  assert.equal(f.calls.filter(([type]) => type === "bind").length, 1);
  f.unmount();
});
