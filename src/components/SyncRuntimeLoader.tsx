import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { useUser } from "@/components/auth/ClerkSafe";
import { createSyncModuleLoader, type SyncModuleLoader } from "@/lib/sync-module-loader.mjs";
import { afterFirstPaint } from "@/lib/after-first-paint.mjs";

// Only code loading is shared. Each loaded runtime retains its authenticated
// owner lifetime, persistence rules and fail-closed writer checks.
const history = createSyncModuleLoader(
  () => import("./ChatHistorySync"),
  ["ChatHistorySyncRuntime", "ChatHistorySyncStatus"],
);
const work = createSyncModuleLoader(
  () => import("./WorkSyncStatus"),
  ["WorkSyncRuntime", "WorkSyncStatus"],
);

function useModule<Module extends object>(loader: SyncModuleLoader<Module>) {
  const state = useSyncExternalStore(
    loader.subscribe,
    loader.getSnapshot,
    loader.getServerSnapshot,
  );
  useEffect(
    () =>
      afterFirstPaint(window, () => {
        void loader.start();
      }),
    [loader],
  );
  return state;
}

function RecoveryNotice({
  phase,
  kind,
  retry,
}: {
  phase: string;
  kind: "history" | "work";
  retry: () => Promise<void>;
}) {
  const { isLoaded, user } = useUser();
  if (!isLoaded || !user || (phase !== "failed" && phase !== "retrying")) return null;
  const retrying = phase === "retrying";
  const title = kind === "history" ? "Chat history" : "Work sync";
  return (
    <section
      role="alert"
      aria-label={`${title} recovery`}
      aria-busy={retrying}
      className="my-2 w-full rounded-xl border border-border bg-card px-4 py-3 text-sm"
    >
      <p>{retrying ? `Trying to load ${title.toLowerCase()}…` : `${title} couldn’t load.`}</p>
      <p className="mt-1 text-muted-foreground">
        Try again without leaving this page. Keep this tab open for your current draft and
        attachments.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={retrying}
          onClick={() => void retry()}
        >
          {retrying ? "Trying again…" : "Try again"}
        </Button>
        <a
          href={kind === "history" ? "/" : "/work"}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center underline"
        >
          {kind === "history" ? "Open chat in a new tab" : "Open Work in a new tab"}
        </a>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        If retries keep failing, keep this draft tab open when opening a new one. Temporary Chat
        drafts and all attachments stay in this tab.
      </p>
    </section>
  );
}

export function ChatHistoryRuntime() {
  const state = useModule(history);
  if (!state.module) return null;
  const Runtime = state.module.ChatHistorySyncRuntime;
  return <Runtime />;
}

export function ChatHistoryStatus() {
  const state = useModule(history);
  if (!state.module)
    return <RecoveryNotice phase={state.phase} kind="history" retry={history.retry} />;
  const Status = state.module.ChatHistorySyncStatus;
  return <Status />;
}

export function WorkSyncRuntime() {
  const state = useModule(work);
  if (!state.module) return null;
  const Runtime = state.module.WorkSyncRuntime;
  return <Runtime />;
}

export function WorkSyncStatus() {
  const state = useModule(work);
  if (!state.module) return null;
  const Status = state.module.WorkSyncStatus;
  return <Status />;
}

export function WorkSyncLoadNotice() {
  const state = useModule(work);
  return <RecoveryNotice phase={state.phase} kind="work" retry={work.retry} />;
}
