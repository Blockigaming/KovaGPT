import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  EnterpriseWorkFeatureInvocation,
  RunnerConfiguration,
} from "./work-runner-transport.mjs";
import { enterpriseOpenAiKey } from "./enterprise-principal.server";

export async function projectEnterpriseWorkFeature(
  db: SupabaseClient,
  configuration: RunnerConfiguration,
  input: EnterpriseWorkFeatureInvocation,
) {
  if (input.phase !== "finish") enterpriseOpenAiKey();
  const { data, error } = await db
    .rpc("enterprise_work_feature", {
      p_runner: configuration.id,
      p_build: configuration.build,
      p_actor: input.ownerId,
      p_run: input.runId,
      p_step: input.stepId,
      p_epoch: input.epoch,
      p_input_hash: input.inputHash,
      p_feature: input.feature,
      p_operation: input.operationId ?? null,
      p_phase: input.phase,
      p_reservation: input.reservationId ?? null,
      p_units: input.units ?? null,
    })
    .abortSignal(AbortSignal.timeout(10000));
  if (error || !data) throw new Error("work_enterprise_feature_denied");
  return data;
}
