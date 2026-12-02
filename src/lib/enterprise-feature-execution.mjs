/** Reserve once, dispatch only after authority is rechecked, and never refund an uncertain call. */
export async function runEnterpriseFeature({ reserve, recheck, execute, finish, signal, units }) {
  signal.throwIfAborted();
  await reserve();
  let dispatched = false;
  let settlementAttempted = false;
  try {
    signal.throwIfAborted();
    await recheck();
    signal.throwIfAborted();
    dispatched = true;
    const result = await execute();
    if (!result || !Number.isSafeInteger(result.costMicros) || result.costMicros < 0)
      throw new Error("enterprise_feature_receipt_invalid");
    settlementAttempted = true;
    if (!(await finish(units, result.costMicros)))
      throw new Error("enterprise_feature_settlement_unconfirmed");
    await recheck();
    signal.throwIfAborted();
    return result.value;
  } catch (error) {
    if (!settlementAttempted) {
      const empty = Object.fromEntries(Object.keys(units).map((key) => [key, 0]));
      // A provider may have accepted an interrupted call. Retain the reservation.
      await finish(dispatched ? null : empty, dispatched ? null : 0).catch(() => {});
    }
    throw error;
  }
}

/** The existing approved-price registry stores USD cents, not USD dollars. */
export function enterpriseCostMicros(minorUnits) {
  if (typeof minorUnits !== "number" || !Number.isFinite(minorUnits) || minorUnits < 0)
    throw new Error("enterprise_feature_pricing_invalid");
  const amount = Math.ceil(minorUnits * 10000);
  if (!Number.isSafeInteger(amount) || amount > 100000000)
    throw new Error("enterprise_feature_pricing_invalid");
  return amount;
}
