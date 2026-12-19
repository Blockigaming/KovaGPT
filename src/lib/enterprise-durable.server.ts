import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readEnterpriseExecutionScope } from "@/lib/enterprise-feature-metering.server";
import { enterpriseOpenAiKey } from "@/lib/enterprise-principal.server";
import { workInputHash, type WorkRun } from "@/lib/work-execution-protocol.mjs";
import type { RunnerReceipt } from "@/lib/work-runner-transport.mjs";

const db = () => supabaseAdmin as unknown as SupabaseClient;
export function enterpriseWorkReasoning(effort?: string | null) {
  return (
    (
      {
        minimal: "lite",
        low: "lite",
        medium: "medium",
        high: "high",
        xhigh: "max",
        max: "ultra",
      } as Record<string, string>
    )[effort ?? "medium"] ?? "medium"
  );
}

export async function readEnterpriseWorkScope(
  client: unknown,
  actorId: string,
  organizationId: string,
) {
  return readEnterpriseExecutionScope({
    db: client as SupabaseClient,
    actorId,
    organizationId,
    feature: "work",
  });
}

export async function assertEnterpriseWorkScope(client: unknown, run: WorkRun) {
  enterpriseOpenAiKey();
  const organizationId = run.request.organizationId;
  if (!organizationId || run.enterpriseScope?.organizationId !== organizationId)
    throw new Error("work_enterprise_scope_invalid");
  const scope = await readEnterpriseWorkScope(client, run.ownerId, organizationId);
  if (
    scope.revision !== run.enterpriseScope.revision ||
    !(Number(scope.entitlements.models[run.model]) > 0) ||
    !scope.entitlements.reasoning.includes(
      enterpriseWorkReasoning(run.modelSelection?.reasoningEffort) as never,
    )
  )
    throw new Error("work_enterprise_entitlement_changed");
  return scope;
}

export async function enterpriseDurableRpc(
  name: string,
  parameters: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const { data, error } = await db()
    .rpc(name, parameters)
    .abortSignal(
      signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
    );
  if (error || data === false)
    throw new Error("work_enterprise_admission_or_settlement_unavailable", { cause: error });
  return data;
}

export async function reserveEnterpriseWorkStep(
  run: WorkRun,
  stepId: string,
  input: number,
  output: number,
  cost: number,
) {
  await assertEnterpriseWorkScope(db(), run);
  await enterpriseDurableRpc("reserve_enterprise_work_step", {
    p_actor: run.ownerId,
    p_run: run.id,
    p_step: stepId,
    p_epoch: run.epoch,
    p_model: run.model,
    p_reasoning: enterpriseWorkReasoning(run.modelSelection?.reasoningEffort),
    p_input: input,
    p_output: output,
    p_cost: cost,
  });
  return stepId;
}

export async function dispatchEnterpriseWorkStep(
  input: Record<string, unknown>,
  signal: AbortSignal,
) {
  if (!input.enterpriseScope) return;
  enterpriseOpenAiKey();
  await enterpriseDurableRpc(
    "dispatch_enterprise_work_step",
    {
      p_actor: input.ownerId,
      p_run: input.runId,
      p_step: input.stepId,
      p_epoch: input.epoch,
      p_input_hash: await workInputHash(input),
    },
    signal,
  );
}

export async function releaseEnterpriseWorkStep(
  ownerId: string,
  runId: string,
  reservationId: string,
) {
  return enterpriseDurableRpc("release_enterprise_work_step", {
    p_actor: ownerId,
    p_run: runId,
    p_step: reservationId,
  });
}

/** The DB binds a verified adapter receipt to the persisted step, including after cancellation. */
export async function settleEnterpriseWorkStep(
  run: WorkRun,
  receipt: RunnerReceipt,
  costMicros: number,
) {
  return enterpriseDurableRpc("finish_enterprise_work_step", {
    p_actor: run.ownerId,
    p_run: run.id,
    p_step: receipt.stepId,
    p_epoch: receipt.epoch,
    p_input_hash: receipt.inputHash,
    p_receipt_hash: await workInputHash(receipt),
    p_input: receipt.inputTokens,
    p_output: receipt.outputTokens,
    p_cost: costMicros,
  });
}
