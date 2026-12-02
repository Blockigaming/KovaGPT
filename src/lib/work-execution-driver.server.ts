import type { AuthedCaller } from "@/lib/api-auth.server";
import { finalizeGeneration } from "@/lib/ai/accounting.server";
import {
  estimateMaximumCostUsd,
  OPENAI_TEXT_MODELS,
  KOVA_HOSTED_TEXT_MODELS,
} from "@/lib/ai/model-catalog.server";
import {
  configuredWorkRunnerAdapter,
  reserveWorkStepCost,
  settleWorkStepCost,
  releaseEnterpriseWorkStep,
} from "@/lib/work-runner.server";
import { createWorkExecutionRepository } from "@/lib/work-execution.server";
import { executeIsolatedWorkStep } from "@/lib/work-runner-protocol.mjs";
import {
  transitionWorkRun,
  runnerReady,
  estimateWorkStepInputTokens,
  remainingWorkPhaseInputTokens,
  workSpecialistWave,
  reconcileWorkRun,
  reconcileUndispatchedWorkRun,
} from "@/lib/work-execution-protocol.mjs";
import type { WorkRun } from "@/lib/work-execution-protocol.mjs";
import type { RunnerReceipt } from "@/lib/work-runner-transport.mjs";
import { publishVerifiedWorkOutputs } from "@/lib/work-output-publisher.server";

/** Called by a separately deployed authenticated dispatcher, never a host shell. */
export async function executeConfiguredWorkRun(caller: AuthedCaller, runId: string) {
  const repository = createWorkExecutionRepository(caller);
  const adapter = configuredWorkRunnerAdapter();
  let run = await repository.load(runId);
  if (run.status === "completed") return run;
  if (run.status === "queued" && run.deadline <= Date.now()) {
    const expired = await transitionWorkRun(
      run,
      { type: "recover" },
      { actor: "runner", runnerId: run.runnerId, expectedRevision: run.revision },
    );
    return repository.commit(expired, run.revision, crypto.randomUUID());
  }
  await repository.authorize(run);
  const runner = await adapter.attestation();
  const claimed = await transitionWorkRun(
    run,
    { type: "claim" },
    { actor: "runner", runnerId: runner.id, runner, expectedRevision: run.revision },
  );
  run = await repository.commit(claimed, run.revision, crypto.randomUUID());
  let result;
  try {
    result = await executeIsolatedWorkStep(
      {
        repository,
        adapter,
        costBroker: {
          async reserve(current, stepId) {
            const phaseInputs = remainingWorkPhaseInputTokens(current, stepId);
            const waveSize = workSpecialistWave(current).length || 1;
            const estimatedInputTokens =
              phaseInputs.slice(0, waveSize).reduce((sum, tokens) => sum + tokens, 0) ||
              estimateWorkStepInputTokens(current, stepId);
            const futureTokenFloor = phaseInputs
              .slice(waveSize)
              .reduce((sum, inputTokens) => sum + inputTokens + 1, 0);
            const remainingTokens = current.limits.maxTokens - current.usage.tokens;
            let outputTokens = Math.min(
              current.modelSelection?.maxOutputTokens ?? 2048,
              remainingTokens - estimatedInputTokens - futureTokenFloor,
            );
            const model = [...OPENAI_TEXT_MODELS, ...KOVA_HOSTED_TEXT_MODELS].find(
              (item) => item.id === current.model,
            );
            if (!model || outputTokens < waveSize) throw new Error("work_budget_exceeded");
            const futureCostFloor = phaseInputs
              .slice(waveSize)
              .reduce(
                (sum, inputTokens) =>
                  sum + Math.max(1, Math.ceil(estimateMaximumCostUsd(model, inputTokens, 1) * 1e6)),
                0,
              );
            const currentCostCap =
              current.limits.maxCostMicros - current.usage.costMicros - futureCostFloor;
            let low = 0,
              high = outputTokens;
            while (low < high) {
              const candidate = Math.ceil((low + high) / 2);
              const candidateCost = Math.max(
                1,
                Math.ceil(estimateMaximumCostUsd(model, estimatedInputTokens, candidate) * 1e6),
              );
              if (candidateCost <= currentCostCap) low = candidate;
              else high = candidate - 1;
            }
            outputTokens = low;
            if (outputTokens < waveSize) throw new Error("work_budget_exceeded");
            return reserveWorkStepCost(current, stepId, estimatedInputTokens, outputTokens);
          },
          async releaseUnused(reservation) {
            if (run.request.organizationId) {
              await releaseEnterpriseWorkStep(run.ownerId, run.id, reservation.id);
              return;
            }
            const model = [...OPENAI_TEXT_MODELS, ...KOVA_HOSTED_TEXT_MODELS].find(
              (item) => item.id === reservation.model,
            );
            if (!model) throw new Error("work_accounting_model_invalid");
            await finalizeGeneration({
              eventId: reservation.id,
              status: "aborted",
              model,
              inputTokens: 0,
              outputTokens: 0,
              latencyMs: 0,
              toolCalls: 0,
            });
          },
          async settle(current, receipt) {
            await settleWorkStepCost(current, { ...receipt, status: "completed" });
          },
        },
      },
      run.id,
      crypto.randomUUID(),
    );
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "work_budget_exceeded") throw error;
    const current = await repository.load(run.id);
    if (current.status !== "running" || current.step || current.epoch !== run.epoch) throw error;
    const failed = await transitionWorkRun(
      current,
      {
        type: "fail",
        evidence: ["The accepted Work phases exceeded the remaining token or cost budget."],
      },
      {
        actor: "runner",
        runnerId: current.runnerId,
        epoch: current.epoch,
        expectedRevision: current.revision,
      },
    );
    return repository.commit(failed, current.revision, crypto.randomUUID());
  }
  return finishVerifiedReceipt(caller, result.state, result.receipt, result.budgetViolation);
}

