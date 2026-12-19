/** Run only after all scoped allowances are admitted; keep ambiguous calls reserved. */
export async function withEnterpriseWorkFeatures(authorize, input, features, execute, signal) {
  if (!input.enterpriseScope) return execute();
  if (typeof authorize !== "function") throw new Error("work_enterprise_feature_unavailable");
  const grants = [];
  let started = false,
    settlementAttempted = false,
    began = 0;
  try {
    signal?.throwIfAborted();
    for (const feature of features) {
      const grant = await authorize(
        input,
        feature.feature,
        feature.units,
        signal,
        feature.operationId,
      );
      grants.push({ ...feature, grant });
    }
    for (const { grant } of grants) await grant.recheck();
    signal?.throwIfAborted();
    started = true;
    began = performance.now();
    const result = await execute();
    const seconds = Math.max(1, Math.ceil((performance.now() - began) / 1000));
    settlementAttempted = true;
    let settlementError;
    for (const { grant, units, duration } of grants) {
      const actual = duration
        ? Object.fromEntries(Object.keys(units).map((key) => [key, seconds]))
        : units;
      try {
        if (Object.keys(units).some((key) => actual[key] > units[key])) {
          // Never claim a shorter duration than the observed operation. Retain
          // this reservation for reconciliation, but still settle other grants.
          await grant.finish(null);
          throw new Error("work_enterprise_duration_exceeded");
        }
        if (!(await grant.finish(actual)))
          throw new Error("work_enterprise_settlement_unconfirmed");
      } catch (error) {
        // A combined browser/computer operation may have several immutable
        // reservations. An ambiguous receipt for one must not strand the rest.
        // Do not retry or refund a possibly committed settlement.
        settlementError ??=
          error instanceof Error ? error : new Error("work_enterprise_settlement_unconfirmed");
      }
    }
    if (settlementError) throw settlementError;
    for (const { grant } of grants) await grant.recheck();
    signal?.throwIfAborted();
    return result;
  } catch (error) {
    if (!settlementAttempted)
      for (const { grant, units } of grants) {
        await grant
          .finish(started ? null : Object.fromEntries(Object.keys(units).map((key) => [key, 0])))
          .catch(() => {});
      }
    throw error;
  }
}
