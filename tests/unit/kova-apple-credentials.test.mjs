import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import test from "node:test";
import {
  createAppleClientSecret,
  exchangeAppleNativeCredentials,
  verifyAppleIdentityToken,
  revokeAppleRefreshToken,
} from "../../src/lib/kova-apple-credentials.server.mjs";

const now = 1_800_000_000_000;
const nonce = "server-generated-fixture-nonce";
const expectedNonceDigest = createHash("sha256").update(nonce).digest("hex");
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256", use: "sig" };
const claims = {
  iss: "https://appleid.apple.com",
  aud: "com.kovagpt.chat",
  sub: "apple.fixture.subject",
  iat: now / 1000,
  exp: now / 1000 + 300,
  nonce,
  email: "owner@example.invalid",
  email_verified: "true",
};
const options = { keys: [jwk], expectedNonceDigest, now };
const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const signing = {
  teamId: "TEAM123456",
  keyId: "KEY1234567",
  privateKeyPem: ec.privateKey.export({ format: "pem", type: "pkcs8" }),
};
function token(overrides = {}, header = {}) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const encodedHeader = encode({ alg: "RS256", kid: "fixture", ...header });
  const encodedPayload = encode({ ...claims, ...overrides });
  const input = `${encodedHeader}.${encodedPayload}`;
  return `${input}.${sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url")}`;
}

test("Apple identity is bound to its provider and subject, with optional verified email", () => {
  assert.deepEqual(verifyAppleIdentityToken(token(), options), {
    provider: "apple",
    subject: claims.sub,
    email: claims.email,
    emailVerified: true,
  });
  for (const override of [{ email: undefined }, { email_verified: false }]) {
    assert.equal(verifyAppleIdentityToken(token(override), options).email, null);
  }
});

for (const [label, override] of Object.entries({
  issuer: { iss: "https://example.invalid" },
  audience: { aud: "another.app" },
  expiry: { exp: now / 1000 },
  old: { iat: now / 1000 - 601 },
  future: { iat: now / 1000 + 61 },
  nonce: { nonce: "another-nonce" },
  subject: { sub: "" },
  notBefore: { nbf: now / 1000 + 1 },
})) {
  test(`rejects invalid Apple ${label}`, () => {
    assert.throws(() => verifyAppleIdentityToken(token(override), options));
  });
}

test("rejects algorithm confusion, token-provided key, duplicate and wrong keys", () => {
  for (const header of [{ alg: "none" }, { jwk }, { jku: "https://example.invalid" }]) {
    assert.throws(() => verifyAppleIdentityToken(token({}, header), options));
  }
  assert.throws(() => verifyAppleIdentityToken(token(), { ...options, keys: [jwk, jwk] }));
  const wrongKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey;
  const wrongJwk = { ...jwk, ...wrongKey.export({ format: "jwk" }) };
  assert.throws(() => verifyAppleIdentityToken(token(), { ...options, keys: [wrongJwk] }));
});

test("client secret has fixed audience, bundle ID, short lifetime and ES256 signature", () => {
  const [header, payload, signature] = createAppleClientSecret({ ...signing, now }).split(".");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), {
    alg: "ES256",
    kid: signing.keyId,
  });
  assert.deepEqual(JSON.parse(Buffer.from(payload, "base64url")), {
    iss: signing.teamId,
    sub: claims.aud,
    aud: claims.iss,
    iat: now / 1000,
    exp: now / 1000 + 300,
  });
  assert.ok(
    verify(
      "sha256",
      Buffer.from(header + "." + payload),
      { key: ec.publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    ),
  );
});

test("code exchange pins Apple endpoints and rejects a different subject", async () => {
  const calls = [];
  let different = false;
  const fetchImpl = async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, "error");
    if (url === "https://appleid.apple.com/auth/keys") return Response.json({ keys: [jwk] });
    assert.equal(url, "https://appleid.apple.com/auth/token");
    assert.equal(init.method, "POST");
    assert.equal(init.body.get("client_id"), claims.aud);
    assert.equal(init.body.get("grant_type"), "authorization_code");
    assert.equal(init.body.get("code"), "fixture-code");
    return Response.json({
      id_token: token(different ? { sub: "other.subject" } : {}),
      refresh_token: "fixture-refresh-token",
    });
  };
  const request = {
    identityToken: token(),
    authorizationCode: "fixture-code",
    expectedNonceDigest,
    signing,
    fetchImpl,
    now,
  };
  const result = await exchangeAppleNativeCredentials(request);
  assert.equal(result.identity.subject, claims.sub);
  assert.equal(result.refreshToken, "fixture-refresh-token");
  assert.equal(calls.length, 2);
  different = true;
  await assert.rejects(exchangeAppleNativeCredentials(request));
  const previous = calls.length;
  await assert.rejects(
    exchangeAppleNativeCredentials({ ...request, identityToken: token({ nonce: "other" }) }),
  );
  assert.equal(calls.length, previous + 1);
});

test("Apple revocation accepts an empty 200 response, pins the endpoint and rejects failures", async () => {
  let status = 200;
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(url, "https://appleid.apple.com/auth/revoke");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(init.body.get("client_id"), "com.kovagpt.chat");
    assert.equal(init.body.get("token"), "fixture-refresh");
    assert.equal(init.body.get("token_type_hint"), "refresh_token");
    assert.equal(init.body.get("client_secret").split(".").length, 3);
    return new Response(null, { status });
  };
  const request = { refreshToken: "fixture-refresh", signing, fetchImpl, now };
  await revokeAppleRefreshToken(request);
  for (status of [400, 429, 500]) await assert.rejects(revokeAppleRefreshToken(request));
  assert.equal(calls, 4);
  await assert.rejects(revokeAppleRefreshToken({ ...request, refreshToken: "invalid\nvalue" }));
  assert.equal(calls, 4);
});
