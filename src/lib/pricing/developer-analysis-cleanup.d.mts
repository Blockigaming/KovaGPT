export function analysisCleanupBinding(key: unknown): string;
export function analysisCleanupReady(health: unknown): boolean;
export function deleteObservedAnalysisContainer(
  container: string,
  key: string,
  fetchImpl?: typeof fetch,
): Promise<void>;
export type AnalysisCleanupOperations = {
  enqueue: (container: string) => Promise<unknown>;
  claim: (container: string | null) => Promise<unknown>;
  finish: (container: string, lease: string, success: boolean) => Promise<unknown>;
  dispose: (container: string) => Promise<void>;
};
export function attemptAnalysisCleanup(
  operations: AnalysisCleanupOperations,
  expectedId?: string | null,
): Promise<"empty" | "removed" | "retry">;
export function registerAndDisposeAnalysisContainer(
  operations: AnalysisCleanupOperations,
  container: string,
): Promise<void>;

export function registerAndDisposeAnalysisContainers(
  operations: AnalysisCleanupOperations & {
    enqueueBatch: (containers: string[]) => Promise<unknown>;
  },
  containers: string[],
): Promise<void>;
