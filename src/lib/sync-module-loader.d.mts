export type SyncModuleLoadState<Module> =
  | { phase: "idle" | "loading" | "retrying" | "failed"; module: null }
  | { phase: "ready"; module: Module };

export type SyncModuleLoader<Module> = {
  getSnapshot(): SyncModuleLoadState<Module>;
  getServerSnapshot(): SyncModuleLoadState<Module>;
  subscribe(listener: () => void): () => void;
  start(): Promise<void>;
  retry(): Promise<void>;
};

export function createSyncModuleLoader<Module extends object>(
  load: () => Promise<Module>,
  requiredExports: readonly (keyof Module)[],
  retryDelayMs?: number,
): SyncModuleLoader<Module>;
