import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";
import {
  applePushAuthorization,
  applePushConfiguration,
  appleTaskPushPayload,
  normalizeApplePushToken,
  sendAppleTaskPush,
} from "../../src/lib/pwa/apple-push.server.mjs";

const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const input = {
  enabled: "true",
  teamId: "TEAM123456",
  keyId: "KEY1234567",
  privateKeyPem: keys.privateKey.export({ format: "pem", type: "pkcs8" }),
  environment: "production",
};
const config = applePushConfiguration(input);
const token = "ab".repeat(32);
const now = 1_800_000_000_000;

function transport({ status = 200, body = "", oversized = false } = {}) {
  const calls = [];
  const session = new EventEmitter();
  session.destroy = () => session.emit("close");
  session.request = (headers) => {
    const stream = new EventEmitter();
    stream.close = () => {};
    stream.end = (payload) => {
      calls.push({ headers, payload: JSON.parse(payload) });
      queueMicrotask(() => {
        stream.emit("response", { ":status": status });
        if (oversized) stream.emit("data", Buffer.alloc(4097));
        else if (body) stream.emit("data", Buffer.from(body));
        stream.emit("end");
      });
    };
    return stream;
  };
  let origin;
  const connectImpl = (url, options) => {
    origin = url;
    assert.equal(options.minVersion, "TLSv1.2");
    queueMicrotask(() => session.emit("connect"));
    return session;
  };
  return { calls, connectImpl, origin: () => origin };
}

test("APNs configuration validates identifiers, environment and P-256 signing key", () => {
  assert.equal(config.topic, "com.kovagpt.chat");
  for (const patch of [
    { enabled: "false" },
    { environment: "https://attacker.invalid" },
    { environment: undefined },
    { teamId: "short" },
    { keyId: "../../key" },
    { privateKeyPem: "not a key" },
    { privateKeyPem: "x".repeat(8193) },
    {
      privateKeyPem: generateKeyPairSync("ec", { namedCurve: "secp384r1" }).privateKey.export({
        format: "pem",
        type: "pkcs8",
      }),
    },
  ])
    assert.equal(applePushConfiguration({ ...input, ...patch }), null);
});

test("APNs device token accepts opaque bounded even-length hex only", () => {
  assert.equal(normalizeApplePushToken(token), token);
  assert.equal(normalizeApplePushToken("cd".repeat(64)), "cd".repeat(64));
  for (const value of [
    null,
    "",
    "aa",
    "a".repeat(63),
    "AA".repeat(32),
    "a/".repeat(32),
    "ab".repeat(257),
  ])
    assert.throws(() => normalizeApplePushToken(value), /invalid_token/);
});

test("APNs provider authorization has verified ES256 signature and bounded token reuse", () => {
  const authorization = applePushAuthorization(config, now);
  const [header, claims, signature] = authorization.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), {
    alg: "ES256",
    kid: input.keyId,
  });
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")), {
    iss: input.teamId,
    iat: now / 1000,
  });
  assert.equal(
    verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      {
        key: keys.publicKey,
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(signature, "base64url"),
    ),
    true,
  );
  assert.equal(applePushAuthorization(config, now + 25 * 60_000), authorization);
  assert.notEqual(applePushAuthorization(config, now + 50 * 60_000), authorization);
});

test("APNs sends a generic task alert only to the pinned HTTP/2 endpoint after consent recheck", async () => {
  const wire = transport();
  let checked = false;
  const result = await sendAppleTaskPush(token, config, {
    signal: new AbortController().signal,
    now,
    assertCurrent: async () => {
      checked = true;
      assert.equal(wire.calls.length, 0);
    },
    connectImpl: wire.connectImpl,
  });
  assert.equal(result, "sent");
  assert.equal(checked, true);
  assert.equal(wire.origin(), "https://api.push.apple.com");
  assert.equal(wire.calls.length, 1);
  assert.equal(wire.calls[0].headers[":path"], `/3/device/${token}`);
  assert.equal(wire.calls[0].headers["apns-topic"], "com.kovagpt.chat");
  assert.equal(wire.calls[0].headers["apns-push-type"], "alert");
  assert.equal(wire.calls[0].headers["apns-expiration"], String(now / 1000 + 3600));
  assert.deepEqual(wire.calls[0].payload, appleTaskPushPayload());
  assert.deepEqual(Object.keys(wire.calls[0].payload).sort(), ["aps", "kind"]);
});

test("sandbox transport is explicit, and revoked consent sends no notification", async () => {
  const wire = transport();
  await assert.rejects(
    sendAppleTaskPush(
      token,
      { ...config, environment: "sandbox" },
      {
        signal: new AbortController().signal,
        now,
        assertCurrent: async () => {
          throw Error("revoked");
        },
        connectImpl: wire.connectImpl,
      },
    ),
    /revoked/,
  );
  assert.equal(wire.origin(), "https://api.sandbox.push.apple.com");
  assert.equal(wire.calls.length, 0);
});

test("APNs only expires an explicitly unregistered device; errors remain retriable", async () => {
  for (const [status, reason, expected] of [
    [410, "Unregistered", "expired"],
    [410, "Unknown", "retry"],
    [400, "BadDeviceToken", "retry"],
    [403, "ExpiredProviderToken", "retry"],
    [429, "TooManyRequests", "retry"],
    [500, "InternalServerError", "retry"],
  ]) {
    const wire = transport({ status, body: JSON.stringify({ reason }) });
    assert.equal(
      await sendAppleTaskPush(token, config, {
        signal: new AbortController().signal,
        now,
        assertCurrent: async () => {},
        connectImpl: wire.connectImpl,
      }),
      expected,
    );
  }
});

test("oversized APNs response is bounded and aborted delivery never sends", async () => {
  const wire = transport({ oversized: true });
  assert.equal(
    await sendAppleTaskPush(token, config, {
      signal: new AbortController().signal,
      now,
      assertCurrent: async () => {},
      connectImpl: wire.connectImpl,
    }),
    "retry",
  );
  const aborted = new AbortController();
  aborted.abort();
  const unused = transport();
  await assert.rejects(
    sendAppleTaskPush(token, config, {
      signal: aborted.signal,
      assertCurrent: async () => {},
      connectImpl: unused.connectImpl,
    }),
  );
  assert.equal(unused.origin(), undefined);
  assert.equal(unused.calls.length, 0);
});
