import assert from "node:assert/strict";
import test from "node:test";
import {
  readStagingCheckoutConfiguration,
  stagingCheckoutConfiguration,
} from "../../src/lib/staging-checkout.mjs";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const origin = "https://ca-kovagpt-staging.happyocean-f22e668f.eastus.azurecontainerapps.io";
const fixture = { userId, priceId: "price_fixture", couponId: "coupon_fixture" };
const staging = {
  AZURE_ENVIRONMENT: "staging",
  SUPABASE_URL: "https://oztdrjtdglkizlewnulh.supabase.co",
  KOVA_STAGING_STRIPE_CHECKOUT: JSON.stringify(fixture),
  STRIPE_SANDBOX_API_KEY: "sk_test_fixture",
};

test("sandbox checkout is bound to the isolated deployment and test account", () => {
  assert.deepEqual(stagingCheckoutConfiguration(staging, "plus_monthly", userId), {
    ...fixture,
    returnUrl: `${origin}/checkout/return?session_id={CHECKOUT_SESSION_ID}`,
  });
  const production = { ...staging, AZURE_ENVIRONMENT: "production" };
  assert.equal(stagingCheckoutConfiguration(production, "plus_monthly", userId), null);
  assert.equal(readStagingCheckoutConfiguration(production), null);
});

test("staging checkout fails closed on invalid configuration or a different plan or account", () => {
  for (const override of [
    { KOVA_STAGING_STRIPE_CHECKOUT: "" },
    { KOVA_STAGING_STRIPE_CHECKOUT: "{" },
    { SUPABASE_URL: "https://mfbycmbjygcfkrsuepxf.supabase.co" },
    { STRIPE_SANDBOX_API_KEY: "sk_live_fixture" },
  ]) {
    assert.throws(() =>
      stagingCheckoutConfiguration({ ...staging, ...override }, "plus_monthly", userId),
    );
  }
  assert.throws(() => stagingCheckoutConfiguration(staging, "pro_monthly", userId));
  assert.throws(() =>
    stagingCheckoutConfiguration(staging, "plus_monthly", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
  );
});
