export function enterpriseReceiptUnits(actual, reserved) {
  if (!actual || typeof actual !== "object" || Array.isArray(actual))
    throw new Error("enterprise_feature_receipt_invalid");
  const keys = Object.keys(reserved);
  if (
    Object.keys(actual).length !== keys.length ||
    keys.some(
      (key) =>
        !Object.hasOwn(actual, key) ||
        !Number.isSafeInteger(actual[key]) ||
        actual[key] < 0 ||
        actual[key] > reserved[key],
    )
  )
    throw new Error("enterprise_feature_receipt_invalid");
  return Object.fromEntries(keys.map((key) => [key, actual[key]]));
}

/** Reserve once, dispatch only after authority is rechecked, and never refund an uncertain call. */
export async function runEnterpriseFeature({
  reserve,
  recheck,
  dispatch,
  execute,
  finish,
  signal,
  units,
}) {
  signal.throwIfAborted();
  await reserve();
  let dispatched = false;
  let settlementAttempted = false;
  try {
    signal.throwIfAborted();
    await recheck();
    signal.throwIfAborted();
    if (dispatch) {
      // A duplicate or a lost dispatch response may belong to another worker.
      // Never release that worker's reservation from this invocation.
      settlementAttempted = true;
      if (!(await dispatch())) throw new Error("enterprise_feature_dispatch_rejected");
      settlementAttempted = false;
    }
    signal.throwIfAborted();
    dispatched = true;
    const result = await execute();
    if (!result || !Number.isSafeInteger(result.costMicros) || result.costMicros < 0)
      throw new Error("enterprise_feature_receipt_invalid");
    const actualUnits = enterpriseReceiptUnits(result.units ?? units, units);
    settlementAttempted = true;
    if (!(await finish(actualUnits, result.costMicros)))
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
