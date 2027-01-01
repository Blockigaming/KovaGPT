import { chatHistoryId } from "./chat-history-policy.mjs";
import {
  createChatHistoryState,
  restoreChatHistoryState,
  seedChatHistory,
  visibleChatHistory,
  updateChatHistoryList,
  allowChatHistoryMigration,
  nextChatHistoryRequest,
  captureChatHistoryRequest,
  acknowledgeChatHistory,
  applyChatHistoryPage,
  resolveChatHistoryConflict,
} from "./chat-history-state.mjs";

/** Durable I/O is injectable so crash, auth switch and late-response races are executable tests. */
export function createChatHistoryController({
  ownerId,
  loadDevice,
  commitDevice,
  getLegacy,
  transport,
  changed = () => {},
  status = () => {},
  signal,
  now = Date.now,
  retireArchives = false,
  backgroundRepair = false,
}) {
  let state = null,
    stopped = false,
    dirtyGeneration = 0,
    dirty = false,
    running = false,
    retryAt = 0,
    nextPullAt = 0,
    failures = 0;
  let pendingLocal = null;
  let repairs = new Map();
  let localRetryAt = 0;
  let operations = Promise.resolve(),
    cloudCommit = null;
  const inputs = new WeakMap();
  const alive = () => !stopped && !signal.aborted;
  const queue = (operation) => {
    const result = operations.then(async () => {
      if (!alive()) throw new Error("chat_history_canceled");
      return operation();
    });
    operations = result.catch(() => {});
    return result;
  };
  const transientDeviceError = (error) =>
    error?.message === "chat_history_device_unavailable" ||
    ["InvalidStateError", "TransactionInactiveError", "UnknownError", "AbortError"].includes(
      error?.name,
    );
  const summary = (phase, error = null, deviceSaved = false) => {
    if (!alive()) return;
    const rows = Object.values(state?.records ?? {});
    status({
      ownerId,
      retryAt,
      phase,
      deviceSaved,
      error,
      pending: rows.filter((r) => r.dirty).length,
      migration: rows.filter((r) => r.migration).length,
      conflicts: (state?.complete ? rows : [])
        .filter((r) => r.conflict)
        .map((r) => ({
          id: r.id,
          title: r.local?.title ?? r.conflict.remote?.title ?? "Deleted chat",
          local: r.local,
          cloud: r.conflict.remote,
          epochChanged: r.conflict.epochChanged,
        })),
    });
  };
  async function commitLocal(next) {
    const delays = [100, 300, 750];
    for (let attempt = 0; ; attempt++) {
      if (!alive()) throw new Error("chat_history_canceled");
      try {
        await commit(next, "local");
        return;
      } catch (error) {
        // Retry actual device I/O, never validation, quota or account failures.
        const delay = delays[attempt];
        const transient = transientDeviceError(error);
        if (!alive() || delay === undefined || !transient) throw error;
        await new Promise((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", finish);
            resolve();
          };
          const timer = setTimeout(finish, delay);
          signal.addEventListener("abort", finish, { once: true });
          if (signal.aborted) finish();
        });
      }
    }
  }
  async function commit(next, source, commitSignal) {
    await commitDevice(state, next, { signal: commitSignal ?? signal });
    if (!alive() || commitSignal?.aborted) throw new Error("chat_history_canceled");
    state = next;
    changed({
      active: visibleChatHistory(state),
      archived: visibleChatHistory(state, true),
      source,
      dirty,
    });
  }
  async function normalizeArchives(next) {
    if (!retireArchives || !visibleChatHistory(next, true).length) return next;
    return updateChatHistoryList(
      next,
      [...visibleChatHistory(next), ...visibleChatHistory(next, true)],
      false,
      () => false,
    );
  }
  // A fixed stage name lets the opt-in timing view distinguish a bad stored
  // snapshot from an IndexedDB failure without reporting any record contents.
  let initializationStage = null;
  // Only replace a broken, acknowledged cache entry after seeing its
  // authoritative revision. Never reset the local outbox or expose raw rows.
  async function recoverCache(stored, failure) {
    if (!["chat_history_invalid", "chat_history_device_unavailable"].includes(failure.message))
      throw failure;
    const records = {};
    const missing = new Map();
    if (!stored.epoch || Array.isArray(stored.records)) throw failure;
    await restoreChatHistoryState({ ...stored, records: {} }, ownerId);
    for (const [id, row] of Object.entries(stored.records)) {
      chatHistoryId(id);
      try {
        const restored = await restoreChatHistoryState(
          { ...stored, records: { [id]: row } },
          ownerId,
        );
        records[id] = restored.records[id];
      } catch (error) {
        if (
          !["chat_history_invalid", "chat_history_device_unavailable"].includes(error.message) ||
          row?.id !== id ||
          row.local?.id !== id ||
          typeof row.archived !== "boolean" ||
          row.request !== null ||
          row.conflict !== null ||
          !/^[a-f0-9]{64}$/u.test(row.serverHash) ||
          row.dirty !== false ||
          row.migration !== false ||
          row.failure ||
          !Number.isSafeInteger(row.revision) ||
          row.revision < 1 ||
          !row.serverHash ||
          row.serverHash !== row.localHash
        )
          throw failure;
        missing.set(id, row.revision);
      }
    }
    if (!missing.size) throw failure;
    if (backgroundRepair) {
      // A null previous snapshot leaves the quarantined rows on disk. Only
      // the normal validated pull may replace them, never a local edit.
      repairs = missing;
      return { ...stored, records, cursor: 0, complete: false };
    }
    let scan = createChatHistoryState(ownerId, stored.localEpoch);
    for (let i = 0; missing.size && i < 10000; i++) {
      if (!alive()) throw failure;
      if (i && i % 12 === 0)
        await new Promise((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", finish);
            resolve();
          };
          const timer = setTimeout(finish, 8000);
          signal.addEventListener("abort", finish, { once: true });
        });
      signal.throwIfAborted();
      const page = await transport({
        method: "GET",
        epoch: scan.epoch,
        cursor: scan.cursor,
        signal,
      });
      if (page?.epoch !== stored.epoch) throw failure;
      scan = await applyChatHistoryPage(scan, page);
      for (const { id } of page.records) {
        if (missing.has(id) && scan.records[id]?.revision >= missing.get(id)) {
          records[id] = scan.records[id];
          missing.delete(id);
        }
      }
      if (!page.hasMore || !page.records.length) break;
    }
    if (missing.size) throw failure;
    return restoreChatHistoryState({ ...stored, records }, ownerId);
  }
  async function initialize() {
    return queue(async () => {
      repairs = new Map();
      initializationStage = "read";
      summary("connecting");
      const stored = await loadDevice(ownerId);
      if (!alive()) return;
      initializationStage = "restore";
      if (
        stored &&
        (stored.ownerId !== ownerId ||
          stored.version !== 1 ||
          !stored.records ||
          !Number.isSafeInteger(stored.cursor))
      )
        throw new Error("chat_history_device_unavailable");
      let next;
      if (stored && !stored.cleared) {
        try {
          next = await restoreChatHistoryState(stored, ownerId);
        } catch (error) {
          next = await recoverCache(stored, error);
        }
      } else {
        initializationStage = "import";
        const legacy = getLegacy();
        next = await seedChatHistory(
          createChatHistoryState(ownerId, stored?.localEpoch),
          legacy.active,
          legacy.archived,
        );
      }
      initializationStage = "archives";
      next = await normalizeArchives(next);
      initializationStage = "write";
      await commitDevice(null, next, { signal });
      initializationStage = "publish";
      if (!alive()) return;
      state = next;
      changed({
        active: visibleChatHistory(state),
        archived: visibleChatHistory(state, true),
        source: "cloud",
        dirty,
      });
      summary("connecting", null, !dirty);
      initializationStage = null;
    });
  }
  function markDirty() {
    dirty = true;
    dirtyGeneration++;
    cloudCommit?.abort();
  }
  function finishLocalWrite(next, items, generation) {
    pendingLocal = null;
    localRetryAt = 0;
    for (const item of items)
      if (next.records[item.id]) inputs.set(item, next.records[item.id].localHash);
    if (generation === dirtyGeneration) dirty = false;
    summary("pending", null, !dirty);
  }
  async function write(items, archived, automatic = false) {
    const generation = dirtyGeneration;
    try {
      await queue(async () => {
        if (!state) throw new Error("chat_history_device_unavailable");
        if (items.some((item) => repairs.has(item.id)))
          throw new Error("chat_history_device_unavailable");
        summary("saving_device");
        const next = await updateChatHistoryList(
          state,
          items,
          archived,
          (item, record) => inputs.get(item) === record.localHash || item === record.local,
          automatic,
        );
        // Only background autosaves can be replayed after returning failure.
        // Explicit actions retain their existing success/failure contract.
        pendingLocal = null;
        localRetryAt = 0;
        try {
          await commitLocal(next);
        } catch (error) {
          if (alive() && automatic && transientDeviceError(error)) {
            pendingLocal = { next, items, generation, previous: state };
            localRetryAt = now() + 3000;
          }
          throw error;
        }
        finishLocalWrite(next, items, generation);
      });
      return true;
    } catch (error) {
      summary("device_error", error.message);
      return false;
    }
  }
  async function recoverLocalWrite(force = false) {
    if (!pendingLocal || (!force && now() < localRetryAt)) return;
    await queue(async () => {
      const pending = pendingLocal;
      if (!pending) return;
      // A new editor snapshot, archive, reset or owner must win over a stale
      // autosave. Never replay its complete list against a changed state.
      if (pending.generation !== dirtyGeneration || pending.previous !== state) {
        pendingLocal = null;
        localRetryAt = 0;
        return;
      }
      try {
        await commitLocal(pending.next);
        finishLocalWrite(pending.next, pending.items, pending.generation);
      } catch (error) {
        localRetryAt = now() + 15000;
        summary("device_error", error.message);
      }
    });
  }
  async function pump() {
    if (!alive() || !state || running) return;
    if (pendingLocal) await recoverLocalWrite();
    if (!alive() || running || dirty || now() < Math.max(retryAt, nextPullAt)) return;
    running = true;
    try {
      summary("syncing");
      const pullStartedAt = now();
      // Bound each turn; the runtime schedules the next turn while more pages remain.
      for (let i = 0; i < 12 && alive() && !dirty; i++) {
        const epoch = state.epoch,
          cursor = state.cursor;
        const page = await transport({ method: "GET", epoch, cursor, signal });
        await queue(async () => {
          if (dirty || state.epoch !== epoch || state.cursor !== cursor) return;
          cloudCommit = new AbortController();
          try {
            const pulled = await applyChatHistoryPage(state, page);
            if (repairs.size) {
              if (page.epoch !== epoch) throw new Error("chat_history_invalid_response");
              for (const [id, revision] of repairs) {
                const entry = pulled.records[id];
                if ((entry && entry.revision < revision) || (!entry && pulled.complete))
                  throw new Error("chat_history_invalid_response");
              }
            }
            await commit(
              await normalizeArchives(pulled),
              "cloud",
              AbortSignal.any([signal, cloudCommit.signal]),
            );
            for (const { id } of page.records) repairs.delete(id);
            summary("syncing");
          } finally {
            cloudCommit = null;
          }
        });
        // At most twelve reads per eight seconds stays below the server
        // allowance of 100/minute, even for a large first-device history.
        if (i === 11 && page.hasMore) nextPullAt = Math.max(nextPullAt, pullStartedAt + 8000);
        if (dirty || !page.hasMore) break;
      }
      if (!alive() || dirty || !state.complete) return;
      const request = nextChatHistoryRequest(state);
      if (!request) {
        retryAt = 0;
        failures = 0;
        const rows = Object.values(state.records),
          blocked = rows.find((r) => r.failure);
        summary(
          blocked
            ? "blocked"
            : rows.some((r) => r.conflict)
              ? "conflict"
              : rows.some((r) => r.migration)
                ? "local"
                : rows.some((r) => r.dirty)
                  ? "pending"
                  : "saved",
          blocked?.failure ?? null,
        );
        return;
      }
      await queue(() => commit(captureChatHistoryRequest(state, request), "local"));
      if (!alive()) return;
      const { hash: ignored, ...body } = request;
      try {
        const response = await transport({ method: "POST", body, signal });
        await queue(() => commit(acknowledgeChatHistory(state, request, response), "local"));
      } catch (error) {
        await queue(async () => {
          let next = { ...state, complete: false };
          const record = next.records[request.id];
          if (
            [400, 403, 413].includes(error.status) &&
            record?.request?.mutationId === request.mutationId
          )
            next = {
              ...next,
              records: {
                ...next.records,
                [record.id]: { ...record, request: null, failure: error.message },
              },
            };
          await commit(next, "local");
        });
        throw error;
      }
      retryAt = 0;
      failures = 0;
      summary("pending");
    } catch (error) {
      if (alive()) {
        // Revision races are ordinary reconciliation, not a lost connection.
        const conflict = error.status === 409;
        const blocked = [400, 413].includes(error.status);
        failures = conflict ? 0 : Math.min(6, failures + 1);
        const delay = blocked
          ? 0
          : conflict
            ? 200
            : error.status === 429
              ? Math.max(1000, Math.min(300000, (error.retryAfter || 60) * 1000))
              : Math.min(60000, 1000 * 2 ** failures);
        retryAt = now() + delay;
        summary(
          blocked
            ? "blocked"
            : dirty || conflict
              ? "pending"
              : error.status === 429
                ? "rate_limited"
                : [401, 403].includes(error.status)
                  ? "auth_required"
                  : "offline",
          error.message,
        );
      }
    } finally {
      running = false;
    }
  }
  return {
    initialize,
    write,
    markDirty,
    pump,
    getState: () => state,
    get initializationStage() {
      return initializationStage;
    },
    get retryDelay() {
      return Math.max(0, retryAt - now(), nextPullAt - now(), localRetryAt - now());
    },
    get dirty() {
      return dirty;
    },
    async migrate() {
      await queue(() => commit(allowChatHistoryMigration(state), "local"));
      summary("pending");
    },
    async resolve(id, choice) {
      await queue(async () => {
        if (dirty || !state?.complete) throw new Error("chat_history_unsaved_changes");
        return commit(await resolveChatHistoryConflict(state, id, choice), "cloud");
      });
      summary("pending");
    },
    async retry() {
      if (pendingLocal) await recoverLocalWrite(true);
      if (dirty) return;
      await queue(() =>
        commit(
          {
            ...state,
            complete: false,
            records: Object.fromEntries(
              Object.entries(state.records).map(([id, r]) => [id, { ...r, failure: null }]),
            ),
          },
          "local",
        ),
      );
      return pump();
    },
    stop() {
      stopped = true;
      cloudCommit?.abort();
    },
  };
}
