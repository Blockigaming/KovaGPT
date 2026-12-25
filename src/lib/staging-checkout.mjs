const STAGING_ORIGIN =
  "https://ca-kovagpt-staging.happyocean-f22e668f.eastus.azurecontainerapps.io";
const STAGING_DATABASE = "https://oztdrjtdglkizlewnulh.supabase.co";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;

/** A single configured test account may use the exact sandbox fixture. */
export function readStagingCheckoutConfiguration(environment) {
  const database = environment.SUPABASE_URL?.replace(/\/$/u, "");
  if (environment.AZURE_ENVIRONMENT !== "staging" || database !== STAGING_DATABASE) return null;
  let fixture;
  try {
    fixture = JSON.parse(environment.KOVA_STAGING_STRIPE_CHECKOUT ?? "null");
  } catch {
    return null;
  }
  if (
    !fixture ||
    !UUID.test(fixture.userId ?? "") ||
    !/^price_[A-Za-z0-9]+$/u.test(fixture.priceId ?? "") ||
    !/^[A-Za-z0-9_-]{1,200}$/u.test(fixture.couponId ?? "") ||
    !/^(?:sk|rk)_test_[A-Za-z0-9]+$/u.test(environment.STRIPE_SANDBOX_API_KEY ?? "")
  ) {
    return null;
  }
  return {
    userId: fixture.userId,
    priceId: fixture.priceId,
    couponId: fixture.couponId,
    returnUrl: `${STAGING_ORIGIN}/checkout/return?session_id={CHECKOUT_SESSION_ID}`,
  };
}

export function stagingCheckoutConfiguration(environment, lookupKey, userId) {
  if (environment.AZURE_ENVIRONMENT !== "staging") return null;
  const fixture = readStagingCheckoutConfiguration(environment);
  if (!fixture || lookupKey !== "plus_monthly" || fixture.userId !== userId)
    throw new Error("staging_checkout_configuration_unqualified");
  return fixture;
}