export async function finishVerifiedReceipt(
  caller: AuthedCaller,
  run: WorkRun,
  receipt: RunnerReceipt,
  budgetViolation = false,
) {
  const repository = createWorkExecutionRepository(caller);
  const outputs =
    !budgetViolation &&
    run.step?.id === receipt.stepId &&
    run.step.input.phase !== "specialist" &&
    !receipt.directive &&
    receipt.outputs.length
      ? await publishVerifiedWorkOutputs(caller, run, receipt)
      : [];
  let current = await repository.load(run.id);
  await repository.assertLease(current);
  const finished = await transitionWorkRun(
    current,
    { type: "finish_step", id: receipt.stepId, outputRefs: outputs, budgetViolation },
    {
      actor: "runner",
      runnerId: current.runnerId,
      epoch: current.epoch,
      expectedRevision: current.revision,
      accountingSettled: true,
      outputsVerified: true,
    },
  );
  current = await repository.commit(finished, current.revision, crypto.randomUUID());
  if (current.status !== "running") return current;
  const complete = await transitionWorkRun(
    current,
    {
      type: "complete",
      outputRefs: outputs,
      evidence: [`Verified runner output and accounting for step ${receipt.stepId}.`],
    },
    {
      actor: "runner",
      runnerId: current.runnerId,
      epoch: current.epoch,
      expectedRevision: current.revision,
      outputsVerified: true,
    },
  );
  return repository.commit(complete, current.revision, crypto.randomUUID());
}

