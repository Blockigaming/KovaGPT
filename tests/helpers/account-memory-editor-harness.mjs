import { createHookHarness, elements, loadUiModule, settle } from "./ui-state-harness.mjs";
import { ACCOUNT_MEMORY_MAX_CHARS } from "../../src/lib/account-memory-summary.mjs";
import { MEMORY_SOURCES_CHANGED_EVENT } from "../../src/lib/memory-sources.mjs";

export function memoryEditorHarness(ownerId = "11111111-1111-4111-8111-111111111111") {
  const hooks = createHookHarness();
  const reads = [];
  const writes = [];
  const listeners = new Map();
  const timers = new Map();
  const intervals = new Map();
  let sequence = 0;
  let auth = { isLoaded: true, isSignedIn: true, user: { id: ownerId } };
  const window = {
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name) => listeners.delete(name),
    dispatchEvent: (event) => listeners.get(event.type)?.(event),
    setTimeout: (callback) => {
      const id = ++sequence;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (callback) => {
      const id = ++sequence;
      intervals.set(id, callback);
      return id;
    },
    clearInterval: (id) => intervals.delete(id),
  };
  const queue = (calls, fields) => {
    const pending = Promise.withResolvers();
    calls.push({ ...fields, ...pending });
    return pending.promise;
  };
  const module = loadUiModule(
    "src/routes/memory.tsx",
    {
      react: hooks.react,
      "@tanstack/react-router": {
        createFileRoute: () => (options) => options,
        useBlocker: () => ({ status: "idle" }),
      },
      "@/components/AppShell": { AppShell: "AppShell" },
      "@/components/auth/ClerkSafe": { useUser: () => auth, SignInButton: "SignInButton" },
      "@/components/ui/alert-dialog": Object.fromEntries(
        [
          "AlertDialog",
          "AlertDialogAction",
          "AlertDialogCancel",
          "AlertDialogContent",
          "AlertDialogDescription",
          "AlertDialogFooter",
          "AlertDialogHeader",
          "AlertDialogTitle",
        ].map((name) => [name, name]),
      ),
      "@/components/MemoryPageLayout": {
        MemoryPageLayout: "MemoryPageLayout",
        MemorySummaryLoading: "MemorySummaryLoading",
        MemorySummarySurface: "MemorySummarySurface",
      },
      "@/lib/account-memory-summary-client": {
        fetchAccountMemorySummary: (ownerId) => queue(reads, { ownerId }),
        saveAccountMemorySummary: (ownerId, text, version) =>
          queue(writes, { ownerId, text, version }),
        MemorySummaryRequestError: class extends Error {},
      },
      "@/lib/account-memory-summary.mjs": { ACCOUNT_MEMORY_MAX_CHARS },
      "@/lib/memory-sources.mjs": { MEMORY_SOURCES_CHANGED_EVENT },
      sonner: { toast: { success: () => {} } },
    },
    { window, document: { visibilityState: "visible" }, AbortSignal, Event },
  );
  const page = module.Route.component();
  const editor = elements(
    page,
    (node) => typeof node.type === "function" && node.props.ownerId === ownerId,
  )[0];
  return {
    reads,
    writes,
    render: () => hooks.render(editor.type, editor.props),
    renderPage(next = auth) {
      auth = next;
      return module.Route.component();
    },
    refresh: () => window.dispatchEvent(new Event("focus")),
    notify: () => window.dispatchEvent(new Event(MEMORY_SOURCES_CHANGED_EVENT)),
    poll: () => {
      for (const callback of intervals.values()) callback();
    },
    autosave() {
      const pending = [...timers.values()];
      timers.clear();
      for (const callback of pending) callback();
    },
    unmount: () => hooks.unmount(),
    async load(text = "I prefer concise answers.") {
      this.render();
      reads[0].resolve({
        text,
        version: "memory-v1",
        sourceId: "22222222-2222-4222-8222-222222222222",
      });
      await settle();
      return this.render();
    },
  };
}

export function summaryInput(tree) {
  return elements(tree, (node) => node.type === "textarea")[0];
}
