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
    for (const { grant, units, duration } of grants) {
      const actual = duration
        ? Object.fromEntries(Object.keys(units).map((key) => [key, seconds]))
        : units;
      if (Object.keys(units).some((key) => actual[key] > units[key])) {
        await grant.finish(null);
        throw new Error("work_enterprise_duration_exceeded");
      }
      if (!(await grant.finish(actual))) throw new Error("work_enterprise_settlement_unconfirmed");
    }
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
