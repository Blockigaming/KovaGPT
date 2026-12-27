import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as contract from "../../src/lib/kova-auth-contract.mjs";
import * as security from "../../src/lib/auth-security.mjs";
import * as validation from "../../src/lib/auth-validation-policy.mjs";
const owner = "10000000-0000-4000-8000-000000000001",
  session = "20000000-0000-4000-8000-000000000002";
const url = "https://oztdrjtdglkizlewnulh.supabase.co";
function fixture({
  allowed = false,
  mfa = false,
  invalid = false,
  expired = false,
  role = "supabase",
  urlOverride,
} = {}) {
  const sent = [];
  const exports = {};
  const modules = {
    "@supabase/supabase-js": {
      createClient: (_, key) =>
        key === "service"
          ? {
              rpc: async (name, args) => {
                assert.equal(name, "kova_hosted_verification");
                assert.equal(args.p_user, owner);
                assert.equal(args.p_session, session);
                assert.equal(args.p_action, "allowed");
                if (expired) throw Error("unavailable");
                return { data: { ok: true, allowed } };
              },
            }
          : {
              auth: {
                getUser: async () => ({
                  data: {
                    user: {
                      id: owner,
                      email_confirmed_at: "2026-01-01",
                      factors: mfa ? [{ status: "verified" }] : [],
                    },
                  },
                }),
                getClaims: async () => ({
                  data: {
                    claims: {
                      sub: owner,
                      session_id: session,
                      aal: "aal1",
                      ...(invalid ? { kova_auth: 0 } : {}),
                    },
                  },
                }),
              },
            },
    },
    "@/lib/billing-entitlement.server": {},
    "@/lib/auth-validation-policy.mjs": validation,
    "@/lib/auth-security.mjs": security,
    "@/lib/kova-auth-contract.mjs": { ...contract, resolveKovaAuthMode: () => role },
    "@/lib/kova-auth-crypto.server.mjs": {},
    "@/lib/kova-auth-store.server": {},
  };
  const source = ts.transpileModule(readFileSync("src/lib/api-auth.server.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, {
    exports,
    Response,
    URL,
    Error,
    TextDecoder,
    AbortSignal,
    process: {
      env: {
        SUPABASE_URL: urlOverride ?? url,
        SUPABASE_PUBLISHABLE_KEY: "public",
        SUPABASE_SERVICE_ROLE_KEY: "service",
      },
    },
    require: (n) => {
      assert.ok(Object.hasOwn(modules, n));
      return modules[n];
    },
    fetch: async (dest, init) => {
      assert.equal(dest.href, url + "/functions/v1/kova-hosted-verification");
      assert.equal(init.headers.authorization, "Bearer service");
      assert.equal(init.redirect, "error");
      sent.push(JSON.parse(init.body));
      return Response.json({ ok: true, enabled: true, required: true });
    },
  });
  const req = (
    overrides = {},
    body = {
      action: "status",
      user: "ignored",
      session: "ignored",
      phone: "ignored",
      hashes: ["ignored"],
    },
  ) =>
    new Request("https://staging.test/api/auth/mfa/factors", {
      method: "POST",
      headers: {
        authorization: "Bearer staging-fixture",
        "content-type": "application/json",
        "x-kova-owner": owner,
        origin: "https://staging.test",
        ...overrides,
      },
      body: JSON.stringify(body),
    });
  return { exports, sent, req };
}
test("pending caller can get their challenge but no account access", async () => {
  const { exports: api, sent, req } = fixture();
  assert.equal((await api.requireUser(req())).status, 403);
  const response = await api.handleHostedVerification(req());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(sent, [{ user: owner, session, action: "status" }]);
});
test("explicit verified session required at the server", async () => {
  for (const [scenario, expected] of [
    [{ allowed: true }, 200],
    [{ allowed: "true" }, 503],
    [{ expired: true }, 503],
    [{ mfa: true, allowed: true }, 403],
    [{ invalid: true, allowed: true }, 401],
  ]) {
    const f = fixture(scenario);
    const r = await f.exports.optionalUser(f.req());
    assert.equal(r?.userId === owner ? 200 : r.status, expected);
    assert.equal(f.sent.length, 0);
  }
});
test("reject wrong account, origin, forged or incompatible principal and malformed input", async () => {
  for (const [scenario, headers, body, expected] of [
    [{}, { "x-kova-owner": "different" }, undefined, 409],
    [{}, { origin: "https://different.test" }, undefined, 403],
    [{ mfa: true }, {}, undefined, 403],
    [{ invalid: true }, {}, undefined, 401],
    [{ role: "dual" }, {}, undefined, 404],
    [{ urlOverride: "https://other.invalid" }, {}, undefined, 404],
    [{}, {}, { action: "a".repeat(1400) }, 413],
  ]) {
    const f = fixture(scenario);
    const r = await f.exports.handleHostedVerification(f.req(headers, body));
    assert.equal(r.status, expected);
    assert.equal(f.sent.length, 0);
  }
});
