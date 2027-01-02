type StagingFixture = { userId: string; priceId: string; couponId: string; returnUrl: string };
export function readStagingCheckoutConfiguration(
  environment: Record<string, string | undefined>,
): StagingFixture | null;
export function stagingCheckoutConfiguration(
  environment: Record<string, string | undefined>,
  lookupKey: string,
  userId: string,
): StagingFixture | null;
