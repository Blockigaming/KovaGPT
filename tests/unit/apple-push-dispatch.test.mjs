import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as apple from "../../src/lib/pwa/apple-push.server.mjs";
import * as vault from "../../src/lib/pwa/push-vault.server.mjs";
import * as policy from "../../src/lib/pwa/push-policy.mjs";

const source = ts.transpileModule(readFileSync("src/lib/pwa/push.server.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const owner = "11111111-1111-4111-8111-111111111111";
const device = "22222222-2222-4222-8222-222222222222";
const token = "ab".repeat(32);
const secret = "test-push-vault-secret-only";
const signing = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
  format: "pem",
  type: "pkcs8",
});

async function fixture(options = {}) {
  const env = {
    WEB_PUSH_ENABLED: "true",
    CONNECTOR_ENCRYPTION_KEY: secret,
    APNS_ENABLED: "true",
    APNS_TEAM_ID: "TEAM123456",
    APNS_KEY_ID: "KEY1234567",
    APNS_PRIVATE_KEY: signing,
    APNS_ENVIRONMENT: "production",
  };
  const rpcCalls = [];
  const sends = [];
  const filters = [];
  const row = {
    id: device,
    userId: owner,
    revision: 1,
    sealed: await vault.sealPushSubscription(
      { transport: "apple", token, environment: options.environment ?? "production" },
      owner,
      device,
      secret,
    ),
    eventId: "33333333-3333-4333-8333-333333333333",
    eventSource: options.eventSource ?? "application",
    eventAt: new Date().toISOString(),
  };
  let claimed = false;
  let checks = 0;
  const supabaseAdmin = {
    rpc(name, args) {
      assert.equal(name, "web_push_rpc");
      rpcCalls.push(args);
      let data = { ok: true };
      switch (args.p_operation) {
        case "status":
          data = { ready: true, devices: [] };
          break;
        case "subscribe":
          data = { id: args.p_data.id, revision: 1 };
          break;
        case "claim":
          data = claimed ? null : row;
          claimed = true;
          break;
        case "check":
          data =
            ++checks >= (options.revokeAt ?? Infinity)
              ? { eligible: false, skip: true }
              : { eligible: true, quietHours: null };
          break;
      }
      return { abortSignal: async () => ({ data, error: null }) };
    },
    from(table) {
      assert.equal(table, "app_notifications");
      const query = {
        select(columns) {
          assert.equal(columns, "type,source_entity");
          return query;
        },
        eq(name, value) {
          filters.push([name, value]);
          return query;
        },
        maybeSingle: () => ({
          abortSignal: async () => ({
            error: null,
            data: options.notification ?? {
              type: "task_result",
              source_entity: "scheduled_task:example",
            },
          }),
        }),
      };
      return query;
    },
  };
  const dependencies = {
    "@/integrations/supabase/client.server": { supabaseAdmin },
    "@/lib/runtime-env.server": { runtimeEnv: (name) => env[name] },
    "./push-policy.mjs": policy,
    "./push-vault.server.mjs": vault,
    "./web-push.server.mjs": {
      vapidAuthorization: async () => {
        throw Error("No VAPID configured");
      },
      sendWebPush: async () => assert.fail("Unexpected web push"),
    },
    "./android-push.server": {
      androidPushConfigured: () => false,
      sendAndroidTaskPush: async () => assert.fail("Unexpected Android push"),
      normalizeAndroidPushToken: () => assert.fail("Unexpected Android token"),
    },
    "./apple-push.server.mjs": {
      ...apple,
      sendAppleTaskPush: async (value, config, delivery) => {
        await delivery.assertCurrent();
        sends.push({ token: value, environment: config.environment });
        return "sent";
      },
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require(name) {
      assert.ok(name in dependencies, `Unexpected import ${name}`);
      return dependencies[name];
    },
    crypto,
    AbortSignal,
    TextEncoder,
    Uint8Array,
    Error,
  });
  return { api: exports, rpcCalls, sends, filters };
}

test("native Apple readiness is independent of browser VAPID and does not expose signing configuration", async () => {
  const f = await fixture();
  const status = await f.api.pushStatus(owner);
  assert.equal(status.ready, false);
  assert.equal(status.appleReady, true);
  assert.equal(status.androidReady, false);
  assert.equal(status.publicKey, null);
  assert.doesNotMatch(JSON.stringify(status), /PRIVATE KEY|TEAM123456|KEY1234567|production/);
});

test("Apple subscription token is encrypted and bound to the supplied verified owner and immutable row", async () => {
  const f = await fixture();
  const result = await f.api.subscribePush(owner, token, "apple");
  const registration = f.rpcCalls.find((value) => value.p_operation === "subscribe");
  assert.equal(registration.p_user_id, owner);
  assert.equal(registration.p_data.id, result.id);
  assert.equal(JSON.stringify(registration).includes(token), false);
  const decoded = await vault.openPushSubscription(
    registration.p_data.sealed,
    owner,
    result.id,
    secret,
  );
  assert.deepEqual(decoded, { transport: "apple", token, environment: "production" });
  await assert.rejects(
    vault.openPushSubscription(registration.p_data.sealed, device, result.id, secret),
  );
});

test("Apple dispatcher sends only the owner's scheduled task events and settles the leased row", async () => {
  const f = await fixture();
  const result = await f.api.runWebPushBatch(new AbortController().signal);
  assert.equal(result.processed, 1);
  assert.deepEqual(f.sends, [{ token, environment: "production" }]);
  assert.ok(f.filters.some(([name, value]) => name === "owner_id" && value === owner));
  assert.equal(f.rpcCalls.find((value) => value.p_operation === "settle").p_data.result, "sent");
});

test("Apple dispatch refuses agent/non-task events, revoked leases and environment mismatches", async () => {
  for (const options of [
    { eventSource: "agent" },
    { notification: { type: "billing_issue", source_entity: "scheduled_task:example" } },
    { notification: { type: "task_result", source_entity: "project:example" } },
    { revokeAt: 2 },
    { environment: "sandbox" },
  ]) {
    const f = await fixture(options);
    await f.api.runWebPushBatch(new AbortController().signal);
    assert.deepEqual(f.sends, []);
    assert.notEqual(
      f.rpcCalls.find((value) => value.p_operation === "settle").p_data.result,
      "sent",
    );
  }
});
