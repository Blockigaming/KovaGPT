import {
  canonicalWorkInput,
  WORK_EXECUTION_PROTOCOL,
} from "../src/lib/work-execution-protocol.mjs";
import { signRunnerEnvelope, verifyRunnerResponse } from "../src/lib/work-runner-transport.mjs";

/** Bounded authenticated callbacks to the configured application origin. */
export function createWorkBackend(configuration, rawOrigin, fetcher = fetch) {
  const origin = new URL(rawOrigin);
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("work_backend_configuration_invalid");
  return async (operation, runId, payload, signal) => {
    if (!["probe", "drain", "dispatch", "recover", "enterprise_feature"].includes(operation))
      throw new Error("work_backend_operation_invalid");
    const requestId = crypto.randomUUID();
    const body = canonicalWorkInput({
      protocol: WORK_EXECUTION_PROTOCOL,
      runnerId: configuration.id,
      build: configuration.build,
      requestId,
      at: Date.now(),
      operation,
      payload: operation === "enterprise_feature" ? payload : runId ? { runId } : {},
    });
    const response = await fetcher(`${origin.origin}/api/internal/work-execution`, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.any([
        signal ?? new AbortController().signal,
        AbortSignal.timeout(operation === "probe" ? 10000 : 35000),
      ]),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${configuration.token}`,
        "X-Kova-Signature": await signRunnerEnvelope(configuration.signingKey, "request", body),
      },
      body,
    });
    if (
      !response.ok ||
      response.redirected ||
      response.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json"
    )
      throw new Error("work_backend_unavailable");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("work_backend_response_invalid");
    let bytes = 0,
      raw = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 4096) {
          await reader.cancel();
          throw new Error("work_backend_response_limit");
        }
        raw += decoder.decode(chunk.value, { stream: true });
      }
      raw += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    const result =
      operation === "enterprise_feature"
        ? await verifyRunnerResponse(
            configuration,
            raw,
            response.headers.get("x-kova-signature"),
            requestId,
          )
        : JSON.parse(raw);
    if (operation === "probe" && result?.status !== "ready")
      throw new Error("work_backend_unavailable");
    return result;
  };
}

/** The signed response confirms exactly which durable reservation may execute. */
export function createEnterpriseWorkFeatureAuthority(configuration, rawOrigin, fetcher = fetch) {
  const exchange = createWorkBackend(configuration, rawOrigin, fetcher);
  return async (input, feature, units, signal, operationId) => {
    const binding = {
      runId: input.runId,
      ownerId: input.ownerId,
      epoch: input.epoch,
      stepId: input.stepId,
      inputHash: input.inputHash,
      feature,
      ...(operationId ? { operationId } : {}),
    };
    const grant = await exchange(
      "enterprise_feature",
      input.runId,
      { ...binding, phase: "admit" },
      signal,
    );
    if (
      grant?.allowed !== true ||
      grant.feature !== feature ||
      grant.runId !== input.runId ||
      typeof grant.reservationId !== "string" ||
      canonicalWorkInput(grant.units) !== canonicalWorkInput(units)
    )
      throw new Error("work_enterprise_feature_unconfirmed");
    return {
      reservationId: grant.reservationId,
      async finish(actual) {
        if (grant.alreadyCounted === true) return true;
        const settled = await exchange("enterprise_feature", input.runId, {
          ...binding,
          phase: "finish",
          reservationId: grant.reservationId,
          units: actual,
        });
        return settled?.settled === true && settled.reservationId === grant.reservationId;
      },
      async recheck() {
        const current = await exchange(
          "enterprise_feature",
          input.runId,
          {
            ...binding,
            phase: "check",
            reservationId: grant.reservationId,
          },
          signal,
        );
        if (current?.allowed !== true || current.reservationId !== grant.reservationId)
          throw new Error("work_enterprise_feature_revoked");
      },
    };
  };
}

export async function probeWorkRunner(sandbox, notify) {
  const isolation = await sandbox.probe();
  if (isolation?.ready !== true) throw new Error("work_isolation_unavailable");
  const backend = await notify("probe", null);
  if (backend?.status !== "ready") throw new Error("work_backend_unavailable");
  return true;
}
