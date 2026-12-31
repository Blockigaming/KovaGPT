import { Button } from "@/components/ui/button";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useUser } from "@/components/auth/ClerkSafe";
import {
  createChatHistoryController,
  type ChatHistoryStatus,
} from "@/lib/chat-history-controller.mjs";
import { loadChatHistoryDevice, commitChatHistoryDevice } from "@/lib/chat-history-idb.mjs";
import { visibleChatHistory, restoreChatHistoryState } from "@/lib/chat-history-state.mjs";
import {
  chatHistoryIsBusy,
  CHAT_HISTORY_WRITER_REQUEST_EVENT,
  registerChatHistoryView,
  closeChatHistoryOwner,
  notifyChatHistoryChanged,
  type ChatHistoryView,
} from "@/lib/chat-history-bridge";
import { loadSettings } from "@/lib/use-nova-settings";
import {
  configureMemoryWrites,
  enqueueMemoryWrite,
  isMemoryWriteBlocked,
} from "@/lib/memory-write-coordinator.mjs";
import { writeMemoryForPrincipal } from "@/lib/chat-summary-snapshot.mjs";
import { automaticMemorySource } from "@/lib/reviewed-memory-policy.mjs";
import { loadConversations, loadArchivedConversations } from "@/lib/chat-store";
import { requestWorkSync } from "@/lib/work-sync-client";
import {
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
  isPrincipalBrowserStorageClearedEvent,
  dispatchPrincipalBrowserStorageCleared,
} from "@/lib/principal-browser-storage.mjs";

type ChatHistoryPresentation = ChatHistoryStatus & {
  recoveryPhase?: ChatHistoryStatus["phase"];
};

function chatHistoryPresentation(
  previous: ChatHistoryPresentation,
  next: ChatHistoryStatus,
): ChatHistoryPresentation {
  const recoverable = [
    "offline",
    "rate_limited",
    "device_error",
    "blocked",
    "auth_required",
  ].includes(next.phase);
  const waiting = ["connecting", "saving_device", "syncing", "pending"].includes(next.phase);
  const recoveryPhase = recoverable
    ? next.phase
    : previous.ownerId === next.ownerId &&
        waiting &&
        !(next.deviceSaved && previous.recoveryPhase === "device_error")
      ? previous.recoveryPhase
      : undefined;
  return { ...next, recoveryPhase };
}

const EMPTY: ChatHistoryPresentation = {
  ownerId: null,
  phase: "local",
  error: null,
  pending: 0,
  migration: 0,
  conflicts: [],
};
let current = EMPTY;
const listeners = new Set<() => void>();
type HistoryControls = Pick<
  ReturnType<typeof createChatHistoryController>,
  "migrate" | "resolve" | "retry"
>;
const controls = new Map<string, HistoryControls>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const publish = (value: ChatHistoryStatus) => {
  current = chatHistoryPresentation(current, value);
  for (const listener of listeners) listener();
};

