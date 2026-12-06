import type { SupabaseClient } from "@supabase/supabase-js";
import type { EnterprisePlan } from "./enterprise-sales-plan";
import { enterpriseReceiptUnits, runEnterpriseFeature } from "./enterprise-feature-execution.mjs";

export type EnterpriseFeature = keyof EnterprisePlan["entitlements"]["features"];
export type EnterpriseExecutionScope = {
  organizationId: string;
  role: "owner" | "admin" | "member";
  revision: number;
  entitlements: EnterprisePlan["entitlements"];
  validUntil: string | null;
};

type ScopeInput = {
  db: SupabaseClient;
  actorId: string;
  organizationId: string;
  feature: EnterpriseFeature;
  pluginId?: string;
  experimentalKey?: string;
  signal?: AbortSignal;
};
type ExecutionInput = ScopeInput & {
  requestId: string;
  units: Record<string, number>;
  costMicros: number;
};

function databaseSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(10_000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** Only the database's current contract and active membership supply authority. */
export async function readEnterpriseExecutionScope(
  input: ScopeInput,
): Promise<EnterpriseExecutionScope> {
  const { data, error } = await input.db
    .rpc("read_enterprise_execution_scope", {
      p_actor: input.actorId,
      p_org: input.organizationId,
      p_feature: input.feature,
      p_plugin: input.pluginId ?? null,
      p_experimental: input.experimentalKey ?? null,
    })
    .abortSignal(databaseSignal(input.signal));
  if (error) throw error;
  if (
    !data ||
    data.organizationId !== input.organizationId ||
    !["owner", "admin", "member"].includes(data.role) ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    data.entitlements?.features?.[input.feature] !== true ||
    !data.entitlements.limits ||
    !Array.isArray(data.entitlements.pluginIds) ||
    !Array.isArray(data.entitlements.experimentalKeys) ||
    (input.pluginId && !data.entitlements.pluginIds.includes(input.pluginId)) ||
    (input.experimentalKey && !data.entitlements.experimentalKeys.includes(input.experimentalKey))
  )
    throw new Error("enterprise_execution_scope_invalid");
  return data as EnterpriseExecutionScope;
}

/** Settlement remains possible after revocation: an accepted provider call still costs money. */
export async function finishEnterpriseFeature(input: {
  db: SupabaseClient;
  actorId: string;
  organizationId: string;
  requestId: string;
  units: Record<string, number> | null;
  costMicros: number | null;
}) {
  const { data, error } = await input.db
    .rpc("finish_enterprise_feature_usage", {
      p_actor: input.actorId,
      p_org: input.organizationId,
      p_req: input.requestId,
      p_units: input.units,
      p_cost: input.costMicros,
    })
    .abortSignal(databaseSignal());
  if (error) throw error;
  return data === true;
}

function execution(input: ExecutionInput, scope: EnterpriseExecutionScope) {
  const units = { ...input.units };
  let dispatchOwned = false;
  const recheck = async () => {
    const current = await readEnterpriseExecutionScope(input);
    if (current.revision !== scope.revision) throw new Error("enterprise_contract_changed");
  };
  const dispatch = async () => {
    const { data, error } = await input.db
      .rpc("dispatch_enterprise_feature_usage", {
        p_actor: input.actorId,
        p_org: input.organizationId,
        p_req: input.requestId,
        p_revision: scope.revision,
      })
      .abortSignal(databaseSignal(input.signal));
    if (error) throw error;
    if (data === true) dispatchOwned = true;
    return data === true;
  };
  const release = async () => {
    const { data, error } = await input.db
      .rpc("release_enterprise_execution", {
        p_actor: input.actorId,
        p_org: input.organizationId,
        p_req: input.requestId,
      })
      .abortSignal(databaseSignal());
    if (error) throw error;
    return data === true;
  };
  const finish = async (actual: Record<string, number> | null, cost: number | null) => {
    if (!dispatchOwned) {
      // Cancel atomically only while no other worker has claimed dispatch.
      if (cost === 0 && actual && Object.values(actual).every((value) => value === 0))
        return release();
      return false;
    }
    if (actual !== null) enterpriseReceiptUnits(actual, units);
    return finishEnterpriseFeature({ ...input, units: actual, costMicros: cost });
  };
  return {
    scope,
    requestId: input.requestId,
    feature: input.feature,
    units,
    costMicros: input.costMicros,
    recheck,
    dispatch,
    finish,
    release,
    async run<T>(
      execute: () => Promise<{ value: T; costMicros: number; units?: Record<string, number> }>,
    ): Promise<T> {
      try {
        return await runEnterpriseFeature({
          units,
          signal: input.signal ?? new AbortController().signal,
          reserve: async () => {},
          recheck,
          dispatch,
          execute,
          finish,
        });
      } catch (error) {
        // Includes an abort between prepare() and run(). The predicate in SQL
        // makes this safe if a durable worker has already claimed the request.
        if (!dispatchOwned) await release().catch(() => {});
        throw error;
      }
    },
  };
}

export async function prepareEnterpriseFeature(input: ExecutionInput) {
  input.signal?.throwIfAborted();
  const scope = await readEnterpriseExecutionScope(input);
  const { error } = await input.db
    .rpc("reserve_enterprise_execution", {
      p_actor: input.actorId,
      p_org: input.organizationId,
      p_req: input.requestId,
      p_revision: scope.revision,
      p_feature: input.feature,
      p_units: input.units,
      p_cost: input.costMicros,
      p_plugin: input.pluginId ?? null,
      p_experimental: input.experimentalKey ?? null,
    })
    .abortSignal(databaseSignal(input.signal));
  if (error) throw error;
  return execution(input, scope);
}

/** Restore server-persisted authority; a retry never reads organization headers. */
export async function restoreEnterpriseFeature(input: {
  db: SupabaseClient;
  actorId: string;
  organizationId: string;
  requestId: string;
  signal?: AbortSignal;
}) {
  const { data, error } = await input.db
    .from("enterprise_workspace_usage")
    .select("model,state,contract_revision,execution_context,feature_units,cost_micros")
    .eq("organization_id", input.organizationId)
    .eq("member_id", input.actorId)
    .eq("request_id", input.requestId)
    .abortSignal(databaseSignal(input.signal))
    .maybeSingle();
  if (error) throw error;
  if (!data || data.state !== "reserved" || !data.model?.startsWith("enterprise-feature:"))
    throw new Error("enterprise_execution_unavailable");
  const persisted: ExecutionInput = {
    ...input,
    feature: data.model.slice("enterprise-feature:".length) as EnterpriseFeature,
    pluginId: data.execution_context?.pluginId,
    experimentalKey: data.execution_context?.experimentalKey,
    units: data.feature_units,
    costMicros: data.cost_micros,
  };
  const scope = await readEnterpriseExecutionScope(persisted);
  if (scope.revision !== data.contract_revision) throw new Error("enterprise_contract_changed");
  return execution(persisted, scope);
}
