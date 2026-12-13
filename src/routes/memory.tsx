import { Textarea } from "@/components/ui/textarea";
import { MEMORY_SOURCES_CHANGED_EVENT } from "@/lib/memory-sources.mjs";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { Brain, Pencil, Search, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { addToContextPack, continueInChat, openInWork } from "@/lib/workspace-handoffs";
import { SignInButton, useUser } from "@/components/auth/ClerkSafe";
import {
  deleteMemoryRecord,
  listMemoryCenter,
  updateMemoryRecord,
  type MemoryRecord,
} from "@/lib/workspace.functions";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "@/styles/memory-reference.css";
export const Route = createFileRoute("/memory")({
  component: MemoryPage,
  head: () => ({
    meta: [{ title: "KovaGPT Memory" }, { name: "robots", content: "noindex" }],
  }),
});

function memoryRecordKey(item: Pick<MemoryRecord, "id" | "source">) {
  return `${item.source}:${item.id}`;
}

// Saved titles are cut at 120 characters, sometimes mid-word. Show the cut on a word with an ellipsis.
const MEMORY_TITLE_LIMIT = 120;
function memoryHeading(title: string) {
  const text = title.trim();
  if (text.length < MEMORY_TITLE_LIMIT) return text;
  const cut = text.slice(0, MEMORY_TITLE_LIMIT);
  const space = cut.lastIndexOf(" ");
  return `${(space > MEMORY_TITLE_LIMIT / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}

function MemoryPage() {
  const { isLoaded, isSignedIn, user } = useUser();
  const userKey = user?.id ?? null;
  const list = useServerFn(listMemoryCenter);
  const update = useServerFn(updateMemoryRecord);
  const remove = useServerFn(deleteMemoryRecord);
  const [items, setItems] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | MemoryRecord["source"]>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<MemoryRecord | null>(null);
  const [resolvedUserKey, setResolvedUserKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const currentUserKeyRef = useRef(userKey);
  currentUserKeyRef.current = userKey;
  // The account whose memories are on screen. A focus or timer refresh for that same account
  // updates the list in place instead of clearing the search, filter and list behind a skeleton.
  const shownUserKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isLoaded) return;

    let active = true;
    const refreshOnly = Boolean(isSignedIn && userKey) && shownUserKeyRef.current === userKey;
    if (!refreshOnly) {
      shownUserKeyRef.current = null;
      setItems([]);
      setError(null);
      setQuery("");
      setSource("all");
      setEditing(null);
      setDraft("");
      setSelected([]);
      setDeleting(null);
    }

    if (!isSignedIn || !userKey) {
      setResolvedUserKey(null);
      setLoading(false);
      return () => {
        active = false;
      };
    }

    if (!refreshOnly) {
      setLoading(true);
      setResolvedUserKey(null);
    }
    list({})
      .then((nextItems) => {
        if (!active) return;
        setItems(nextItems);
        setError(null);
        setResolvedUserKey(userKey);
        shownUserKeyRef.current = userKey;
      })
      .catch((e) => {
        // A failed background refresh keeps the list that is already on screen.
        if (!active || refreshOnly) return;
        setError(e instanceof Error ? e.message : "Memory could not be loaded");
        setResolvedUserKey(userKey);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isLoaded, isSignedIn, list, reloadKey, userKey]);
  useEffect(() => {
    if (!isSignedIn || !userKey) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && !editing && !deleting && !selected.length)
        setReloadKey((value) => value + 1);
    };
    window.addEventListener("focus", refresh);
    window.addEventListener(MEMORY_SOURCES_CHANGED_EVENT, refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(MEMORY_SOURCES_CHANGED_EVENT, refresh);
      window.clearInterval(timer);
    };
  }, [isSignedIn, userKey, editing, deleting, selected.length]);
  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          (source === "all" || item.source === source) &&
          `${item.title} ${item.content}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [items, query, source],
  );
  const save = async (item: MemoryRecord) => {
    const operationUserKey = userKey;
    const content = draft.trim();
    if (!content) return;
    try {
      await update({ data: { id: item.id, source: item.source, content } });
      if (currentUserKeyRef.current !== operationUserKey) return;
      setItems((all) =>
        all.map((value) =>
          memoryRecordKey(value) === memoryRecordKey(item)
            ? { ...value, content, updatedAt: new Date().toISOString() }
            : value,
        ),
      );
      setEditing(null);
      window.dispatchEvent(new Event(MEMORY_SOURCES_CHANGED_EVENT));
      toast.success("Memory updated");
    } catch (e) {
      if (currentUserKeyRef.current === operationUserKey) {
        toast.error(e instanceof Error ? e.message : "Memory could not be updated");
      }
    }
  };
  const del = async (item: MemoryRecord) => {
    const operationUserKey = userKey;
    try {
      await remove({ data: { id: item.id, source: item.source } });
      if (currentUserKeyRef.current !== operationUserKey) return;
      setItems((all) => all.filter((value) => memoryRecordKey(value) !== memoryRecordKey(item)));
      window.dispatchEvent(new Event(MEMORY_SOURCES_CHANGED_EVENT));
      toast.success("Memory deleted");
    } catch (e) {
      if (currentUserKeyRef.current === operationUserKey) {
        toast.error(e instanceof Error ? e.message : "Memory could not be deleted");
      }
    } finally {
      if (currentUserKeyRef.current === operationUserKey) setDeleting(null);
    }
  };
  const merge = async () => {
    const operationUserKey = userKey;
    const chosen = items.filter((item) => selected.includes(memoryRecordKey(item)));
    if (chosen.length < 2 || new Set(chosen.map((item) => item.source)).size !== 1) {
      toast.error("Select at least two memories from the same source category");
      return;
    }
    const [keep, ...duplicates] = chosen;
    const content = [...new Set(chosen.map((item) => item.content.trim()))].join("\n\n");
    try {
      await update({ data: { id: keep.id, source: keep.source, content } });
      await Promise.all(
        duplicates.map((item) => remove({ data: { id: item.id, source: item.source } })),
      );
      if (currentUserKeyRef.current !== operationUserKey) return;
      setItems((all) =>
        all
          .filter(
            (item) =>
              !duplicates.some((duplicate) => memoryRecordKey(duplicate) === memoryRecordKey(item)),
          )
          .map((item) =>
            memoryRecordKey(item) === memoryRecordKey(keep) ? { ...item, content } : item,
          ),
      );
      setSelected([]);
      toast.success("Duplicate memories merged");
    } catch (reason) {
      if (currentUserKeyRef.current === operationUserKey) {
        toast.error(reason instanceof Error ? reason.message : "Memories could not be merged");
      }
    }
  };
  const isLoading =
    !isLoaded || Boolean(isSignedIn && (!userKey || loading || resolvedUserKey !== userKey));
  return (
    <AppShell utilitiesInHeader>
      <main
        id="main-content"
        tabIndex={-1}
        aria-busy={isLoading || undefined}
        className="kova-page kova-secondary-page kova-core-page kova-memory-page"
        data-ui-reference="chatgpt.settings.memory"
      >
        <WorkspacePageHeader
          icon={Brain}
          title="Memory"
          description="Review saved account memories and project context. Temporary chats are never stored here."
        />
        {isSignedIn && !isLoading && !error && items.length > 0 ? (
          <section
            className="my-6 rounded-3xl border border-border bg-card/40 p-5"
            aria-label="Memory summary"
          >
            <h2 className="text-base font-semibold">What Kova remembers</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Your latest saved notes. Edit any memory below to keep it accurate.
            </p>
            <ul className="mt-4 space-y-3 text-sm">
              {items.slice(0, 5).map((item) => (
                <li
                  key={memoryRecordKey(item)}
                  className="whitespace-pre-wrap [overflow-wrap:anywhere]"
                >
                  {item.content.slice(0, 300)}
                  {item.content.length > 300 ? "…" : ""}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {isSignedIn && !isLoading && !error ? (
          <div className="my-6 grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="relative">
              <span className="sr-only">Search memories</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-9"
                placeholder="Search memories"
              />
            </label>
            <div
              role="toolbar"
              aria-label="Filter memories by source"
              className="flex flex-wrap gap-1"
            >
              {(["all", "conversation", "project"] as const).map((value) => (
                <Button
                  variant="ghost"
                  size="sm"
                  key={value}
                  type="button"
                  aria-pressed={source === value}
                  onClick={() => setSource(value)}
                  className={`  px-3 text-sm capitalize ${source === value ? "bg-foreground text-background" : "hover:bg-accent"}`}
                >
                  {value}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {isSignedIn && !isLoading && !error && selected.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/60 p-3 text-sm">
            <span>{selected.length} selected</span>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={merge}
              className="border bg-background px-3"
            >
              Merge duplicates
            </Button>
          </div>
        ) : null}
        {isLoading ? (
          <section
            aria-busy="true"
            aria-labelledby="memory-loading-title"
            className="mt-6 space-y-3"
          >
            <h2 id="memory-loading-title" className="sr-only">
              Loading memories
            </h2>
            {[1, 2, 3].map((i) => (
              <div className="h-28 animate-pulse rounded-xl bg-muted" key={i} aria-hidden="true" />
            ))}
          </section>
        ) : !isSignedIn ? (
          <section
            className="mt-8 rounded-2xl border p-8 text-center"
            aria-labelledby="memory-sign-in-title"
          >
            <Brain className="mx-auto h-7 w-7 text-muted-foreground" aria-hidden="true" />
            <h2 id="memory-sign-in-title" className="mt-3 text-lg font-semibold">
              Sign in to manage memory
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Review and edit the durable context KovaGPT can reuse in future conversations.
            </p>
            <SignInButton mode="modal">
              <Button className="mt-5">Sign in</Button>
            </SignInButton>
          </section>
        ) : error ? (
          <section role="alert" className="mt-6 rounded-xl border border-destructive/40 p-4">
            <h2 className="font-medium">Memory could not be loaded</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Your saved memories are temporarily unavailable. Try again in a moment.
            </p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Try again
            </Button>
          </section>
        ) : visible.length === 0 ? (
          <section
            className="rounded-2xl border p-10 text-center"
            aria-labelledby="memory-empty-title"
          >
            <Brain className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <h2 id="memory-empty-title" className="mt-3 font-semibold">
              {query || source !== "all" ? "No matching memories" : "No memories yet"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {query || source !== "all"
                ? "Try a different search or show all memory sources."
                : "A brief summary is saved after each conversation’s first completed exchange when conversation memory is enabled in Settings. Temporary chats are never saved."}
            </p>
            {query || source !== "all" ? (
              <Button
                variant="outline"
                className="mt-4"
                onClick={() => {
                  setQuery("");
                  setSource("all");
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </section>
        ) : (
          <ul className="space-y-3">
            {visible.map((item) => (
              <li key={`${item.source}:${item.id}`} className="rounded-2xl border bg-card/40 p-4">
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                  <label className="kova-memory-selection">
                    <input
                      data-ui-reference="chatgpt.checkbox"
                      type="checkbox"
                      className="mt-1 kova-native-check"
                      aria-label={`Select ${item.title} for merging`}
                      checked={selected.includes(memoryRecordKey(item))}
                      onChange={() =>
                        setSelected((all) => {
                          const key = memoryRecordKey(item);
                          return all.includes(key)
                            ? all.filter((value) => value !== key)
                            : [...all, key];
                        })
                      }
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-medium">{memoryHeading(item.title)}</h2>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                        {item.source === "conversation" ? "Saved account memory" : item.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.source} source · Updated {new Date(item.updatedAt).toLocaleString()}
                    </p>
                    {editing === memoryRecordKey(item) ? (
                      <Textarea
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        aria-label={`Memory content for ${item.title}`}
                        className="mt-3 min-h-28 w-full"
                      />
                    ) : (
                      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">
                        {item.content}
                      </p>
                    )}
                  </div>
                  <div className="col-start-2 flex min-w-0 flex-wrap gap-1 sm:col-start-auto sm:max-w-72 sm:justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        openInWork(
                          {
                            type: "memory",
                            id: item.id,
                            title: item.title,
                            content: item.content,
                          },
                          userKey,
                        )
                      }
                      className="px-2 text-xs hover:bg-accent"
                    >
                      Work
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        continueInChat(
                          {
                            type: "memory",
                            id: item.id,
                            title: item.title,
                            content: item.content,
                          },
                          userKey,
                        )
                      }
                      className="px-2 text-xs hover:bg-accent"
                    >
                      Ask Kova
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        addToContextPack(
                          {
                            type: "memory",
                            id: item.id,
                            title: item.title,
                            content: item.content,
                          },
                          userKey,
                        )
                      }
                      className="px-2 text-xs hover:bg-accent"
                    >
                      Context
                    </Button>
                    {editing === memoryRecordKey(item) ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          onClick={() => save(item)}
                          disabled={!draft.trim()}
                          className="px-3 text-sm font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Save
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          onClick={() => {
                            setEditing(null);
                            setDraft("");
                          }}
                          className="px-3 text-sm hover:bg-accent"
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        type="button"
                        onClick={() => {
                          setEditing(memoryRecordKey(item));
                          setDraft(item.content);
                        }}
                        aria-label={`Edit ${item.title}`}
                        className="grid place-items-center hover:bg-accent"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      onClick={() => setDeleting(item)}
                      aria-label={`Delete ${item.title}`}
                      className="grid place-items-center text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {isSignedIn && !isLoading && !error ? (
          <aside className="mt-8 rounded-2xl bg-muted/50 p-4 text-sm">
            <strong>How memory is used</strong>
            <p className="mt-1 text-muted-foreground">
              Relevant saved context may be included with a future prompt. Retrieved connector data
              is temporary context, not durable memory. Disable cross-chat memory in Settings at any
              time.
            </p>
          </aside>
        ) : null}
      </main>
      <ConfirmActionDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this memory?"
        description="This saved memory will no longer be available as context. This cannot be undone."
        confirmLabel="Delete memory"
        destructive
        onConfirm={() => deleting && void del(deleting)}
      />
    </AppShell>
  );
}
