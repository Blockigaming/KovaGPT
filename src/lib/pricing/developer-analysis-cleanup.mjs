import { createHmac } from "node:crypto";
import { readResponseBytesBounded } from "../endpoint-reliability.mjs";

const idPattern = /^cntr_[A-Za-z0-9_-]{1,180}$/;
const leasePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = () => {
  throw new Error("developer_analysis_cleanup_unavailable");
};

// A key rotation cannot accidentally delete a container in a different provider project.
// The service-only database receives a domain-separated opaque binding, never the key.
export function analysisCleanupBinding(key) {
  if (typeof key !== "string" || key.length < 16 || key.length > 1024 || /\s/u.test(key)) fail();
  return createHmac("sha256", key)
    .update("kova/developer-analysis-cleanup/openai/v1")
    .digest("hex");
}

export async function deleteObservedAnalysisContainer(container, key, fetchImpl = fetch) {
  if (typeof container !== "string" || !idPattern.test(container)) fail();
  analysisCleanupBinding(key);
  const signal = AbortSignal.timeout(10000);
  try {
    const response = await fetchImpl("https://api.openai.com/v1/containers/" + container, {
      method: "DELETE",
      headers: { Authorization: "Bearer " + key },
      signal,
      redirect: "error",
    });
    // A matching credential's absence receipt is safe for retry after an uncertain DELETE.
    if (response.status === 404) {
      void response.body?.cancel().catch(() => {});
      return;
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      fail();
    }
    const bytes = await readResponseBytesBounded(response, 8192, { signal, timeoutMs: 10000 });
    const result = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (result?.id !== container || result.deleted !== true) fail();
  } catch {
    fail();
  }
}

export function analysisCleanupReady(health) {
  return (
    !!health &&
    Number.isSafeInteger(health.pending) &&
    health.pending >= 0 &&
    health.pending < 100 &&
    health.credential_mismatch === 0 &&
    health.overdue === 0
  );
}

export async function attemptAnalysisCleanup({ claim, finish, dispose }, expectedId = null) {
  const row = await claim(expectedId);
  if (row === null) return "empty";
  if (
    typeof row?.container_id !== "string" ||
    !idPattern.test(row.container_id) ||
    typeof row.lease_token !== "string" ||
    !leasePattern.test(row.lease_token) ||
    (expectedId !== null && row.container_id !== expectedId)
  )
    fail();
  let success = false;
  try {
    await dispose(row.container_id);
    success = true;
  } catch {
    /* durable retry below */
  }
  if ((await finish(row.container_id, row.lease_token, success)) !== true) fail();
  return success ? "removed" : "retry";
}

// Enqueue before the synchronous DELETE, so process loss cannot forget a known ID.
// If persistence fails, still attempt a bounded immediate deletion; fail closed.
export async function registerAndDisposeAnalysisContainer(operations, container) {
  if (typeof container !== "string" || !idPattern.test(container)) fail();
  let registered;
  try {
    registered = await operations.enqueue(container);
  } catch {
    try {
      await operations.dispose(container);
    } catch {
      /* report unavailable, never claim success */
    }
    fail();
  }
  if (registered !== true) fail();
  if ((await attemptAnalysisCleanup(operations, container)) !== "removed") fail();
}

// Register every bounded typed ID before attempting any deletion. Invalid
// multi-container receipts cannot amplify synchronous provider calls.
export async function registerAndDisposeAnalysisContainers(operations, containers) {
  if (
    !Array.isArray(containers) ||
    !containers.length ||
    containers.length > 256 ||
    new Set(containers).size !== containers.length ||
    containers.some((id) => typeof id !== "string" || !idPattern.test(id))
  )
    fail();
  if (containers.length === 1)
    return registerAndDisposeAnalysisContainer(operations, containers[0]);
  if ((await operations.enqueueBatch(containers)) !== true) fail();
  const results = await Promise.allSettled(
    containers.slice(0, 2).map((id) => attemptAnalysisCleanup(operations, id)),
  );
  if (results.some((result) => result.status !== "fulfilled" || result.value !== "removed")) fail();
}