/** A lost lease is observed durably; unknown remote effects never trigger a replay. */
export async function recoverConfiguredWorkRun(caller: AuthedCaller, runId: string) {
  const repository = createWorkExecutionRepository(caller),
    adapter = configuredWorkRunnerAdapter();
  let run = await repository.load(runId);
  const runner = await adapter.attestation();
  if (!runnerReady(runner) || runner.id !== run.runnerId || runner.build !== run.runnerBuild)
    throw new Error("work_runner_unavailable");
  if (run.lease && run.lease.expiresAt <= Date.now()) {
    const recovered = await transitionWorkRun(
      run,
      { type: "recover" },
      { actor: "runner", runnerId: runner.id, expectedRevision: run.revision },
    );
    run = await repository.commit(recovered, run.revision, crypto.randomUUID());
  }
  if (run.status === "paused" && !run.step && run.outputRefs.length) {
    const claimed = await transitionWorkRun(
      run,
      { type: "claim_reconciliation" },
      { actor: "runner", runnerId: runner.id, runner, expectedRevision: run.revision },
    );
    run = await repository.commit(claimed, run.revision, crypto.randomUUID());
    const completed = await transitionWorkRun(
      run,
      {
        type: "complete",
        outputRefs: run.outputRefs,
        evidence: ["Recovered previously verified saved outputs without repeating provider work."],
      },
      {
        actor: "runner",
        runnerId: runner.id,
        epoch: run.epoch,
        expectedRevision: run.revision,
        outputsVerified: true,
      },
    );
    return repository.commit(completed, run.revision, crypto.randomUUID());
  }
  if (!["paused", "cancelled"].includes(run.status) || !run.step) return run;
  let receipt = await adapter.reconcile({
    runId: run.id,
    ownerId: run.ownerId,
    epoch: run.step.epoch,
    stepId: run.step.id,
    inputHash: run.step.inputHash,
  });
  if (receipt.status === "unknown") {
    receipt = await adapter.sealUndispatched({
      runId: run.id,
      ownerId: run.ownerId,
      epoch: run.step.epoch,
      stepId: run.step.id,
      inputHash: run.step.inputHash,
      reservationId: run.step.reservationId,
    });
  }
  if (receipt.status === "not_executed" && receipt.receipt) {
    // Verify the complete negative proof before accounting; publication occurs
    // only after its exact zero-use settlement is durable.
    reconcileUndispatchedWorkRun(run, receipt, true);
    await settleWorkStepCost(run, { ...receipt.receipt, status: "completed" });
    const reconciled = reconcileUndispatchedWorkRun(run, receipt, true);
    return repository.commit(reconciled, run.revision, crypto.randomUUID());
  }
  if (
    ![
      "completed",
      "question",
      "approval_required",
      "effect_completed",
      "delegated",
      "specialist_completed",
      "failed",
      "cancelled",
    ].includes(receipt.status) ||
    !receipt.receipt
  )
    return run;
  if (run.status === "cancelled") {
    if (run.effect?.status === "started" && receipt.receipt.directive?.kind !== "effect_result")
      return run;
    try {
      await settleWorkStepCost(run, { ...receipt.receipt, status: "completed" });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "work_provider_budget_violation")
        throw error;
    }
    const reconciled = reconcileWorkRun(run, {
      verified: true,
      expectedRevision: run.revision,
      runId: run.id,
      ownerId: run.ownerId,
      reservationId: run.step.reservationId,
      accountingSettled: true,
      ...(receipt.receipt.directive?.kind === "effect_result"
        ? {
            effectId: receipt.receipt.directive.id,
            effectOutcome: receipt.receipt.directive.outcome,
          }
        : {}),
    });
    return repository.commit(reconciled, run.revision, crypto.randomUUID());
  }
  await repository.authorize(run);
  const claimed = await transitionWorkRun(
    run,
    { type: "claim_reconciliation" },
    { actor: "runner", runnerId: runner.id, runner, expectedRevision: run.revision },
  );
  run = await repository.commit(claimed, run.revision, crypto.randomUUID());
  let budgetViolation = false;
  try {
    await settleWorkStepCost(run, { ...receipt.receipt, status: "completed" });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "work_provider_budget_violation")
      throw error;
    budgetViolation = true;
  }
  const recorded = await transitionWorkRun(
    run,
    { type: "record_step_receipt", receipt: receipt.receipt },
    {
      actor: "runner",
      runnerId: run.runnerId,
      epoch: run.epoch,
      expectedRevision: run.revision,
      accountingSettled: true,
    },
  );
  run = await repository.commit(recorded, run.revision, crypto.randomUUID());
  return finishVerifiedReceipt(caller, run, receipt.receipt, budgetViolation);
}
