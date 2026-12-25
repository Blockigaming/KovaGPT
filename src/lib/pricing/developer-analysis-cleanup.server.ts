import { createClient } from "@supabase/supabase-js";
import { runtimeEnv } from "@/lib/runtime-env.server";
import {
  analysisCleanupBinding,
  analysisCleanupReady,
  deleteObservedAnalysisContainer,
  attemptAnalysisCleanup,
  registerAndDisposeAnalysisContainers,
  type AnalysisCleanupOperations,
} from "./developer-analysis-cleanup.mjs";

function operations() {
  const url = runtimeEnv("SUPABASE_URL"),
    secret = runtimeEnv("SUPABASE_SERVICE_ROLE_KEY"),
    key = runtimeEnv("OPENAI_API_KEY");
  if (
    runtimeEnv("KOVA_DEVELOPER_ANALYSIS_CLEANUP_SCHEMA_READY") !== "true" ||
    !url ||
    !secret ||
    !key
  )
    throw new Error("developer_analysis_cleanup_unavailable");
  const binding = analysisCleanupBinding(key);
  const db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  async function rpc(name: string, input: Record<string, unknown> = {}) {
    const result = await db
      .rpc(name, { ...input, p_binding: binding })
      .abortSignal(AbortSignal.timeout(10000));
    if (result.error) throw new Error("developer_analysis_cleanup_unavailable");
    return result.data;
  }
  const ops: AnalysisCleanupOperations & {
    enqueueBatch: (containers: string[]) => Promise<unknown>;
  } = {
    enqueueBatch: (containers) =>
      rpc("enqueue_developer_analysis_cleanup_batch_v2", { p_containers: containers }),
    enqueue: (container) =>
      rpc("enqueue_developer_analysis_cleanup_v1", { p_container: container }),
    claim: (container) => rpc("claim_developer_analysis_cleanup_v1", { p_container: container }),
    finish: (container, lease, success) =>
      rpc("finish_developer_analysis_cleanup_v1", {
        p_container: container,
        p_lease: lease,
        p_success: success,
      }),
    dispose: (container) => deleteObservedAnalysisContainer(container, key),
  };
  return { ops, health: () => rpc("developer_analysis_cleanup_health_v1") };
}

export async function prepareDeveloperAnalysisCleanup() {
  if (runtimeEnv("KOVA_DEVELOPER_ANALYSIS_CLEANUP_BATCH_SCHEMA_READY") !== "true")
    throw new Error("developer_analysis_cleanup_unavailable");
  const { ops, health } = operations();
  if (!analysisCleanupReady(await health()))
    throw new Error("developer_analysis_cleanup_unavailable");
  return (containers: string[]) => registerAndDisposeAnalysisContainers(ops, containers);
}

// Maintenance remains available even when new analysis is disabled. Bounded
// independent leases recover interrupted cleanup without granting new work.
export async function processDeveloperAnalysisCleanup() {
  if (runtimeEnv("KOVA_DEVELOPER_ANALYSIS_CLEANUP_SCHEMA_READY") !== "true") return null;
  const { ops, health } = operations();
  const attempts = await Promise.allSettled(
    Array.from({ length: 3 }, () => attemptAnalysisCleanup(ops)),
  );
  return {
    removed: attempts.filter((row) => row.status === "fulfilled" && row.value === "removed").length,
    failures: attempts.filter((row) => row.status === "rejected" || row.value === "retry").length,
    ready: analysisCleanupReady(await health()),
  };
}