export function ChatHistorySyncRuntime() {
  const { isLoaded, user } = useUser();
  const ownerId = isLoaded ? user?.id : undefined;
  useEffect(() => {
    if (!ownerId) return;
    const lifetime = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let handoffTimer: ReturnType<typeof setTimeout> | undefined;
    let releaseWriter: (() => void) | undefined;
    let controller: ReturnType<typeof createChatHistoryController> | null = null;
    const summarized = new Map<string, number>();
    const pendingSummaries = new Set<string>();
    let memoryLifetime = new AbortController();
    lifetime.signal.addEventListener("abort", () => memoryLifetime.abort(), { once: true });
    const syncConversationSummaries = () => {
      if (lifetime.signal.aborted || !controller) return;
      const settings = loadSettings(ownerId);
      const enabled =
        settings.rememberAcross &&
        settings.automaticMemory === true &&
        !isMemoryWriteBlocked(ownerId);
      configureMemoryWrites({ principal: ownerId, enabled: settings.rememberAcross });
      if (!enabled) {
        memoryLifetime.abort();
        return;
      }
      if (memoryLifetime.signal.aborted) memoryLifetime = new AbortController();
      const signal = memoryLifetime.signal;
      for (const record of Object.values(controller.getState()?.records ?? {})) {
        const revision = record.revision;
        if (
          record.dirty ||
          record.conflict ||
          record.localHash !== record.serverHash ||
          typeof revision !== "number"
        )
          continue;
        let conversation;
        try {
          conversation = automaticMemorySource(record.local, ownerId).conversation;
        } catch {
          continue;
        }
        const id = conversation.id;
        if (summarized.get(id) === revision || pendingSummaries.has(id)) continue;
        // Timestamped new prompts are still streaming until the reply gets its
        // completion instant. Older synced conversations can be summarized too.
        const latestPrompt = conversation.messages
          .slice()
          .reverse()
          .find((message) => message.role === "user");
        if (!conversation.messages.at(-1)?.createdAt && latestPrompt?.createdAt) continue;
        pendingSummaries.add(id);
        void enqueueMemoryWrite({
          principal: ownerId,
          run: async () => {
            signal.throwIfAborted();
            const messageId = conversation.messages.at(-1)?.id;
            const notify = (status: string) =>
              window.dispatchEvent(
                new CustomEvent("kova:memory-progress", {
                  detail: { ownerId, chatId: id, messageId, status },
                }),
              );
            const result = await writeMemoryForPrincipal(conversation, ownerId, {
              automaticMemory: true,
              contextSummaries: false,
              signal,
              onNotes: notify,
            }).catch((error) => {
              notify(signal.aborted ? "canceled" : "failed");
              throw error;
            });
            if (result.memoryUpdated) summarized.set(id, revision);
          },
        })
          .catch(() => undefined)
          .finally(() => pendingSummaries.delete(id));
      }
    };
    window.addEventListener("kova:settings-saved", syncConversationSummaries);
    window.addEventListener("storage", syncConversationSummaries);
    const legacy = {
      active: loadConversations(ownerId),
      archived: loadArchivedConversations(ownerId),
    };
    const view: ChatHistoryView = {
      ready: false,
      writable: false,
      dirty: false,
      active: [],
      archived: [],
      markDirty() {
        controller?.markDirty();
        view.dirty = true;
      },
      write: (items, archived, automatic) =>
        controller?.write(items, archived, automatic) ?? Promise.resolve(false),
    };
    const unregister = registerChatHistoryView(ownerId, view);
    const channel =
      typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("kova-chat-history");
    const event = (phase: string, error: string | null = null) =>
      publish({ ...EMPTY, ownerId, phase, error });
    const reset = (e: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(e, ownerId)) return;
      closeChatHistoryOwner(ownerId);
      lifetime.abort();
      unregister();
      controls.delete(ownerId);
      event("cleared");
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    const readOnlyRefresh = async () => {
      if (lifetime.signal.aborted || view.writable || document.visibilityState === "hidden") return;
      try {
        const stored = await loadChatHistoryDevice(ownerId);
        if (!stored || stored.cleared || lifetime.signal.aborted || stored.ownerId !== ownerId)
          return;
        const state = await restoreChatHistoryState(stored, ownerId);
        if (lifetime.signal.aborted || controller) return;
        view.active = visibleChatHistory(state);
        view.archived = visibleChatHistory(state, true);
        view.ready = true;
        notifyChatHistoryChanged(ownerId, "cloud");
      } catch {
        // This tab is only reading a cache, not saving drafts. A transient
        // read failure must not overwrite the active writer's recovery state.
        if (!lifetime.signal.aborted && !controller && !view.writable) {
          clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => void readOnlyRefresh(), 1000);
        }
      }
    };
    const requestWriter = () => {
      if (!lifetime.signal.aborted && !view.writable)
        channel?.postMessage({ ownerId, requestWriter: true });
    };
    const onWriterRequest = (e: Event) => {
      if ((e as CustomEvent).detail === ownerId) requestWriter();
    };
    window.addEventListener(CHAT_HISTORY_WRITER_REQUEST_EVENT, onWriterRequest);
    window.addEventListener("focus", requestWriter);
    if (channel)
      channel.onmessage = (e) => {
        if (e.data?.ownerId !== ownerId) return;
        if (e.data.reset === true) dispatchPrincipalBrowserStorageCleared(ownerId);
        else if (e.data.requestWriter === true) {
          if (handoffTimer !== undefined) return;
          const deadline = Date.now() + 8000;
          const releaseWhenIdle = () => {
            handoffTimer = undefined;
            if (lifetime.signal.aborted || !view.writable || Date.now() >= deadline) return;
            if (controller?.dirty || chatHistoryIsBusy(ownerId)) {
              handoffTimer = setTimeout(releaseWhenIdle, 100);
              return;
            }
            releaseWriter?.();
          };
          releaseWhenIdle();
        } else if (!view.writable) {
          clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => void readOnlyRefresh(), 500);
        }
      };
    let pumpingWriter: ReturnType<typeof createChatHistoryController> | null = null;
    const tick = async () => {
      const writer = controller;
      if (
        !writer ||
        lifetime.signal.aborted ||
        !view.writable ||
        pumpingWriter === writer ||
        document.visibilityState === "hidden"
      )
        return;
      pumpingWriter = writer;
      try {
        await writer.pump();
      } finally {
        if (pumpingWriter === writer) pumpingWriter = null;
      }
      if (!lifetime.signal.aborted && controller === writer && view.writable)
        timer = setTimeout(
          () => void tick(),
          Math.max(
            writer.retryDelay,
            writer.dirty || current.pending || !writer.getState()?.complete ? 1200 : 15000,
          ),
        );
    };
    const online = () => {
      clearTimeout(timer);
      void tick();
    };
    window.addEventListener("online", online);
    const visibility = async () => {
      if (document.visibilityState !== "hidden") {
        online();
        await readOnlyRefresh();
      }
    };
    document.addEventListener("visibilitychange", visibility);
    event("connecting");
    async function acquire(lock: Lock | null): Promise<void> {
      if (!ownerId || lifetime.signal.aborted) return;
      if (!lock) {
        event("other_tab");
        // Queue ownership before reading the cache. A slow read must never
        // let the releasing writer requeue ahead of the requesting tab.
        // Wait for the current writer to release ownership. Never steal its
        // lock or make this tab writable before initialization completes.
        const waiting = navigator.locks.request(
          `kova-chat-history:${ownerId}`,
          { signal: lifetime.signal },
          acquire,
        );
        if (document.hasFocus()) requestWriter();
        void readOnlyRefresh();
        return waiting;
      }
      event("connecting");
      const writerLifetime = new AbortController();
      const writerSignal = AbortSignal.any([lifetime.signal, writerLifetime.signal]);
      controller = createChatHistoryController({
        ownerId,
        retireArchives: true,
        backgroundRepair: true,
        signal: writerSignal,
        loadDevice: loadChatHistoryDevice,
        commitDevice: commitChatHistoryDevice,
        getLegacy: () => legacy,
        transport: ({ method, epoch, cursor, body, signal }) =>
          requestWorkSync(
            ownerId,
            method === "GET"
              ? `/api/chat/history?cursor=${cursor ?? 0}${epoch ? `&epoch=${encodeURIComponent(epoch)}` : ""}`
              : "/api/chat/history",
            signal,
            body,
          ),
        changed: ({ active, archived, source, dirty }) => {
          if (writerSignal.aborted) return;
          view.active = active;
          view.archived = archived;
          view.ready = true;
          view.dirty = dirty;
          notifyChatHistoryChanged(ownerId, source);
          channel?.postMessage({ ownerId });
        },
        status: (value) => {
          view.dirty = controller?.dirty ?? false;
          if (!writerSignal.aborted) {
            publish(value);
            syncConversationSummaries();
          }
        },
      });
      const writer = controller;
      let initializing = false;
      let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
      writerSignal.addEventListener("abort", () => clearTimeout(recoveryTimer), { once: true });
      const initializeWriter = async (singleAttempt = false) => {
        if (writerSignal.aborted || initializing) return;
        clearTimeout(recoveryTimer);
        initializing = true;
        delete view.retryInitialization;
        try {
          // Safari can transiently reject IndexedDB initialization after navigation
          // or wake. Keep ownership and retry the same guarded initialization
          // before requiring the user to intervene. Never bypass the durable save.
          const retryDelays = [250, 750, 1500];
          for (let attempt = 0; !writerSignal.aborted; attempt++) {
            try {
              await writer.initialize();
            } catch {
              if (writerSignal.aborted) return;
              const delay = singleAttempt ? undefined : retryDelays[attempt];
              if (delay === undefined) {
                view.retryInitialization = () => initializeWriter(true);
                event("device_error", writer.initializationStage);
                // Manual retry preempts this timer. Keep the lock and never
                // enable edits until the owner's snapshot is durable.
                recoveryTimer = setTimeout(() => void initializeWriter(), 15000);
                return;
              }
              await new Promise<void>((resolve) => {
                const finish = () => {
                  clearTimeout(retryTimer);
                  writerSignal.removeEventListener("abort", finish);
                  resolve();
                };
                const retryTimer = setTimeout(finish, delay);
                writerSignal.addEventListener("abort", finish, { once: true });
                if (writerSignal.aborted) finish();
              });
              continue;
            }
            if (writerSignal.aborted) return;
            view.writable = true;
            // Publish readiness only after the local snapshot is available.
            notifyChatHistoryChanged(ownerId, "cloud");
            void tick();
            return;
          }
        } finally {
          initializing = false;
        }
      };
      controls.set(ownerId, {
        migrate: writer.migrate,
        resolve: writer.resolve,
        retry: () => (view.writable ? writer.retry() : initializeWriter()),
      });
      await initializeWriter();
      await new Promise<void>((resolve) => {
        if (writerSignal.aborted) resolve();
        else {
          releaseWriter = () => {
            view.writable = false;
            writerLifetime.abort();
          };
          writerSignal.addEventListener("abort", () => resolve(), { once: true });
        }
      });
      clearTimeout(timer);
      clearTimeout(handoffTimer);
      handoffTimer = undefined;
      delete view.retryInitialization;
      releaseWriter = undefined;
      view.writable = false;
      controller = null;
      controls.delete(ownerId);
      if (!lifetime.signal.aborted) {
        notifyChatHistoryChanged(ownerId, "cloud");
        // Rejoin behind the requesting tab after releasing this Web Lock.
        void navigator.locks
          .request(`kova-chat-history:${ownerId}`, { signal: lifetime.signal }, acquire)
          .catch(onLockError);
      }
    }
    function onLockError() {
      if (!lifetime.signal.aborted) event("unavailable");
    }
    if (!navigator.locks) onLockError();
    else
      void navigator.locks
        .request(`kova-chat-history:${ownerId}`, { ifAvailable: true }, acquire)
        .catch(onLockError);
    return () => {
      window.removeEventListener("kova:settings-saved", syncConversationSummaries);
      window.removeEventListener("storage", syncConversationSummaries);
      closeChatHistoryOwner(ownerId);
      lifetime.abort();
      unregister();
      controls.delete(ownerId);
      clearTimeout(timer);
      clearTimeout(refreshTimer);
      clearTimeout(handoffTimer);
      channel?.close();
      window.removeEventListener(CHAT_HISTORY_WRITER_REQUEST_EVENT, onWriterRequest);
      window.removeEventListener("focus", requestWriter);
      window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visibility);
      if (current.ownerId === ownerId) publish(EMPTY);
    };
  }, [ownerId]);
  return null;
}

