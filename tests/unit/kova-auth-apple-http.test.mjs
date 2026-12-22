import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as security from "../../src/lib/auth-security.mjs";
import * as contract from "../../src/lib/kova-auth-contract.mjs";
import * as reliability from "../../src/lib/endpoint-reliability.mjs";
import * as apple from "../../src/lib/kova-apple-credentials.server.mjs";

const source = ts.transpileModule(readFileSync("src/lib/kova-apple-auth.server.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const privateKey = crypto
  .generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  .privateKey.export({ format: "pem", type: "pkcs8" });
const origin = "https://kova.test";
const backend = "https://project.supabase.co";
const owner = "10000000-0000-4000-8000-000000000001";
const other = "20000000-0000-4000-8000-000000000002";
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");
const request = (path, body = {}, binding = "", headers = {}) =>
  new Request(origin + "/api/auth/apple/" + path, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", Cookie: binding, ...headers },
    body: JSON.stringify(body),
  });
const browserCookie = (response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-kova_apple="))
    ?.split(";")[0];

function harness(options = {}) {
  const env = {
    KOVA_AUTH_MODE: "supabase",
    KOVA_APPLE_AUTH_ENABLED: "true",
    KOVA_APPLE_PUBLIC_ORIGIN: origin,
    KOVA_APPLE_TEAM_ID: "TEAM123456",
    KOVA_APPLE_KEY_ID: "KEY1234567",
    KOVA_APPLE_PRIVATE_KEY_PEM: privateKey,
    KOVA_APPLE_REVOCATION_WORKER_SECRET: "w".repeat(43),
    SUPABASE_URL: backend,
    SUPABASE_PUBLISHABLE_KEY: "publishable-test",
    SUPABASE_SERVICE_ROLE_KEY: "service-test",
    CONNECTOR_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64"),
    ...options.env,
  };
  const stamp = Math.floor(Date.now() / 1000);
  const user = {
    id: owner,
    aud: "authenticated",
    role: "authenticated",
    email: "apple@example.invalid",
    email_confirmed_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    app_metadata: { provider: "apple" },
    user_metadata: {},
    identities: [
      {
        user_id: owner,
        provider: "apple",
        id: "apple-subject",
        identity_id: other,
        identity_data: { sub: "apple-subject" },
      },
    ],
    factors: options.mfa ? [{ id: other, factor_type: "totp", status: "verified" }] : [],
    ...options.user,
  };
  const claims = {
    sub: owner,
    iss: backend + "/auth/v1",
    aud: "authenticated",
    role: "authenticated",
    session_id: other,
    iat: stamp,
    exp: stamp + 3600,
    aal: "aal1",
    ...options.claims,
  };
  const session = {
    access_token: "hosted-access-token",
    refresh_token: "hosted-refresh-token",
    expires_in: 3600,
    expires_at: stamp + 3600,
    token_type: "bearer",
    user,
    provider_token: "must-not-return-provider-access",
    provider_refresh_token: "must-not-return-provider-refresh",
    ...options.session,
  };
  const calls = [],
    providerCalls = [],
    hostedCalls = [],
    logs = [],
    challenges = new Map();
  const retained = [],
    queued = [],
    clients = [];
  async function database(name, args) {
    calls.push([name, structuredClone(args)]);
    if (options.failRpc === name && !options.ambiguousFinish)
      return { error: { code: options.failCode ?? "XX000" } };
    let data;
    const row = challenges.get(args.p_challenge_digest_hex);
    switch (name) {
      case "kova_auth_apple_ready":
        data = options.ready !== false;
        break;
      case "kova_auth_create_apple_challenge":
        challenges.set(args.p_challenge_digest_hex, { ...args, consumed: false, finalized: false });
        data = true;
        break;
      case "kova_auth_consume_apple_challenge":
        if (!row || row.consumed || row.p_browser_digest_hex !== args.p_browser_digest_hex)
          return { error: { code: "P0001" } };
        row.consumed = true;
        data = [{ nonce_digest_hex: row.p_nonce_digest_hex, nonce_envelope: row.p_nonce_envelope }];
        break;
      case "kova_auth_stage_apple_credentials":
        assert.equal(row?.consumed, true);
        row.staged = { ...args };
        data = true;
        break;
      case "kova_auth_check_apple_target":
        data = [{ account_id: options.target ?? null }];
        break;
      case "kova_auth_finish_apple":
        assert.equal(row?.staged?.p_provider_subject, args.p_provider_subject);
        assert.equal(row?.staged?.p_refresh_envelope, args.p_refresh_envelope);
        row.finalized = true;
        retained.push(args);
        data = true;
        if (options.ambiguousFinish) return { error: { code: null } };
        break;
      case "kova_auth_reject_apple_challenge":
        data = Boolean(row?.staged && !row.finalized);
        if (data) queued.push(row.staged);
        break;
      case "kova_auth_claim_apple_revocation":
        data = queued.length ? [{ id: other, refresh_envelope: queued[0].p_refresh_envelope }] : [];
        break;
      case "kova_auth_ack_apple_revocation":
        if (args.p_revoked) queued.shift();
        data = true;
        break;
      default:
        throw new Error("Unexpected RPC: " + name);
    }
    return { data, error: null };
  }
  const modules = {
    "node:crypto": crypto,
    "@supabase/supabase-js": {
      createClient(url, key, config) {
        clients.push({ url, key, config });
        return {
          auth: {
            async signInWithIdToken(input) {
              hostedCalls.push(["signInWithIdToken", input]);
              return {
                data: { session: options.noSession ? null : session, user },
                error: options.hostedFailure ? new Error("provider rejected") : null,
              };
            },
            async getUser(token) {
              hostedCalls.push(["getUser", token]);
              return {
                data: { user },
                error: options.userFailure ? new Error("unavailable") : null,
              };
            },
            async getClaims(token) {
              hostedCalls.push(["getClaims", token]);
              return {
                data: { claims },
                error: options.claimsFailure ? new Error("bad signature") : null,
              };
            },
            async updateUser(input) {
              hostedCalls.push(["updateUser", input]);
              return { data: { user }, error: null };
            },
            admin: {
              async signOut(token, scope) {
                hostedCalls.push(["signOut", token, scope]);
                return { error: options.cleanupFailure ? new Error("unavailable") : null };
              },
            },
          },
        };
      },
    },
    "@/integrations/supabase/client.server": {
      supabaseAdmin: {
        rpc(name, args) {
          return {
            abortSignal(signal) {
              assert.ok(signal instanceof AbortSignal);
              return database(name, args);
            },
          };
        },
      },
    },
    "@/lib/auth-security.mjs": security,
    "@/lib/kova-auth-contract.mjs": {
      ...contract,
      resolveKovaAuthMode: () => contract.resolveKovaAuthMode(env),
    },
    "@/lib/chat-ingress.server.mjs": { resolveAnonymousClientKey: () => "fixture-client" },
    "@/lib/distributed-rate-limit.server": {
      consumeApplicationRateLimit: async () => options.limit ?? { allowed: true },
    },
    "@/lib/endpoint-reliability.mjs": reliability,
    "@/lib/kova-apple-credentials.server.mjs": {
      ...apple,
      async exchangeAppleNativeCredentials(input) {
        providerCalls.push(["exchange", input]);
        if (options.appleFailure) throw new Error("apple_credentials_invalid");
        return {
          identity: {
            provider: "apple",
            subject: "apple-subject",
            email: "apple@example.invalid",
            emailVerified: true,
            ...options.identity,
          },
          refreshToken: "sensitive-apple-refresh",
        };
      },
      async revokeAppleRefreshToken(input) {
        providerCalls.push(["revoke", input]);
        if (options.revocationFailure) throw new Error("apple unavailable");
      },
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    AbortSignal,
    TextDecoder,
    Buffer,
    Error,
    TypeError,
    Date,
    process: { env },
    console: { warn: (...args) => logs.push(args) },
    fetch: async (url, init) => {
      assert.equal(url, backend + "/auth/v1/settings");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.apikey, "publishable-test");
      return options.settingsOversized
        ? new Response("x".repeat(65 * 1024))
        : Response.json({ external: { apple: options.providerEnabled !== false } });
    },
    require(name) {
      assert.ok(Object.hasOwn(modules, name), "Unexpected module: " + name);
      return modules[name];
    },
  });
  return {
    ...exports,
    calls,
    providerCalls,
    hostedCalls,
    logs,
    challenges,
    retained,
    queued,
    clients,
  };
}
async function begin(h) {
  const response = await h.handleAppleOptions(request("options"));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(response.headers.getSetCookie()[0].includes("HttpOnly; Secure; SameSite=Strict"));
  return { ...(await response.json()), binding: browserCookie(response) };
}
const proof = (flow, binding = flow.binding) =>
  request(
    "verify",
    {
      challenge: flow.challenge,
      identityToken: "native-token",
      authorizationCode: "single-use-code",
      displayName: "Owner",
    },
    binding,
  );

test("hosted Apple readiness requires live hosted mode, enabled provider, guarded database and complete configuration", async () => {
  for (const variation of [
    { env: { KOVA_AUTH_MODE: "kova" } },
    { env: { KOVA_AUTH_MODE: "dual" } },
    { env: { KOVA_APPLE_AUTH_ENABLED: "false" } },
    { env: { KOVA_APPLE_PUBLIC_ORIGIN: "http://bad.test" } },
    { env: { KOVA_APPLE_PRIVATE_KEY_PEM: "invalid" } },
    { env: { CONNECTOR_ENCRYPTION_KEY: "" } },
    { env: { SUPABASE_PUBLISHABLE_KEY: "" } },
    { env: { SUPABASE_SERVICE_ROLE_KEY: "" } },
    { env: { KOVA_APPLE_REVOCATION_WORKER_SECRET: "" } },
    { ready: false },
    { providerEnabled: false },
    { settingsOversized: true },
  ]) {
    const h = harness(variation);
    assert.deepEqual(await (await h.handleAppleAvailability(new Request(origin))).json(), {
      available: false,
    });
    assert.notEqual((await h.handleAppleOptions(request("options"))).status, 200);
    assert.equal(h.hostedCalls.length, 0);
  }
  // Existing production policy still resolves stale owned config to Supabase.
  const production = harness({ env: { KOVA_AUTH_MODE: "kova", AZURE_ENVIRONMENT: "production" } });
  assert.deepEqual(await (await production.handleAppleAvailability(new Request(origin))).json(), {
    available: true,
  });
});

test("Apple rejects cross-origin, authenticated, malformed and unthrottled requests before issuing a challenge", async () => {
  const h = harness();
  for (const Origin of ["https://attacker.invalid", ""])
    assert.equal((await h.handleAppleOptions(request("options", {}, "", { Origin }))).status, 403);
  assert.equal(
    (await h.handleAppleOptions(request("options", {}, "", { Authorization: "Bearer existing" })))
      .status,
    409,
  );
  assert.equal((await h.handleAppleOptions(request("options", { extra: true }))).status, 400);
  assert.equal(
    (await h.handleAppleOptions(request("options", { extra: "x".repeat(512) }))).status,
    413,
  );
  assert.equal(
    (await h.handleAppleOptions(request("options", {}, "", { "Content-Type": "text/plain" })))
      .status,
    415,
  );
  assert.equal(h.calls.length, 0);
  const limited = harness({ limit: { allowed: false, status: "unavailable", retryAfter: 60 } });
  assert.equal((await limited.handleAppleOptions(request("options"))).status, 503);
  assert.equal(limited.calls.length, 0);
});

test("raw nonce is encrypted, native receives its hash, and secret envelopes enforce purpose and integrity", async () => {
  const h = harness();
  const flow = await begin(h);
  const stored = h.challenges.get(sha(flow.challenge));
  const raw = h.decryptAppleSecret(stored.p_nonce_envelope, "nonce");
  assert.match(raw, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(sha(raw), flow.nonce);
  assert.equal(sha(flow.nonce), stored.p_nonce_digest_hex);
  assert.ok(!stored.p_nonce_envelope.includes(raw));
  assert.throws(() => h.decryptAppleSecret(stored.p_nonce_envelope, "refresh"));
  assert.throws(() =>
    h.decryptAppleSecret(stored.p_nonce_envelope.replace("apple1.", "other."), "nonce"),
  );
});

test("transferred proof cannot consume its issuing browser challenge or contact Apple", async () => {
  const h = harness();
  const flow = await begin(h);
  for (const binding of ["", "__Host-kova_apple=" + crypto.randomBytes(32).toString("base64url")])
    assert.equal((await h.handleAppleVerify(proof(flow, binding))).status, 401);
  assert.equal(h.providerCalls.length, 0);
  assert.equal((await h.handleAppleVerify(proof(flow))).status, 200);
  assert.equal((await h.handleAppleVerify(proof(flow))).status, 401);
  assert.equal(h.providerCalls.filter(([name]) => name === "exchange").length, 1);
});

test("native and code proof are retained before a hosted session is returned without Apple credentials", async () => {
  const h = harness();
  const flow = await begin(h);
  const response = await h.handleAppleVerify(proof(flow));
  assert.equal(response.status, 200, await response.clone().text());
  const payload = await response.json();
  assert.equal(payload.authProvider, "supabase");
  assert.equal(payload.session.user.id, owner);
  assert.equal(payload.session.access_token, "hosted-access-token");
  assert.equal(payload.mfaRequired, false);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(
    response.headers.getSetCookie().every((value) => !value.startsWith("__Host-kova_session")),
  );
  assert.doesNotMatch(JSON.stringify(payload), /sensitive-apple|must-not-return/);
  const signIn = h.hostedCalls.find(([name]) => name === "signInWithIdToken")[1];
  assert.equal(signIn.provider, "apple");
  assert.equal(signIn.token, "native-token");
  assert.equal(sha(signIn.nonce), flow.nonce);
  assert.equal(h.providerCalls[0][1].expectedNonceDigest, sha(flow.nonce));
  assert.equal(
    h.decryptAppleSecret(h.retained[0].p_refresh_envelope, "refresh"),
    "sensitive-apple-refresh",
  );
  const names = h.calls.map(([name]) => name);
  assert.ok(
    names.indexOf("kova_auth_stage_apple_credentials") <
      names.indexOf("kova_auth_check_apple_target"),
  );
  assert.equal(h.clients[0].config.auth.persistSession, false);
  assert.equal(h.clients[0].config.auth.autoRefreshToken, false);
  assert.deepEqual(h.logs, []);
});

test("existing verified MFA returns only the hosted AAL1 session for the existing MFA gate", async () => {
  const h = harness({ mfa: true, target: owner });
  const response = await h.handleAppleVerify(proof(await begin(h)));
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.mfaRequired, true);
  assert.equal(result.session.access_token, "hosted-access-token");
  assert.ok(!h.hostedCalls.some(([name]) => name === "updateUser"));
  assert.ok(!h.calls.some(([name]) => /mfa/u.test(name)));
});

test("hosted refresh tokens remain opaque and accept a short provider-issued value", async () => {
  const h = harness({ session: { refresh_token: "short" } });
  const response = await h.handleAppleVerify(proof(await begin(h)));
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal((await response.json()).session.refresh_token, "short");
  for (const refresh_token of ["", "bad\nvalue", "x".repeat(8193)]) {
    const invalid = harness({ session: { refresh_token } });
    assert.equal((await invalid.handleAppleVerify(proof(await begin(invalid)))).status, 401);
  }
});

test("email collision stops before hosted login and durably queues the exchanged grant", async () => {
  const h = harness({ failRpc: "kova_auth_check_apple_target", failCode: "KVA02" });
  const response = await h.handleAppleVerify(proof(await begin(h)));
  assert.equal(response.status, 409);
  assert.equal(h.hostedCalls.length, 0);
  assert.equal(h.queued.length, 1);
});

test("failed Apple exchange consumes the challenge and never creates hosted authority", async () => {
  const h = harness({ appleFailure: true });
  const flow = await begin(h);
  assert.equal((await h.handleAppleVerify(proof(flow))).status, 401);
  assert.equal((await h.handleAppleVerify(proof(flow))).status, 401);
  assert.equal(h.providerCalls.length, 1);
  assert.equal(h.hostedCalls.length, 0);
});

test("failed durable staging never calls hosted login and attempts immediate Apple revocation", async () => {
  const h = harness({ failRpc: "kova_auth_stage_apple_credentials" });
  assert.equal((await h.handleAppleVerify(proof(await begin(h)))).status, 401);
  assert.equal(h.hostedCalls.length, 0);
  assert.equal(h.providerCalls.filter(([name]) => name === "revoke").length, 1);
});

test("banned, deleted, cross-account and invalid signed claims never expose the minted session", async () => {
  for (const variation of [
    { user: { banned_until: "infinity" } },
    { user: { deleted_at: new Date().toISOString() } },
    { user: { email_confirmed_at: null } },
    { user: { identities: [] } },
    { target: other },
    { claims: { sub: other } },
    { claims: { iss: "https://other.supabase.co/auth/v1" } },
    { claims: { aud: "other-audience" } },
    { claims: { exp: Math.floor(Date.now() / 1000) + 7200 } },
    { claims: { kova_auth: 1 } },
    { claims: { session_id: "invalid" } },
    { claims: { aal: "unexpected" } },
    { userFailure: true },
    { claimsFailure: true },
  ]) {
    const h = harness(variation);
    const response = await h.handleAppleVerify(proof(await begin(h)));
    assert.equal(response.status, 401, JSON.stringify(variation));
    assert.doesNotMatch(await response.text(), /hosted-access-token|hosted-refresh-token/);
    assert.deepEqual(
      h.hostedCalls.find(([name]) => name === "signOut"),
      ["signOut", "hosted-access-token", "local"],
    );
    assert.equal(h.retained.length, 0);
    assert.equal(h.queued.length, 1);
  }
});

test("failed final persistence revokes only the unreturned session and queues provider cleanup", async () => {
  const h = harness({ failRpc: "kova_auth_finish_apple", cleanupFailure: true });
  const response = await h.handleAppleVerify(proof(await begin(h)));
  assert.equal(response.status, 401);
  assert.equal(h.queued.length, 1);
  assert.equal(h.logs.length, 1);
  assert.doesNotMatch(JSON.stringify(h.logs), /hosted-access|hosted-refresh|sensitive-apple/);
});

test("ambiguous finish never deletes the user or revokes a committed retained Apple grant", async () => {
  const h = harness({ ambiguousFinish: true });
  const response = await h.handleAppleVerify(proof(await begin(h)));
  assert.equal(response.status, 401);
  assert.equal(h.retained.length, 1);
  assert.equal(h.queued.length, 0);
  assert.ok(h.hostedCalls.some(([name]) => name === "signOut"));
  assert.ok(!h.providerCalls.some(([name]) => name === "revoke"));
});

test("encrypted revocation work survives provider failure and acknowledges only successful delivery", async () => {
  const h = harness({ failRpc: "kova_auth_check_apple_target", failCode: "KVA02" });
  await h.handleAppleVerify(proof(await begin(h)));
  assert.deepEqual(
    JSON.parse(JSON.stringify(await h.runAppleRevocationBatch(AbortSignal.timeout(1000)))),
    { revoked: 1 },
  );
  assert.equal(h.queued.length, 0);
  const failing = harness({
    failRpc: "kova_auth_check_apple_target",
    failCode: "KVA02",
    revocationFailure: true,
  });
  await failing.handleAppleVerify(proof(await begin(failing)));
  assert.deepEqual(
    JSON.parse(JSON.stringify(await failing.runAppleRevocationBatch(AbortSignal.timeout(1000)))),
    { revoked: 0 },
  );
  assert.equal(failing.queued.length, 1);
  assert.ok(
    failing.calls
      .filter(([name]) => name === "kova_auth_ack_apple_revocation")
      .every(([, args]) => args.p_revoked === false),
  );
});
