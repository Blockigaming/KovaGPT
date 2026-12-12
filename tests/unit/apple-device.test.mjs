import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { readResponseBytesBounded } from "../../src/lib/endpoint-reliability.mjs";

const source = ts.transpileModule(readFileSync("src/lib/pwa/apple-device.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const key = "kova.apple-push.binding";

function fixture() {
  const storage = new Map();
  const actions = [];
  const requests = [];
  const revocations = [];
  let token = "ab".repeat(32);
  let permission = "granted";
  let ready = true;
  let revokeStatus = 200;
  let serverRevoked = false;
  let registrationResponse;
  let sequence = 0;
  const result = () =>
    Response.json({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++sequence).padStart(12, "0")}`,
      deviceSecret: "s".repeat(43),
      revision: 1,
    });
  const authFetch = async (url, init) => {
    requests.push({ url, init });
    if (init?.method === "POST") return registrationResponse ? registrationResponse() : result();
    return Response.json({
      appleReady: ready,
      devices: storage.has(key) && !serverRevoked ? [{ id: JSON.parse(storage.get(key)).id }] : [],
    });
  };
  const native = {
    postMessage: async ({ action }) => {
      actions.push(action);
      if (action === "status") return permission;
      if (action === "request" || action === "refresh") return token;
      return true;
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      if (name === "@/lib/auth-fetch") return { fetchWithTimeoutAuthenticated: authFetch };
      if (name === "@/lib/endpoint-reliability.mjs") return { readResponseBytesBounded };
      throw Error(`Unexpected dependency ${name}`);
    },
    window: { webkit: { messageHandlers: { kovaNotifications: native } }, dispatchEvent: () => {} },
    localStorage: {
      getItem: (name) => storage.get(name) ?? null,
      setItem: (name, value) => storage.set(name, value),
      removeItem: (name) => storage.delete(name),
    },
    fetch: async (url, init) => {
      revocations.push({ url, data: JSON.parse(init.body) });
      return Response.json({ ok: revokeStatus === 200 }, { status: revokeStatus });
    },
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Error,
    Event,
    crypto,
  });
  return {
    api: exports,
    actions,
    requests,
    revocations,
    storage,
    result,
    setToken: (value) => {
      token = value;
    },
    setPermission: (value) => {
      permission = value;
    },
    setReady: (value) => {
      ready = value;
    },
    setRevokeStatus: (value) => {
      revokeStatus = value;
    },
    revokeServerConsent: () => {
      serverRevoked = true;
    },
    deferRegistration: (getResponse) => {
      registrationResponse = getResponse;
    },
  };
}

test("notification module and permission reads never prompt or enroll a device", async () => {
  const f = fixture();
  assert.deepEqual(f.actions, []);
  assert.equal(await f.api.appleNotificationPermission(), "granted");
  assert.deepEqual(f.actions, ["status"]);
  await f.api.refreshAppleTaskPush(owner, new AbortController().signal);
  assert.deepEqual(f.actions, ["status"]);
  assert.equal(f.requests.length, 0);
});

test("explicit enable checks server readiness before asking native permission", async () => {
  const f = fixture();
  f.setReady(false);
  await assert.rejects(
    f.api.enableAppleTaskPush(owner, new AbortController().signal),
    /not available/,
  );
  assert.equal(f.actions.includes("request"), false);
  assert.equal(
    f.requests.some(({ init }) => init.method === "POST"),
    false,
  );
  assert.equal(f.api.appleTaskPushEnabled(owner), false);
});

test("successful registration is bound to the authenticated owner without storing the device token", async () => {
  const f = fixture();
  await f.api.enableAppleTaskPush(owner, new AbortController().signal);
  assert.equal(f.api.appleTaskPushEnabled(owner), true);
  assert.equal(f.api.appleTaskPushEnabled(other), false);
  const sent = f.requests.find(({ init }) => init.method === "POST");
  assert.equal(sent.init.headers["X-Kova-Owner"], owner);
  assert.deepEqual(JSON.parse(sent.init.body), {
    action: "subscribe_apple",
    expectedUserId: owner,
    token: "ab".repeat(32),
  });
  const binding = JSON.parse(f.storage.get(key));
  assert.equal(binding.ownerId, owner);
  assert.match(binding.tokenHash, /^[a-f0-9]{64}$/u);
  assert.equal(f.storage.get(key).includes("ab".repeat(32)), false);
});

test("foreground refresh gets a fresh token without permission prompt or needless re-subscription", async () => {
  const f = fixture();
  await f.api.enableAppleTaskPush(owner, new AbortController().signal);
  const count = f.requests.length;
  await f.api.refreshAppleTaskPush(owner, new AbortController().signal);
  assert.deepEqual(f.actions, ["request", "status", "refresh"]);
  assert.equal(f.requests.length, count + 1);
  assert.equal(f.revocations.length, 0);
  f.setToken("cd".repeat(32));
  await f.api.refreshAppleTaskPush(owner, new AbortController().signal);
  assert.equal(f.actions.filter((value) => value === "request").length, 1);
  assert.equal(f.revocations.length, 1);
  assert.equal(f.requests.filter(({ init }) => init.method === "POST").length, 2);
  assert.equal(f.api.appleTaskPushEnabled(owner), true);
});

test("account switch detaches the previous account without enrolling the next account", async () => {
  const f = fixture();
  await f.api.enableAppleTaskPush(owner, new AbortController().signal);
  const requests = f.requests.length;
  await f.api.refreshAppleTaskPush(other, new AbortController().signal);
  assert.equal(f.requests.length, requests);
  assert.equal(f.revocations.length, 1);
  assert.equal(f.actions.at(-1), "disable");
  assert.equal(f.storage.has(key), false);
  assert.equal(f.api.appleTaskPushEnabled(owner), false);
  assert.equal(f.api.appleTaskPushEnabled(other), false);
});

test(
  "logout during an in-flight registration revokes the late receipt",
  { timeout: 10_000 },
  async () => {
    const f = fixture();
    let complete;
    let started;
    const requestStarted = new Promise((resolve) => {
      started = resolve;
    });
    f.deferRegistration(
      () =>
        new Promise((resolve) => {
          complete = resolve;
          started();
        }),
    );
    const registration = f.api.enableAppleTaskPush(owner, new AbortController().signal);
    const rejected = assert.rejects(registration);
    await requestStarted;
    assert.ok(complete);
    await f.api.clearAppleTaskPush(owner);
    complete(f.result());
    await rejected;
    assert.equal(f.revocations.length, 1);
    assert.equal(f.storage.has(key), false);
    assert.equal(f.api.appleTaskPushEnabled(owner), false);
    assert.ok(f.actions.includes("disable"));
  },
);

test("offline revoke immediately stops OS delivery and keeps a disabled receipt for retry", async () => {
  const f = fixture();
  await f.api.enableAppleTaskPush(owner, new AbortController().signal);
  f.setRevokeStatus(503);
  await assert.rejects(f.api.clearAppleTaskPush(owner), /Could not disable/);
  assert.equal(f.actions.at(-1), "disable");
  assert.equal(f.api.appleTaskPushEnabled(owner), false);
  assert.equal(JSON.parse(f.storage.get(key)).enabled, false);
  f.setRevokeStatus(200);
  await f.api.clearAppleTaskPush(owner);
  assert.equal(f.storage.has(key), false);
});

test("revoked system permission detaches the existing subscription without another prompt", async () => {
  const f = fixture();
  await f.api.enableAppleTaskPush(owner, new AbortController().signal);
  f.setPermission("denied");
  await f.api.refreshAppleTaskPush(owner, new AbortController().signal);
  assert.equal(f.actions.filter((value) => value === "request").length, 1);
  assert.equal(f.revocations.length, 1);
  assert.equal(f.storage.has(key), false);
});

test("foreground token refresh cannot undo consent revoked on the server", async () => {
  const f = fixture();
  await f.api.enableAppleTaskPush(owner, new AbortController().signal);
  f.revokeServerConsent();
  await f.api.refreshAppleTaskPush(owner, new AbortController().signal);
  assert.equal(f.requests.filter(({ init }) => init.method === "POST").length, 1);
  assert.equal(f.actions.at(-1), "disable");
  assert.equal(f.storage.has(key), false);
  assert.equal(f.api.appleTaskPushEnabled(owner), false);
});