export function ChatHistorySyncStatus() {
  const { user } = useUser();
  const state = useSyncExternalStore(
    subscribe,
    () => current,
    () => EMPTY,
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(false);
  }, [user?.id]);
  const working = busy || ["connecting", "saving_device", "syncing"].includes(state.phase);
  if (!user) return null;
  if (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("voiceTiming") === "1"
  ) {
    const phase = state.ownerId === user.id ? state.phase : "starting";
    const reason: Record<string, string> = {
      starting: "Starting account history…",
      connecting: "Opening saved chats on this device…",
      other_tab: "Another tab has the chat history lock.",
      unavailable: "This browser could not open the chat history lock.",
    };
    if (reason[phase] && !state.recoveryPhase && !state.migration && !state.conflicts.length)
      return <small role="status">{reason[phase]}</small>;
  }
  if (state.ownerId !== user.id) return null;
  const labels: Record<string, string> = {
    local: "Earlier chat history remains on this device",
    blocked: "Some chat changes could not sync. Check available storage and retry.",
    conflict: "Chat versions need your choice before syncing.",
    connecting: "Connecting chat history…",
    saving_device: "Saving chat on this device…",
    syncing: "Synchronizing chat history…",
    pending: "Chat changes are waiting to sync",
    saved: "Chat history is up to date",
    auth_required:
      "Your session needs verification before chat sync can resume. Sign in again, then retry.",
    rate_limited: "Sync is busy. Your chats are saved here and will retry shortly.",
    offline: "Chats are saved on this device. Reconnecting to your account…",
    device_error:
      ((
        {
          read: "Could not open chat storage on this device.",
          archives: "Could not restore archived chats on this device.",
          restore: "Could not verify a saved chat on this device.",
          import: "Could not import earlier chats from this device.",
          write: "Could not write chat history to this device.",
          publish: "Chat history was saved but could not be displayed.",
          prepare: "Could not start chat history on this device.",
        } as Record<string, string>
      )[state.error ?? ""] ?? "Chat history could not be saved on this device.") +
      " Keep this page open and export important drafts.",
    unavailable: "Account chat sync is unavailable in this browser.",
    cleared: "Device history was cleared. Reload to resume account sync.",
  };
  // Preserve persistent recovery for blocked/auth/device-save failures even
  // when the automatic controller enters a temporary pending state. Routine
  // offline/rate-limited retries remain silent.
  const criticalRecovery = ["device_error", "blocked", "auth_required"].includes(
    state.recoveryPhase ?? "",
  );
  const critical =
    criticalRecovery ||
    state.conflicts.length > 0 ||
    ["device_error", "blocked", "auth_required", "cleared", "conflict"].includes(state.phase);
  // Keep a pending migration decision in place while background sync runs.
  // Collapsing it during a pointer press moves the transcript's native controls.
  // Routine sync and passive multi-tab lock handoffs are silent. Real conflicts,
  // unsaved device data and blocked persistence still require recoverable UI.
  const visible = state.migration > 0 || critical;
  if (!visible) return null;
  const labelPhase =
    state.migration > 0 && !critical ? "local" : (state.recoveryPhase ?? state.phase);
  const manualRetryRequired =
    state.recoveryPhase === "device_error" ||
    state.recoveryPhase === "blocked" ||
    state.recoveryPhase === "auth_required";
  async function act(action: () => Promise<void> | undefined) {
    setBusy(true);
    try {
      await action();
    } catch {
      /* The controller retains unsaved copies and its visible retry state. */
    } finally {
      setBusy(false);
    }
  }
  const controller = controls.get(user.id);
  // A tall migration banner can hide chat images behind the fixed composer in
  // short landscape viewports. Keep explicit consent to migrate, but present
  // it as a compact, borderless action row rather than an intrusive panel.
  if (state.migration > 0 && !critical) {
    return (
      <div
        className="mx-auto my-1 flex min-h-11 w-[calc(100%-1.5rem)] max-w-3xl min-w-0 items-center gap-2 px-1 text-sm text-muted-foreground"
        data-chat-history-migration=""
        aria-label="Chat history synchronization"
        aria-busy={working || undefined}
      >
        <p role="status" aria-live="polite" className="min-w-0 flex-1 truncate text-foreground/80">
          {labels.local}
        </p>
        <span className="hidden shrink-0 text-xs sm:inline" aria-hidden="true">
          {state.migration} device chat{state.migration === 1 ? "" : "s"}
        </span>
        <Button
          data-ui-reference="chatgpt.chat-history.control"
          type="button"
          variant="ghost"
          aria-label="Save existing chats to my account"
          className="min-h-11 shrink-0 rounded-full px-3 text-xs font-medium text-foreground hover:bg-accent"
          disabled={working || !controller}
          onClick={() => void act(() => controller?.migrate())}
        >
          <span className="hidden sm:inline">Save existing chats to my account</span>
          <span className="sm:hidden" aria-hidden="true">
            Save chats
          </span>
        </Button>
      </div>
    );
  }
  return (
    <div
      className="mx-auto my-2 max-h-[min(30dvh,16rem)] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-2xl border border-border/70 bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm [overflow-wrap:anywhere] [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-2"
      aria-label="Chat history synchronization"
      aria-busy={working || undefined}
    >
      <p role="status" aria-live="polite" className="font-medium text-foreground/80">
        {labels[labelPhase] ?? "Chat sync is pending"}
      </p>
      {labelPhase === "device_error" &&
        state.error &&
        ["read", "restore", "import", "archives", "write", "publish"].includes(state.error) &&
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).get("voiceTiming") === "1" && (
          <small>Chat history stopped at {state.error}</small>
        )}
      {state.migration > 0 && (
        <div className="mt-2 space-y-2">
          <p>
            {state.migration} earlier device chat{state.migration === 1 ? "" : "s"} remain on this
            device.
          </p>
          <Button
            data-ui-reference="chatgpt.chat-history.control"
            variant="outline"
            className="rounded-full font-medium text-foreground hover:bg-background"
            disabled={working || !controller}
            onClick={() => void act(() => controller?.migrate())}
          >
            Save existing chats to my account
          </Button>
        </div>
      )}
      {manualRetryRequired && (
        <Button
          data-ui-reference="chatgpt.chat-history.control"
          variant="outline"
          className="mt-1 rounded-full font-medium text-foreground hover:bg-background"
          disabled={working || !controller}
          onClick={() => void act(() => controller?.retry())}
        >
          <span
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center"
            aria-hidden="true"
          >
            {working && (
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-r-transparent" />
            )}
          </span>
          Retry chat sync
        </Button>
      )}
      {state.conflicts.slice(0, 10).map((conflict) => (
        <details key={conflict.id} className="mt-2 rounded border p-2">
          <summary>Choose which version of “{conflict.title}” to keep</summary>
          <div className="grid gap-2 sm:grid-cols-2">
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap">
              Device draft:{" "}
              {conflict.local?.messages
                .map((m) => m.content)
                .join("\n\n")
                .slice(0, 20000) ?? "Deleted on this device"}
            </pre>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap">
              Account version:{" "}
              {conflict.cloud?.messages
                .map((m) => m.content)
                .join("\n\n")
                .slice(0, 20000) ?? "Deleted from account"}
            </pre>
          </div>
          <Button
            data-ui-reference="chatgpt.chat-history.control"
            variant="link"
            className="mr-3 underline"
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob(
                  [JSON.stringify({ device: conflict.local, account: conflict.cloud }, null, 2)],
                  { type: "application/json" },
                ),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "chat-conflict-copies.json";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download both complete copies
          </Button>
          <Button
            data-ui-reference="chatgpt.chat-history.control"
            variant="link"
            className="mr-3 underline"
            disabled={working}
            onClick={() => void act(() => controller?.resolve(conflict.id, "cloud"))}
          >
            Use account version
          </Button>
          <Button
            data-ui-reference="chatgpt.chat-history.control"
            variant="link"
            className="underline"
            disabled={working}
            onClick={() => void act(() => controller?.resolve(conflict.id, "keep"))}
          >
            {conflict.epochChanged ? "Save device draft as a new chat" : "Keep device version"}
          </Button>
        </details>
      ))}
      {state.conflicts.length > 10 && (
        <p>{state.conflicts.length - 10} more conflicts will appear as these are resolved.</p>
      )}
    </div>
  );
}
