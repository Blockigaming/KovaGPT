import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { isolatedAuthOrigin } from "../../scripts/isolated-auth.mjs";

const ref = "abcdefghijklmnopqrst";
const origin = "https://" + ref + ".supabase.co";
const publishable = "sb_publishable_" + "x".repeat(24);
const settings = {
  KOVA_ISOLATED_AUTH_PROJECT_REF: ref,
  KOVA_BROWSER_PREVIEW: "node",
  VITE_SUPABASE_URL: origin,
  SUPABASE_URL: origin,
  VITE_SUPABASE_PUBLISHABLE_KEY: publishable,
  SUPABASE_PUBLISHABLE_KEY: publishable,
  VITE_KOVA_AUTH_MODE: "supabase",
  KOVA_AUTH_MODE: "supabase",
};
const resolve = (overrides = {}) =>
  isolatedAuthOrigin("auth-isolated", "build", { ...settings, ...overrides });

test("isolated checks require an explicit non-deployed Node build and matching public settings", () => {
  assert.equal(resolve(), origin);
  assert.equal(isolatedAuthOrigin("production", "build", {}), "");
  assert.throws(() => isolatedAuthOrigin("production", "build", settings));
  assert.throws(() => isolatedAuthOrigin("auth-isolated", "serve", settings));
  for (const name of Object.keys(settings)) assert.throws(() => resolve({ [name]: undefined }));
  for (const invalid of [
    { AZURE_ENVIRONMENT: "production" },
    { CONTAINER_APP_NAME: "ca-kovagpt-staging" },
    { SUPABASE_URL: origin + ".invalid" },
    { VITE_SUPABASE_URL: origin + "/other" },
    { SUPABASE_PUBLISHABLE_KEY: publishable + "x" },
    { KOVA_AUTH_MODE: "dual" },
    { VITE_KOVA_AUTH_MODE: "kova" },
    { VITE_KOVA_AUTH_ORIGIN: "https://other.invalid" },
    { VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED: "true" },
    { VITE_KOVA_STAGING_PHONE_ASSOCIATION: "true" },
  ])
    assert.throws(() => resolve(invalid));
  assert.equal(
    resolve({
      VITE_KOVA_STAGING_PHONE_ASSOCIATION: "true",
      VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY: "fixture-site-key",
    }),
    origin,
  );
});

test("even matching URLs cannot select production, shared staging or a malformed project", () => {
  for (const value of [
    "mfbycmbjygcfkrsuepxf",
    "oztdrjtdglkizlewnulh",
    ref + "x",
    "example.invalid",
    ref.toUpperCase(),
  ]) {
    const url = "https://" + value + ".supabase.co";
    assert.throws(() =>
      resolve({ KOVA_ISOLATED_AUTH_PROJECT_REF: value, VITE_SUPABASE_URL: url, SUPABASE_URL: url }),
    );
  }
});

for (const platform of ["browser", "node"]) {
  test(
    platform + " verification stays bound to the selected project and rejects runtime drift",
    async () => {
      for (const pin of ["", resolve()]) {
        const result = await build({
          entryPoints: ["src/lib/auth-security.mjs"],
          platform,
          bundle: true,
          write: false,
          format: "esm",
          define: { "import.meta.kovaIsolatedAuthOrigin": JSON.stringify(pin) },
        });
        const { hostedVerificationProject: eligible } = await import(
          "data:text/javascript;base64," +
            Buffer.from(result.outputFiles[0].contents).toString("base64")
        );
        const shared = "https://oztdrjtdglkizlewnulh.supabase.co";
        assert.equal(eligible(pin || shared), true);
        for (const other of [
          pin ? shared : origin,
          "https://mfbycmbjygcfkrsuepxf.supabase.co",
          origin + ".example.invalid",
          undefined,
        ]) {
          if (pin) assert.throws(() => eligible(other), /mismatch/);
          else assert.equal(eligible(other), false);
        }
      }
    },
  );
}
