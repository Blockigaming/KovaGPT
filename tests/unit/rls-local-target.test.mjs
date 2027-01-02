import assert from "node:assert/strict";
import test from "node:test";
import { assertSafeRlsTarget, localRlsCredentials } from "../../scripts/release/rls-two-user.mjs";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const key = (role, iss = "supabase-demo") =>
  `${encode({ alg: "HS256" })}.${encode({ role, iss })}.test-signature`;
const status = () => ({
  API_URL: "http://127.0.0.1:54321",
  ANON_KEY: key("anon"),
  SERVICE_ROLE_KEY: key("service_role"),
});

test("local RLS execution accepts only the default local CLI endpoint and local demo credentials", () => {
  assert.deepEqual(localRlsCredentials(status()), {
    supabaseUrl: "http://127.0.0.1:54321",
    publishableKey: key("anon"),
    serviceKey: key("service_role"),
  });
  for (const API_URL of [
    "https://mfbycmbjygcfkrsuepxf.supabase.co",
    "https://lstehqnzfcjqtigwjjac.supabase.co",
    "https://abcdefghijklmnopqrst.supabase.co",
    "http://localhost:54321",
    "http://127.0.0.1:54321.attacker.invalid",
    "http://127.0.0.1:54321/?redirect=remote",
    "http://user:password@127.0.0.1:54321",
    "http://127.0.0.1:54322",
  ])
    assert.throws(
      () => localRlsCredentials({ ...status(), API_URL }),
      /local_loopback_target_required/u,
    );
  for (const changes of [
    { SERVICE_ROLE_KEY: key("service_role", "supabase") },
    { ANON_KEY: key("service_role") },
    { SERVICE_ROLE_KEY: "sb_secret_hosted_key" },
    { SERVICE_ROLE_KEY: "private-malformed-key" },
    { ANON_KEY: "" },
  ])
    assert.throws(
      () => localRlsCredentials({ ...status(), ...changes }),
      /local_cli_credentials_required/u,
    );
});

test("the hosted mutation runner rejects known production even without an operator production-ref input", () => {
  for (const productionRef of [undefined, "", "abcdefghijklmnopqrst"]) {
    assert.throws(
      () =>
        assertSafeRlsTarget({
          supabaseUrl: "https://mfbycmbjygcfkrsuepxf.supabase.co",
          expectedRef: "mfbycmbjygcfkrsuepxf",
          productionRef,
          execute: true,
        }),
      /production_target_prohibited/u,
    );
  }
  for (const supabaseUrl of [
    "http://abcdefghijklmnopqrst.supabase.co",
    "https://user:password@abcdefghijklmnopqrst.supabase.co",
    "https://abcdefghijklmnopqrst.supabase.co:444",
    "https://abcdefghijklmnopqrst.supabase.co/redirect",
    "https://abcdefghijklmnopqrst.supabase.co?project=production",
    "https://abcdefghijklmnopqrst.supabase.co#fragment",
  ])
    assert.throws(
      () =>
        assertSafeRlsTarget({ supabaseUrl, expectedRef: "abcdefghijklmnopqrst", execute: true }),
      /target_mismatch/u,
    );
});
